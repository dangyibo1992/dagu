// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later
package api

import (
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/stretchr/testify/require"
	"testing"
)

func TestApprovalRecords(t *testing.T) {
	step := ir.Step{Name: "promote image", Approval: &ir.ApprovalConfig{}}
	run := &ir.DAGRunStatus{Status: ir.Failed, AttemptID: "a", Nodes: []*ir.Node{
		{Step: step, ApprovedAt: "later", ApprovedBy: "reviewer", FinishedAt: "earlier", Status: ir.NodeSucceeded, PushBackHistory: []ir.PushBackEntry{{Step: step.Name, Iteration: 1, By: "bob"}}},
		{Step: step, Status: ir.NodeNotStarted}, {Status: ir.NodeWaiting},
	}}
	records := approvalRecords(run)
	require.Len(t, records, 2)
	require.Equal(t, "returned", records[0].Outcome)
	require.Equal(t, "approved", records[1].Outcome)
	require.Equal(t, "reviewer", records[1].Actor)
	require.Equal(t, "earlier", records[1].RequestedAt)
	n := &ir.Node{Step: step, Status: ir.NodeWaiting}
	run.Nodes = []*ir.Node{n}
	run.Status = ir.Waiting
	require.Equal(t, "pending", approvalRecords(run)[0].Outcome)
	n.RejectedAt = "now"
	require.Equal(t, "rejected", approvalRecords(run)[0].Outcome)
	n.RejectedAt = ""
	n.Status = ir.NodeAborted
	n.ApprovalClosedAt = "now"
	require.Equal(t, "cancelled", approvalRecords(run)[0].Outcome)
	n.ApprovalExpired = true
	require.Equal(t, "expired", approvalRecords(run)[0].Outcome)
}
