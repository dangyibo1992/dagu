// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/ir"
)

// Keep inputs, prompts, reasons and logs out of the listing. Read the decision
// from the checkpoint even if later steps have failed.
func approvalRecords(run *ir.DAGRunStatus) []api.ApprovalRecord {
	rows := []api.ApprovalRecord{}
	for _, n := range run.Nodes {
		if n == nil || n.Step.Approval == nil {
			continue
		}
		for _, entry := range n.PushBackHistory {
			if entry.HumanTask || entry.Step != n.Step.Name {
				continue
			}
			rows = append(rows, api.ApprovalRecord{Step: n.Step.Name, AttemptId: run.AttemptID,
				Iteration: entry.Iteration - 1, Outcome: "returned", Actor: entry.By, DecidedAt: entry.At})
		}
		row := api.ApprovalRecord{Step: n.Step.Name, AttemptId: run.AttemptID, Iteration: n.ApprovalIteration, RequestedAt: n.FinishedAt}
		switch {
		case n.RejectedAt != "":
			row.Outcome, row.Actor, row.DecidedAt = "rejected", n.RejectedBy, n.RejectedAt
		case n.ApprovedAt != "":
			row.Outcome, row.Actor, row.DecidedAt = "approved", n.ApprovedBy, n.ApprovedAt
		case n.Status == ir.NodeWaiting && !run.Status.IsTerminal():
			row.Outcome = "pending"
			if row.RequestedAt == "" && run.Status == ir.Waiting {
				row.RequestedAt = run.FinishedAt
			}
		case n.Status == ir.NodeWaiting && run.Status.IsTerminal():
			row.Outcome, row.DecidedAt = "cancelled", run.FinishedAt
		case n.Status == ir.NodeAborted && n.ApprovalClosedAt != "":
			row.Outcome, row.RequestedAt, row.DecidedAt = "cancelled", n.ApprovalRequestedAt, n.ApprovalClosedAt
			if n.ApprovalExpired {
				row.Outcome = "expired"
			}
		case n.Status == ir.NodeAborted && run.Status == ir.Aborted && n.FinishedAt != "" && n.FinishedAt == run.FinishedAt:
			row.Outcome, row.RequestedAt, row.DecidedAt = "cancelled", "", n.FinishedAt
		default:
			continue
		}
		rows = append(rows, row)
	}
	return rows
}
