// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package notification

import (
	"testing"

	"github.com/dagucloud/dagu/v2/internal/eventstore"
	"github.com/dagucloud/dagu/v2/internal/feishu"
	"github.com/dagucloud/dagu/v2/internal/ir"
	model "github.com/dagucloud/dagu/v2/internal/notification"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	"github.com/dagucloud/dagu/v2/internal/service/chatbridge"
	"github.com/stretchr/testify/require"
)

func TestFeishuChannelBinding(t *testing.T) {
	s := New(newMemoryStore(), nil)
	app := opssettings.FeishuSettings{Platform: "feishu", AppID: "cli_demo", TenantKey: "tenant"}
	s.feishu = &feishuDelivery{settings: func() (opssettings.FeishuSettings, error) { return app, nil }}
	cfg := &model.FeishuTarget{Mode: "app", Format: "approval", RecipientType: "email", RecipientID: "demo@example.org"}
	input := &model.Channel{Name: "purchase", Enabled: true, Type: model.ProviderFeishu, Feishu: cfg}
	_, err := s.SaveChannel(t.Context(), input, "admin")
	require.ErrorIs(t, err, model.ErrInvalidSettings)
	cfg.Format = "card"
	cfg.RecipientID = "not an email"
	_, err = s.SaveChannel(t.Context(), input, "admin")
	require.ErrorIs(t, err, model.ErrInvalidSettings)
	cfg.RecipientID = "demo@example.org"
	saved, err := s.SaveChannel(t.Context(), input, "admin")
	require.NoError(t, err)
	require.Equal(t, "tenant", saved.Feishu.TenantKey)
	require.Equal(t, "cli_demo", saved.Feishu.AppID)
	input.ID = saved.ID
	app.TenantKey = "other"
	_, err = s.SaveChannel(t.Context(), input, "admin")
	require.ErrorIs(t, err, model.ErrInvalidSettings)
}

func TestFeishuApprovalPrecedence(t *testing.T) {
	ctx := t.Context()
	store := newMemoryStore()
	s := New(store, nil)
	app := opssettings.FeishuSettings{Platform: "feishu", AppID: "cli_demo", TenantKey: "tenant", ChatID: "oc_old", Routes: []opssettings.FeishuRoute{{DAG: "ER", Step: "buy"}}}
	s.feishu = &feishuDelivery{settings: func() (opssettings.FeishuSettings, error) { return app, nil }}
	target := feishu.Target{DAGName: "ER", StepName: "buy"}
	check := func(chat, open string) {
		t.Helper()
		scope, err := s.ApprovalScope(ctx, target, app)
		require.NoError(t, err)
		require.Equal(t, chat, scope.ChatID)
		require.Equal(t, open, scope.OpenID)
	}
	check("oc_old", "")
	config := &model.FeishuTarget{Mode: "app", Format: "approval", RecipientType: "chat_id", RecipientID: "oc_new", AppID: "cli_demo", TenantKey: "wrong"}
	ch := &model.Channel{Name: "purchase", Enabled: true, Type: model.ProviderFeishu, Feishu: config}
	_, err := s.SaveChannel(ctx, ch, "admin")
	require.ErrorIs(t, err, model.ErrInvalidSettings)
	ch.Feishu.TenantKey = app.TenantKey
	ch, err = s.SaveChannel(ctx, ch, "admin")
	require.NoError(t, err)
	waiting := []eventstore.EventType{eventstore.TypeDAGRunWaiting}
	settings := &model.Settings{Enabled: true, DAGName: "ER", Events: waiting, Subscriptions: []model.Subscription{{ChannelID: ch.ID, Enabled: true, Events: waiting, ApprovalStep: "unlisted"}}}
	_, err = s.Save(ctx, settings, "author")
	require.ErrorIs(t, err, model.ErrInvalidSettings)
	settings.Subscriptions[0].ApprovalStep = "buy"
	_, err = s.Save(ctx, settings, "author")
	require.NoError(t, err)
	check("oc_new", "")
	require.ErrorIs(t, s.DeleteChannel(ctx, ch.ID), model.ErrChannelInUse)
	alert := ch.ToTarget()
	alert.Feishu.Format = "card"
	event := chatbridge.NotificationEvent{Type: eventstore.TypeDAGRunWaiting, Status: &ir.DAGRunStatus{Name: "ER", Nodes: []*ir.Node{{Status: ir.NodeWaiting, Step: ir.Step{Name: "buy"}}}}}
	require.True(t, s.duplicateApproval(ctx, alert, event))
	alert.Feishu.RecipientID = "oc_other"
	require.False(t, s.duplicateApproval(ctx, alert, event))
	settings.Subscriptions[0].Enabled = false
	_, err = s.Save(ctx, settings, "author")
	require.NoError(t, err)
	check("", "")
	settings.Subscriptions[0].Enabled = true
	_, err = s.Save(ctx, settings, "author")
	require.NoError(t, err)
	ch.Feishu.RecipientType = "open_id"
	ch.Feishu.RecipientID = "ou_person"
	_, err = s.SaveChannel(ctx, ch, "admin")
	require.NoError(t, err)
	check("", "ou_person")
	app.Platform = "lark"
	check("", "")
	app.Platform = "feishu"
	ch.Enabled = false
	_, err = s.SaveChannel(ctx, ch, "admin")
	require.NoError(t, err)
	check("", "")
}

func TestFeishuApprovalProjectScope(t *testing.T) {
	ctx := t.Context()
	s := New(newMemoryStore(), nil, WithProjectsEnabled(true), WithProject("alpha"), WithProjectID("p1"))
	app := opssettings.FeishuSettings{Platform: "feishu", AppID: "cli_demo", TenantKey: "tenant", ChatID: "oc_default", Routes: []opssettings.FeishuRoute{
		{DAG: "pay", Step: "buy"}, {Project: "alpha", ProjectID: "p1", DAG: "pay", Step: "buy"},
	}}
	s.feishu = &feishuDelivery{settings: func() (opssettings.FeishuSettings, error) { return app, nil }}
	target := feishu.Target{Project: "alpha", ProjectID: "p1", DAGName: "pay", StepName: "buy"}
	check := func(tgt feishu.Target, want string) {
		t.Helper()
		scope, err := s.ApprovalScope(ctx, tgt, app)
		require.NoError(t, err)
		require.Equal(t, want, scope.ChatID)
	}
	check(target, "")
	app.Routes[1].ChatID = "oc_alpha"
	check(target, "oc_alpha")
	check(feishu.Target{DAGName: "pay", StepName: "buy"}, "")
	other := target
	other.ProjectID = "recreated"
	check(other, "")
	ch, err := s.SaveChannel(ctx, &model.Channel{Name: "buy", Enabled: true, Type: model.ProviderFeishu,
		Feishu: &model.FeishuTarget{Mode: "app", Format: "approval", RecipientType: "chat_id", RecipientID: "oc_private", AppID: app.AppID, TenantKey: app.TenantKey}}, "admin")
	require.NoError(t, err)
	waiting := []eventstore.EventType{eventstore.TypeDAGRunWaiting}
	settings := &model.Settings{Enabled: true, DAGName: "pay", Events: waiting, Subscriptions: []model.Subscription{{ChannelID: ch.ID, Enabled: true, Events: waiting, ApprovalStep: "buy"}}}
	_, err = s.Save(ctx, settings, "admin")
	require.NoError(t, err)
	check(target, "oc_private")
	settings.Subscriptions[0].Enabled = false
	_, err = s.Save(ctx, settings, "admin")
	require.NoError(t, err)
	check(target, "")
}

func TestFeishuWebhookCannotClaimStep(t *testing.T) {
	s := New(newMemoryStore(), nil)
	err := s.validateApprovalStep(&model.Settings{}, model.Subscription{ApprovalStep: "buy"}, &model.Channel{Type: model.ProviderLark, Feishu: &model.FeishuTarget{Mode: "webhook", Format: "card"}}, map[string]bool{})
	require.ErrorIs(t, err, model.ErrInvalidSettings)
}

func TestFeishuStepEligibility(t *testing.T) {
	dag := &ir.DAG{Steps: []ir.Step{{Name: "ordinary"}, {Name: "sign", Approval: &ir.ApprovalConfig{}}, {Name: "ticket", Approval: &ir.ApprovalConfig{Required: []string{"ticket"}}}}}
	require.True(t, eligibleApproval(dag, "sign"))
	for _, step := range []string{"ordinary", "ticket", "not-present"} {
		require.False(t, eligibleApproval(dag, step))
	}
}
