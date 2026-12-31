// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package dagu

import (
	"context"
	"errors"
	"net/http"

	api "github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/audit"
	"github.com/dagucloud/dagu/v2/internal/feishu"
	"github.com/dagucloud/dagu/v2/internal/ir"
	frontendapi "github.com/dagucloud/dagu/v2/internal/service/frontend/api/v1"
)

// feishuSource marks an audit entry as a decision that came from a Feishu
// card, made as the matched Dagu user. It names no credential: the user in
// the context is the whole attribution.
var feishuSource = audit.SourceContext{Source: "feishu", Surface: "feishu_card"}

// errUnexpectedDecision reports a handler answer that names neither a
// recorded decision nor a refusal.
var errUnexpectedDecision = errors.New("Dagu answered the step decision in an unexpected way")

// StepDecider applies a step decision the way the web UI does. The API
// implements it.
type StepDecider interface {
	ExecuteChecker
	ApproveDAGRunStep(ctx context.Context, request api.ApproveDAGRunStepRequestObject) (api.ApproveDAGRunStepResponseObject, error)
	RejectDAGRunStep(ctx context.Context, request api.RejectDAGRunStepRequestObject) (api.RejectDAGRunStepResponseObject, error)
}

// Decider applies a card decision to Dagu through ApproveDAGRunStep and
// RejectDAGRunStep, the handlers the web UI uses, so the decision gets
// their checks, their compare-and-swap against the latest run state, their
// resume, and their audit entries. The decision is made as the Dagu user
// matched to the operator. The user is read afresh and the handlers enforce
// that user's role, so no right is borrowed from the integration or from
// an administrator.
type Decider struct {
	API     StepDecider
	Project ProjectResolver
}

// Decide applies action to the waiting instance. It maps what the handlers
// answer to the decision service's terms:
//
//   - a recorded approval is PhaseResuming when the run was also queued to
//     resume, PhaseBlocked when resume failed after the write, and
//     PhaseDecided when more decisions are needed;
//   - a recorded rejection is PhaseDecided;
//   - feishu.ErrNotWaiting and feishu.ErrAlreadyDecided mean Dagu's state
//     had moved on before anything was recorded — the step or the run no
//     longer waits, or the compare-and-swap lost to a decision made
//     elsewhere — so the decision had no effect;
//   - feishu.ErrRefused means Dagu refused the decision before recording
//     anything: the user's right went, or the server forbids running DAGs;
//   - any other error leaves the outcome unknown, whether or not it was
//     recorded.
//
// The handlers record the decision only while the step still waits as the
// instance w names. A push-back or a new attempt that made the step wait
// again between the caller's check and the write is a new wait nobody has
// seen; the guard refuses it under the compare-and-swap, so the decision
// has no effect and answers ErrAlreadyDecided.
func (d *Decider) Decide(ctx context.Context, w feishu.WaitingInstance, action feishu.Action, by feishu.Actor) (feishu.Phase, error) {
	handler := d.API
	if w.Target.Project != "" || w.Target.ProjectID != "" {
		p, err := d.Project.lookup(ctx, w.Target.Project, w.Target.ProjectID)
		if err != nil {
			return feishu.PhaseUnknown, feishu.ErrRefused
		}
		handler = p.API
	}
	ctx, err := handler.TrustedUserContext(ctx, by.UserID, feishuSource)
	if err != nil {
		return feishu.PhaseUnknown, feishu.ErrRefused
	}
	ctx = frontendapi.WithStepDecisionGuard(ctx, func(status *ir.DAGRunStatus, node *ir.Node) error {
		if status == nil || node == nil || waitingIDFor(status, node, w.Target) != w.ID {
			return errors.New("the step waits as another approval")
		}
		current, err := handler.TrustedUserContext(ctx, by.UserID, feishuSource)
		if err != nil || !handler.CanExecuteDAGRun(current, status) || !feishu.ActionStillAllowed(ctx) {
			return feishu.ErrRefused
		}
		return nil
	})
	ref := w.Target
	switch action {
	case feishu.ActionApprove:
		resp, err := handler.ApproveDAGRunStep(ctx, api.ApproveDAGRunStepRequestObject{
			Name: api.DAGName(ref.DAGName), DagRunId: api.DAGRunId(ref.RunID),
			StepName: api.StepName(ref.StepName), Body: &api.ApproveStepRequest{},
		})
		if err != nil {
			if frontendapi.IsStaleManualResume(err) {
				return feishu.PhaseBlocked, nil
			}
			return feishu.PhaseUnknown, notApplied(err)
		}
		switch r := resp.(type) {
		case *api.ApproveDAGRunStep200JSONResponse:
			return approvedPhase(r.Resumed), nil
		case api.ApproveDAGRunStep200JSONResponse:
			return approvedPhase(r.Resumed), nil
		case *api.ApproveDAGRunStep503JSONResponse, api.ApproveDAGRunStep503JSONResponse:
			// The approval is recorded; only the resume failed.
			return feishu.PhaseBlocked, nil
		case *api.ApproveDAGRunStep404JSONResponse, api.ApproveDAGRunStep404JSONResponse:
			return feishu.PhaseUnknown, feishu.ErrNotWaiting
		case *api.ApproveDAGRunStep400JSONResponse, api.ApproveDAGRunStep400JSONResponse:
			return feishu.PhaseUnknown, feishu.ErrAlreadyDecided
		}
		return feishu.PhaseUnknown, errUnexpectedDecision
	case feishu.ActionReject:
		resp, err := handler.RejectDAGRunStep(ctx, api.RejectDAGRunStepRequestObject{
			Name: api.DAGName(ref.DAGName), DagRunId: api.DAGRunId(ref.RunID),
			StepName: api.StepName(ref.StepName),
		})
		if err != nil {
			return feishu.PhaseUnknown, notApplied(err)
		}
		switch resp.(type) {
		case *api.RejectDAGRunStep200JSONResponse, api.RejectDAGRunStep200JSONResponse:
			return feishu.PhaseDecided, nil
		case *api.RejectDAGRunStep404JSONResponse, api.RejectDAGRunStep404JSONResponse:
			return feishu.PhaseUnknown, feishu.ErrNotWaiting
		case *api.RejectDAGRunStep400JSONResponse, api.RejectDAGRunStep400JSONResponse:
			return feishu.PhaseUnknown, feishu.ErrAlreadyDecided
		}
		return feishu.PhaseUnknown, errUnexpectedDecision
	}
	return feishu.PhaseUnknown, feishu.ErrRefused
}

func approvedPhase(resumed bool) feishu.Phase {
	if resumed {
		return feishu.PhaseResuming
	}
	return feishu.PhaseDecided
}

// notApplied words an error the handlers returned before they recorded
// anything: a refusal, a run or step that is gone, or a state that changed
// under the decision. Any other error is returned as it is, since whether
// it recorded anything is not known.
func notApplied(err error) error {
	var apiErr *frontendapi.Error
	if errors.As(err, &apiErr) {
		switch apiErr.HTTPStatus {
		case http.StatusForbidden, http.StatusUnauthorized:
			return feishu.ErrRefused
		case http.StatusNotFound:
			return feishu.ErrNotWaiting
		case http.StatusBadRequest, http.StatusConflict:
			return feishu.ErrAlreadyDecided
		}
	}
	return err
}
