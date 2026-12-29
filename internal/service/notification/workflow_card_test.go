// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package notification

import (
	"io"
	"net/http"
	"path/filepath"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/eventstore"
	"github.com/dagucloud/dagu/v2/internal/ir"
	model "github.com/dagucloud/dagu/v2/internal/notification"
	"github.com/dagucloud/dagu/v2/internal/persis"
	filedagrun "github.com/dagucloud/dagu/v2/internal/persis/file/dagrun"
	_ "github.com/dagucloud/dagu/v2/internal/runtime/builtin/command"
	"github.com/dagucloud/dagu/v2/internal/service/chatbridge"
	"github.com/dagucloud/dagu/v2/internal/spec"
	"github.com/stretchr/testify/require"
)

func TestConditionalCardDelivery(t *testing.T) {
	ctx := t.Context()
	dag, err := spec.Load(ctx, filepath.Join("..", "..", "..", "examples", "feishu-conditional.yaml"))
	require.NoError(t, err)
	repo := persis.NewDAGRunRepository(filedagrun.NewStore(t.TempDir()), nil, persis.DAGRunRepositoryOptions{})
	var sent []string
	s := newFeishuTestService(func(req *http.Request) (*http.Response, error) {
		body, err := io.ReadAll(req.Body)
		require.NoError(t, err)
		sent = append(sent, string(body))
		return feishuResponse(http.StatusOK, `{"code":0}`), nil
	})
	WithCardRuns(repo)(s)
	target := model.Target{Name: "Operations", Type: model.ProviderFeishu, Feishu: &model.FeishuTarget{
		Mode: "webhook", Format: "card", WebhookURL: feishuTestEndpoint,
	}}
	save := func(retry bool, outputs string) chatbridge.NotificationEvent {
		t.Helper()
		att, err := repo.CreateAttempt(ctx, dag, time.Now(), "run-1", persis.DAGRunCreateAttemptOptions{Retry: retry})
		require.NoError(t, err)
		st := ir.DAGRunStatus{Name: dag.Name, DAGRunID: "run-1", AttemptID: att.ID(), Status: ir.Succeeded,
			Nodes: []*ir.Node{{Step: dag.Steps[0], Status: ir.NodeSucceeded, StepOutputsValue: &outputs}},
		}
		require.NoError(t, att.Open(ctx))
		require.NoError(t, att.Write(ctx, st))
		require.NoError(t, att.Close(ctx))
		event := eventstore.NewDAGRunEvent(eventstore.Source{}, eventstore.TypeDAGRunSucceeded, &st, nil)
		snapshot, err := eventstore.DAGRunStatusFromEvent(event)
		require.NoError(t, err)
		return chatbridge.NotificationEvent{Type: event.Type, Status: snapshot, ObservedAt: event.RecordedAt}
	}
	silent := save(false, `{"notify_send":"false"}`)
	require.NoError(t, s.sendFeishu(ctx, target, []chatbridge.NotificationEvent{silent}))
	require.Empty(t, sent)
	loud := save(true, `{"notify_send":"true"}`)
	require.NoError(t, s.sendFeishu(ctx, target, []chatbridge.NotificationEvent{silent, loud}))
	require.Len(t, sent, 1)
	require.Contains(t, sent[0], "Report ready")

	partial := loud
	partial.Type = eventstore.TypeDAGRunPartiallySucceeded
	missing := *loud.Status
	missing.DAGRunID = "expired"
	unverified := chatbridge.NotificationEvent{Type: partial.Type, Status: &missing}
	require.NoError(t, s.sendFeishu(ctx, target, []chatbridge.NotificationEvent{unverified, partial}))
	require.Len(t, sent, 2)
	require.Contains(t, sent[1], "Report ready")

	target.Name = "Other channel"
	require.NoError(t, s.sendFeishu(ctx, target, []chatbridge.NotificationEvent{loud, feishuFailure()}))
	require.Len(t, sent, 4)
	require.Contains(t, sent[2], "dag.run.succeeded")
	require.Contains(t, sent[3], "dag.run.failed")
}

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
	for _, v := range []string{`{"notify_send":"false"}`, `{"notify_send":true}`, `{"notify_send":"True"}`, `{}`, `invalid`, `{"notify_send":"true"}`} {
		data = v
		if v == `{"notify_send":"true"}` {
			node.MaskedOutputs = &ir.MaskedOutputs{Published: []string{"notify_send"}}
		}
		msg, ok = renderRule(rule, event, st, runLinks{})
		require.True(t, ok)
		require.True(t, msg.skip)
	}
}
