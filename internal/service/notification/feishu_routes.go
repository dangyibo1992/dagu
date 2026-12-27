// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package notification

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/dagucloud/dagu/v2/internal/eventstore"
	"github.com/dagucloud/dagu/v2/internal/feishu"
	"github.com/dagucloud/dagu/v2/internal/ir"
	model "github.com/dagucloud/dagu/v2/internal/notification"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	"github.com/dagucloud/dagu/v2/internal/project"
	"github.com/dagucloud/dagu/v2/internal/service/chatbridge"
)

type feishuTestKey struct{}

func isFeishuTest(ctx context.Context) bool { return ctx.Value(feishuTestKey{}) == true }

func approvalChannel(c *model.Channel) bool {
	return c != nil && c.Feishu != nil && c.Feishu.Format == "approval"
}

func matchesApp(c *model.Channel, app opssettings.FeishuSettings) bool {
	platform := app.Platform
	if platform == "" {
		platform = "feishu"
	}
	return c != nil && c.Feishu != nil && c.Feishu.Mode == "app" && string(c.Type) == platform &&
		c.Feishu.AppID == app.AppID && c.Feishu.TenantKey == app.TenantKey
}

func (s *Service) validateFeishuChannel(ctx context.Context, c, old *model.Channel) error {
	if old != nil && approvalChannel(c) != approvalChannel(old) {
		if err := s.CheckChannelUnused(ctx, c.ID); err != nil {
			return err
		}
	}
	if c.Feishu != nil && c.Feishu.Mode == "app" && c.Enabled {
		app, err := s.feishuSettings()
		if err != nil || !matchesApp(c, app) {
			return fmt.Errorf("%w: select the enabled application and tenant in Operations", model.ErrInvalidSettings)
		}
	}
	return nil
}

func (s *Service) approvalProject() (string, string) {
	if !s.projectsEnabled || s.project == "" || s.project == project.DefaultName {
		return "", ""
	}
	return s.project, s.projectID
}

func (s *Service) validateApprovalStep(settings *model.Settings, sub model.Subscription, c *model.Channel, seen map[string]bool) error {
	step := sub.ApprovalStep
	if !approvalChannel(c) {
		if step != "" {
			return fmt.Errorf("%w: only an application approval channel accepts approval steps", model.ErrInvalidSettings)
		}
		return nil
	}
	if step == "" || seen[step] || len(sub.Events) != 1 || sub.Events[0] != eventstore.TypeDAGRunWaiting {
		return fmt.Errorf("%w: choose one unique approval step and only the waiting event", model.ErrInvalidSettings)
	}
	seen[step] = true
	if !settings.Enabled || !sub.Enabled {
		return nil
	}
	app, err := s.feishuSettings()
	name, id := s.approvalProject()
	_, allowed := app.ApprovalChat(name, id, settings.DAGName, step)
	if err != nil || !s.reusableChannelsAllowed() || !c.Enabled || !matchesApp(c, app) || !allowed || !slices.Contains(settings.Events, eventstore.TypeDAGRunWaiting) {
		return fmt.Errorf("%w: enable waiting and use an allowed step and active application channel", model.ErrInvalidSettings)
	}
	return nil
}

// ApprovalScope reads only this workflow and the selected channel. An explicit
// but disabled or broken route never falls back to the legacy group.
func (s *Service) ApprovalScope(ctx context.Context, t feishu.Target, app opssettings.FeishuSettings) (feishu.Scope, error) {
	var none feishu.Scope
	name, id := s.approvalProject()
	chat, allowed := app.ApprovalChat(name, id, t.DAGName, t.StepName)
	if !allowed || t.Project != name || t.ProjectID != id {
		return none, nil
	}
	scope := feishu.DefaultScope(app.AppID, app.TenantKey, chat, app.Platform)
	cfg, err := s.GetByDAGName(ctx, t.DAGName)
	if errors.Is(err, model.ErrSettingsNotFound) {
		return scope, nil
	}
	if err != nil {
		return none, err
	}
	if cfg == nil {
		return scope, nil
	}
	var selected *model.Subscription
	for i := range cfg.Subscriptions {
		sub := &cfg.Subscriptions[i]
		if sub.ApprovalStep != t.StepName {
			continue
		}
		if selected != nil {
			return none, model.ErrInvalidSettings
		}
		selected = sub
	}
	if selected == nil {
		return scope, nil
	}
	if !s.reusableChannelsAllowed() || !model.IsSubscriptionEventEnabled(cfg, *selected, eventstore.TypeDAGRunWaiting) {
		return none, nil
	}
	c, err := s.GetChannel(ctx, selected.ChannelID)
	if errors.Is(err, model.ErrChannelNotFound) {
		return none, nil
	}
	if err != nil {
		return none, err
	}
	if !approvalChannel(c) || !c.Enabled || !matchesApp(c, app) {
		return none, nil
	}
	scope.RouteID = c.ID
	switch c.Feishu.RecipientType {
	case "chat_id":
		scope.ChatID = c.Feishu.RecipientID
	case "open_id":
		scope.ChatID = ""
		scope.OpenID = c.Feishu.RecipientID
	default:
		return none, model.ErrInvalidSettings
	}
	return scope, nil
}

// The approval monitor owns actionable messages. Informational rules for
// other recipients still run, including failure and completion events.
func (s *Service) duplicateApproval(ctx context.Context, target model.Target, e chatbridge.NotificationEvent) bool {
	f := target.Feishu
	if f == nil || f.Mode != "app" {
		return false
	}
	if f.Format == "approval" {
		return true
	}
	if e.Type != eventstore.TypeDAGRunWaiting || e.Status == nil {
		return false
	}
	app, err := s.feishuSettings()
	if err != nil || !matchesApp(&model.Channel{Type: target.Type, Feishu: f}, app) {
		return false
	}
	for _, n := range e.Status.Nodes {
		if n == nil || n.Status != ir.NodeWaiting {
			continue
		}
		name, id := s.approvalProject()
		scope, err := s.ApprovalScope(ctx, feishu.Target{Project: name, ProjectID: id, DAGName: e.Status.Name, StepName: n.Step.Name}, app)
		if err == nil && ((f.RecipientType == "chat_id" && scope.ChatID == f.RecipientID) || (f.RecipientType == "open_id" && scope.OpenID == f.RecipientID)) {
			return true
		}
	}
	return false
}

func eligibleApproval(dag *ir.DAG, name string) bool {
	if dag == nil {
		return false
	}
	for i := range dag.Steps {
		step := &dag.Steps[i]
		if step.Name == name {
			return step.HumanTask == nil && step.Approval != nil && len(step.Approval.Required) == 0
		}
	}
	return false
}
