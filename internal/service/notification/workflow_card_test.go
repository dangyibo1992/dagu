// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package notification

import (
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/eventstore"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/service/chatbridge"
	"github.com/stretchr/testify/require"
)

func TestWorkflowCard(t *testing.T) {
	data := `{"notify_price":"¥733.05","token":"private"}`
	node := &ir.Node{Step: ir.Step{ID: "quote", Name: "核对报价"}, Status: ir.NodeSucceeded, StepOutputsValue: &data, Error: "private"}
	status := &ir.DAGRunStatus{Name: "workflow", DAGRunID: "abc", Nodes: []*ir.Node{node}}
	event := chatbridge.NotificationEvent{Status: status, Type: eventstore.TypeDAGRunWaiting, ObservedAt: time.Date(2026, 12, 24, 9, 42, 0, 0, time.UTC)}
	tpl := ir.CardTemplate{Title: "补购审批", Color: "orange", Button: "查看", Fields: []ir.CardField{{Label: "报价", Output: "quote.notify_price"}}}
	render := func(host string) string {
		msg, ok := workflowCard(tpl, event, status, runLinks{publicURL: host})
		require.True(t, ok)
		require.NotContains(t, string(msg.content), "private")
		return string(msg.content)
	}
	text := render("https://dagu.example")
	require.Contains(t, text, "报价：¥733.05")
	require.Contains(t, text, "17:42")
	require.Contains(t, text, "https://dagu.example/dag-runs/workflow/abc")
	node.MaskedOutputs = &ir.MaskedOutputs{Published: []string{"notify_price"}}
	require.Contains(t, render(""), "暂无数据")
	require.NotContains(t, render("https://user:private@example.org"), "button")
	event.Type = eventstore.TypeDAGRunFailed
	node.Status = ir.NodeFailed
	node.MaskedOutputs = nil
	require.Contains(t, render(""), "失败步骤：核对报价")
	require.NotContains(t, render(""), "733.05")
}

func TestConditionalCard(t *testing.T) {
	rule := ir.CardNotification{WhenOutput: "report.notify_send", Template: ir.CardTemplate{Title: "Windows Defender", Color: "orange", Fields: []ir.CardField{{Label: "Hosts", Output: "report.notify_hosts"}}}}
	data := `{"notify_send":"true","notify_hosts":"win01"}`
	node := &ir.Node{Step: ir.Step{ID: "report"}, Status: ir.NodeSucceeded, StepOutputsValue: &data}
	st := &ir.DAGRunStatus{Name: "defender", DAGRunID: "abc", Nodes: []*ir.Node{node}}
	event := chatbridge.NotificationEvent{Type: eventstore.TypeDAGRunSucceeded, Status: st}
	msg, ok := renderRule(rule, event, st, runLinks{})
	require.True(t, ok)
	require.False(t, msg.skip)
	require.Contains(t, string(msg.content), "win01")
	for _, v := range []string{`{"notify_send":"false"}`, `{}`, `invalid`, `{"notify_send":"true"}`} {
		data = v
		if v == `{"notify_send":"true"}` {
			node.MaskedOutputs = &ir.MaskedOutputs{Published: []string{"notify_send"}}
		}
		msg, ok = renderRule(rule, event, st, runLinks{})
		require.True(t, ok)
		require.True(t, msg.skip)
	}
}
