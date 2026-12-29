// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package notification

import (
	"context"
	"encoding/json"
	"net/url"
	"strings"
	"time"

	"github.com/dagucloud/dagu/v2/internal/eventstore"
	"github.com/dagucloud/dagu/v2/internal/ir"
	model "github.com/dagucloud/dagu/v2/internal/notification"
	"github.com/dagucloud/dagu/v2/internal/persis"
	"github.com/dagucloud/dagu/v2/internal/service/chatbridge"
)

func WithCardRuns(r *persis.DAGRunRepository) Option {
	return func(s *Service) { s.cardRuns = r }
}

func (s *Service) renderChannelMessage(ctx context.Context, target model.Target, event chatbridge.NotificationEvent, test bool) (feishuMessage, error) {
	if !test && target.Feishu.Format == "card" && event.Connection == nil {
		switch event.Type {
		case eventstore.TypeDAGRunWaiting, eventstore.TypeDAGRunFailed, eventstore.TypeDAGRunSucceeded, eventstore.TypeDAGRunPartiallySucceeded:
			if msg, ok := s.workflowMessage(ctx, target.Name, event); ok {
				return msg, nil
			}
		}
	}
	return renderFeishu(*target.Feishu, event, s.runLinks(), test)
}

// Use the run's own definition, never the current file or another attempt's outputs.
func (s *Service) workflowMessage(ctx context.Context, channel string, event chatbridge.NotificationEvent) (feishuMessage, bool) {
	st := event.Status
	if s.cardRuns == nil || st == nil || !st.Parent.Zero() {
		return feishuMessage{}, false
	}
	kind := event.Type
	if kind == eventstore.TypeDAGRunPartiallySucceeded {
		kind = eventstore.TypeDAGRunSucceeded
	}
	// A default success card would bypass when_output if the attempt has
	// been superseded or its rules cannot be verified. Waiting and failure
	// cards have no conditions and keep the default renderer.
	unverified := func() (feishuMessage, bool) {
		if kind == eventstore.TypeDAGRunSucceeded {
			return feishuMessage{skip: true}, true
		}
		return feishuMessage{}, false
	}
	if st.AttemptID == "" {
		return unverified()
	}
	attempt, err := s.cardRuns.FindAttempt(ctx, ir.NewDAGRunRef(st.Name, st.DAGRunID))
	if err != nil || attempt.ID() != st.AttemptID {
		return unverified()
	}
	dag, err := attempt.ReadDAG(ctx)
	if err != nil || dag == nil || dag.Name != st.Name || dag.ValidateCards() != nil {
		return unverified()
	}
	for _, rule := range dag.Notifications {
		if rule.Channel != channel || "dag.run."+rule.Event != string(kind) {
			continue
		}
		current, err := attempt.ReadStatus(ctx)
		if err != nil || current == nil || current.AttemptID != st.AttemptID || current.DAGRunID != st.DAGRunID || current.Name != st.Name {
			current = nil
		}
		return renderRule(rule, event, current, s.runLinks())
	}
	return feishuMessage{}, false
}

func renderRule(rule ir.CardNotification, event chatbridge.NotificationEvent, current *ir.DAGRunStatus, links runLinks) (feishuMessage, bool) {
	// A missing, masked or stale output must never trigger a conditional card.
	if rule.WhenOutput != "" && cardOutput(current, rule.WhenOutput) != "true" {
		return feishuMessage{skip: true}, true
	}
	return workflowCard(rule.Template, event, current, links)
}

// Only declared, unmasked notify_ strings can be interpolated. No log, env or error access.
func cardOutput(st *ir.DAGRunStatus, ref string) string {
	const missing = "暂无数据"
	id, key, _ := strings.Cut(ref, ".")
	if st == nil || !strings.HasPrefix(key, "notify_") {
		return missing
	}
	for _, n := range st.Nodes {
		if n == nil || n.Step.ID != id || n.Status != ir.NodeSucceeded || n.StepOutputsValue == nil || n.MaskedOutputs.HasPublished(key) {
			continue
		}
		var vals map[string]json.RawMessage
		var value string
		if json.Unmarshal([]byte(*n.StepOutputsValue), &vals) != nil || json.Unmarshal(vals[key], &value) != nil || value == "" || len(value) > 384 || strings.ContainsAny(value, "\r\n\x00") {
			return missing
		}
		return value
	}
	return missing
}

func workflowCard(t ir.CardTemplate, event chatbridge.NotificationEvent, current *ir.DAGRunStatus, links runLinks) (feishuMessage, bool) {
	plain := func(text string) map[string]string {
		return map[string]string{"tag": "plain_text", "content": strings.ReplaceAll(text, "<", "＜")}
	}
	elements := []any{}
	add := func(text string) { elements = append(elements, map[string]any{"tag": "div", "text": plain(text)}) }
	var lines []string
	for _, f := range t.Fields {
		value := f.Value
		if f.Output != "" {
			value = cardOutput(current, f.Output)
		}
		lines = append(lines, f.Label+"："+value)
	}
	if event.Type == eventstore.TypeDAGRunFailed {
		for _, node := range event.Status.Nodes {
			if node != nil && node.Status == ir.NodeFailed {
				lines = append(lines, "失败步骤："+node.Step.Name)
				break
			}
		}
	}
	if len(lines) > 0 {
		add(strings.Join(lines, "\n"))
	}
	if t.Note != "" {
		add(t.Note)
	}
	link := links.url(links.run(event.Status))
	if u, err := url.Parse(link); err == nil && u.Host != "" && u.User == nil && (u.Scheme == "https" || u.Scheme == "http") && t.Button != "" {
		button := map[string]any{"tag": "button", "type": "primary", "text": plain(t.Button), "url": link}
		elements = append(elements, map[string]any{"tag": "action", "actions": []any{button}})
	}
	at := event.ObservedAt.In(time.FixedZone("CST", 8*3600)).Format("2006-01-02 15:04")
	elements = append(elements, map[string]any{"tag": "note", "elements": []any{plain(at + "（北京时间） · 运行 " + event.Status.DAGRunID)}})
	data, err := json.Marshal(map[string]any{"header": map[string]any{"template": t.Color, "title": plain(t.Title)}, "elements": elements})
	return feishuMessage{kind: "interactive", content: data}, err == nil && len(data) <= 18*1024
}
