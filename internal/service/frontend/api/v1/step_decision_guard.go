// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"context"
	"errors"
	"fmt"

	"github.com/dagucloud/dagu/v2/internal/dagrun"
	"github.com/dagucloud/dagu/v2/internal/ir"
)

// StepDecisionGuard reports whether the run's latest state still shows the
// wait a caller decided. The step decision handlers run it under the
// compare-and-swap that records the decision, on the state the swap locks,
// so the answer is about the state the decision is written to.
type StepDecisionGuard func(status *ir.DAGRunStatus, node *ir.Node) error

type stepDecisionGuardKey struct{}

// errStepWaitChanged is what a guard's refusal is answered as: the same
// state change the handlers answer a step that stopped waiting with.
var errStepWaitChanged = errors.New("the step waits for approval again as a new approval; decide the new wait")

// WithStepDecisionGuard returns ctx under which ApproveDAGRunStep and
// RejectDAGRunStep record their decision only when guard accepts the run's
// latest state and the waiting step. A caller that decides for a person who
// saw one particular wait of a step, such as a card in a chat, sets one so
// the decision cannot land on a later wait of the same step that began
// between the caller's check and the write. Web requests can separately
// identify the iteration the reviewer saw.
func WithStepDecisionGuard(ctx context.Context, guard StepDecisionGuard) context.Context {
	if guard == nil {
		return ctx
	}
	return context.WithValue(ctx, stepDecisionGuardKey{}, guard)
}

// checkStepDecisionGuard runs the guard ctx carries against the state the
// decision is about to be written to. It reports nil without a guard.
func checkStepDecisionGuard(ctx context.Context, status *ir.DAGRunStatus, node *ir.Node) error {
	guard, ok := ctx.Value(stepDecisionGuardKey{}).(StepDecisionGuard)
	if !ok || guard == nil {
		return nil
	}
	if err := guard(status, node); err != nil {
		return errStepWaitChanged
	}
	return nil
}

var errReviewChanged = errors.New("the reviewed step has run again. Refresh and review the new result before deciding")

// compareAndSwapApproval validates the review under the same lock as the
// decision. A push-back can leave both the run and the step waiting again.
func (a *API) compareAndSwapApproval(
	ctx context.Context, ref ir.DAGRunRef, status *ir.DAGRunStatus,
	stepName string, attempt dagrun.Attempt, params reviewParams, reject bool, decide func(*ir.DAGRunStatus, *ir.Node) error,
) (*ir.DAGRunStatus, bool, error) {
	reviewed := params.ExpectedIteration
	if reviewed != nil && *reviewed < 0 {
		return nil, false, badRequest("expectedIteration must be non-negative")
	}
	if reviewed == nil {
		// Older clients still decide the wait observed by this request.
		if idx := findStepByName(status.Nodes, stepName); idx >= 0 {
			reviewed = new(status.Nodes[idx].ApprovalIteration)
		}
	}
	updated, swapped, err := a.compareAndSwapManualStatus(ctx, ref, status, func(latest *ir.DAGRunStatus) error {
		if !sameReview(status, latest) {
			return errReviewChanged
		}
		idx := findStepByName(latest.Nodes, stepName)
		if idx < 0 {
			return fmt.Errorf("step %s not found in DAG %s", stepName, latest.Name)
		}
		node := latest.Nodes[idx]
		if err := requireApprovalNode(node, stepName); err != nil {
			return err
		}
		if node.Status != ir.NodeWaiting {
			return fmt.Errorf("step %s is not waiting for approval (status: %s)", stepName, node.Status)
		}
		if reviewed != nil && *reviewed != node.ApprovalIteration {
			return errReviewChanged
		}
		if err := checkStepDecisionGuard(ctx, latest, node); err != nil {
			return err
		}
		if err := a.checkReview(ctx, attempt, latest, params, reject); err != nil {
			return err
		}
		return decide(latest, node)
	})
	if errors.Is(err, errReviewChanged) || (err == nil && !swapped && params.ExpectedAttemptId != nil) {
		return nil, false, reviewConflict(errReviewChanged.Error())
	}
	// Return the original response code, not the generic invalid-mutation 400.
	if apiErr, ok := errors.AsType[*Error](err); ok {
		return nil, false, apiErr
	}
	return updated, swapped, err
}
