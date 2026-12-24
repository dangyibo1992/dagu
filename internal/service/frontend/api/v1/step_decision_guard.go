// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"context"
	"errors"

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
// between the caller's check and the write. Without a guard the handlers
// decide whatever wait is current, as they do for the web UI.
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
