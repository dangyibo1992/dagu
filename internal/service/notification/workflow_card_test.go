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
