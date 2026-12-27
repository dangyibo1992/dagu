// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"context"
	"net/http"
	"strings"

	api "github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/dagrun"
	"github.com/dagucloud/dagu/v2/internal/dispatch"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/runtime/workspacebundle"
)

// All eight review operations accept the same query parameters. Conversion
// from their generated types keeps the checks identical for root and child
// runs, approvals and typed human tasks.
type reviewParams api.ApproveDAGRunStepParams

// Distinct snapshots in the same attempt are different reviews even for
// clients that did not supply an expected digest.
func sameReview(seen, latest *ir.DAGRunStatus) bool {
	if seen.DAGRun() != latest.DAGRun() || seen.AttemptID != latest.AttemptID {
		return false
	}
	if seen.WaitingBundle == nil || latest.WaitingBundle == nil {
		return seen.WaitingBundle == latest.WaitingBundle
	}
	return *seen.WaitingBundle == *latest.WaitingBundle
}

func reviewConflict(message string) *Error {
	return &Error{HTTPStatus: http.StatusConflict, Code: api.ErrorCodeConflict, Message: message}
}

func (a *API) requireReviewAccess(ctx context.Context, status *ir.DAGRunStatus) error {
	if err := a.requireDAGRunStatusExecute(ctx, status); err != nil {
		return err
	}
	scope, scoped := projectScopeFrom(ctx)
	if !scoped {
		if a.ProjectsEnabled() || (a.config != nil && a.config.ProjectsEnabled) {
			return errInsufficientPermissions
		}
		return nil
	}
	p := scope.Project
	if p.ID == "" || p.Deleting || !scope.Role.CanExecute() {
		return errInsufficientPermissions
	}
	if name := a.dagRunMgr.Project(); name != "" && !strings.EqualFold(name, p.Name) {
		return errInsufficientPermissions
	}
	// The caller may have waited for an attempt to settle. A removed or
	// recreated project must not inherit a decision made for the old one.
	if a.projectAccess != nil {
		caller, err := a.projectCaller(ctx)
		if err != nil {
			return err
		}
		current, err := a.projectAccess.Get(ctx, caller, p.Name)
		if err != nil || current.Project.ID != p.ID || current.Project.Deleting || !current.Role.CanExecute() {
			return errInsufficientPermissions
		}
	}
	return nil
}

// checkReview runs against the status locked for writing. Client expectations
// narrow the decision, but omitting them never skips access or file checks.
func (a *API) checkReview(ctx context.Context, attempt dagrun.Attempt, status *ir.DAGRunStatus, params reviewParams, reject bool) error {
	if err := a.requireReviewAccess(ctx, status); err != nil {
		return err
	}
	scope, scoped := projectScopeFrom(ctx)
	if id := params.ExpectedProjectId; id != nil && (!scoped || *id != scope.Project.ID) {
		return reviewConflict("The reviewed project has changed. Refresh and review the run again.")
	}
	if id := params.ExpectedAttemptId; id != nil && (*id == "" || *id != status.AttemptID) {
		return reviewConflict("The reviewed attempt has changed. Refresh and review the run again.")
	}
	if expected := params.ExpectedBundleDigest; expected != nil {
		digest := workspacebundle.ReviewDigest(status)
		if digest == "" {
			digest = workspacebundle.ReviewNone
		}
		if *expected != digest {
			return reviewConflict("The reviewed files have changed. Refresh and review the run again.")
		}
	}
	// Rejection does not execute any files. The reviewer can still stop
	// the run even when the retained archive is no longer readable.
	if !reject {
		switch workspacebundle.ReviewState(ctx, attempt, status) {
		case workspacebundle.ReviewNone, workspacebundle.ReviewVerified:
		case workspacebundle.ReviewMissing:
			return reviewConflict(dispatch.ErrMissingWaitingBundle.Error())
		default:
			return reviewConflict("The reviewed files could not be verified. Retry when storage is available.")
		}
	}
	return nil
}

// A child decision can resume the waiting parent. Check that checkpoint
// independently, as the child's expected digest belongs only to the child.
func (a *API) checkParentReview(ctx context.Context, status *ir.DAGRunStatus, reject bool) error {
	var attempt dagrun.Attempt
	if !reject && (status.WaitingBundle != nil || dispatch.IsRemoteWorkerID(status.WorkerID)) {
		attempt, _ = a.dagRunRepository.FindAttempt(ctx, status.DAGRun())
	}
	return a.checkReview(ctx, attempt, status, reviewParams{}, reject)
}

func (a *API) humanReviewGuard(ctx context.Context, seen *ir.DAGRunStatus, params reviewParams) func(dagrun.Attempt, *ir.DAGRunStatus) error {
	return func(attempt dagrun.Attempt, status *ir.DAGRunStatus) error {
		if !sameReview(seen, status) {
			return errReviewChanged
		}
		return a.checkReview(ctx, attempt, status, params, false)
	}
}

// setApprovalDetails adds only the immutable project ID and review metadata
// to an already authorized response. History lists use the saved attempt,
// never today's DAG definition or a similarly named run in another project.
func (a *API) setApprovalDetails(ctx context.Context, attempt dagrun.Attempt, status *ir.DAGRunStatus, details *api.DAGRunDetails) {
	if scope, ok := projectScopeFrom(ctx); ok && scope.Project.ID != "" {
		details.ApprovalProjectId = ptrOf(scope.Project.ID)
	}
	if !workspacebundle.ContinuesAfterWait(status) {
		return
	}
	if attempt == nil && a.dagRunRepository != nil && (status.WaitingBundle != nil || dispatch.IsRemoteWorkerID(status.WorkerID)) {
		if !status.Root.Zero() && status.Root != status.DAGRun() {
			attempt, _ = a.getReferencedAttempt(ctx, status.Root, status.DAGRunID, status.Name)
		} else {
			attempt, _ = a.dagRunRepository.FindAttempt(ctx, status.DAGRun())
		}
	}
	state := workspacebundle.ReviewState(ctx, attempt, status)
	details.WaitingBundleState = ptrOf(api.DAGRunDetailsWaitingBundleState(state))
	if digest := workspacebundle.ReviewDigest(status); digest != "" {
		details.WaitingBundleDigest = ptrOf(digest)
	}
}
