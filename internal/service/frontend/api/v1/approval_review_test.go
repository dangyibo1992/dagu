// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"context"
	"encoding/json"
	"net/http"
	"path/filepath"
	"testing"

	api "github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/audit"
	"github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/humantask"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/persis"
	"github.com/dagucloud/dagu/v2/internal/project"
	runtimepkg "github.com/dagucloud/dagu/v2/internal/runtime"
	"github.com/dagucloud/dagu/v2/internal/runtime/workspacebundle"
	"github.com/dagucloud/dagu/v2/internal/service/projectaccess"
	"github.com/stretchr/testify/require"
)

type reviewAttempt struct {
	*manualStepAttempt
	dir string
}

func (a *reviewAttempt) Dir() string { return a.dir }
func (a *reviewAttempt) ID() string  { return "attempt" }

func newReviewAPI(t *testing.T) (*API, *manualCASStore, *reviewAttempt) {
	t.Helper()
	status := &ir.DAGRunStatus{
		Name: "release", DAGRunID: "run", AttemptID: "attempt", Status: ir.Waiting,
		FinishedAt: "2026-07-21T00:00:00Z", WorkerID: "worker",
		Nodes: []*ir.Node{
			{Step: ir.Step{Name: "gate", Approval: &ir.ApprovalConfig{}}, Status: ir.NodeWaiting},
			{Step: ir.Step{Name: "other", Approval: &ir.ApprovalConfig{}}, Status: ir.NodeWaiting},
		},
	}
	attempt := &reviewAttempt{dir: t.TempDir(), manualStepAttempt: &manualStepAttempt{
		dag:      &ir.DAG{Name: status.Name, Steps: []ir.Step{status.Nodes[0].Step}},
		statuses: []*ir.DAGRunStatus{status},
	}}
	backend := &manualCASStore{status: status, attempt: attempt}
	repo := persis.NewDAGRunRepository(backend, nil, persis.DAGRunRepositoryOptions{})
	cfg := &config.Config{Server: config.Server{Permissions: map[config.Permission]bool{config.PermissionRunDAGs: true}}}
	return &API{config: cfg, dagRunRepository: repo, dagRunMgr: runtimepkg.NewManager(repo, nil, cfg),
		procRepository: &manualStepProcRepository{}}, backend, attempt
}

func (a *reviewAttempt) saveReview(t *testing.T, content string) *ir.WaitingBundle {
	t.Helper()
	data := []byte(content)
	digest := workspacebundle.Digest(data)
	store := workspacebundle.NewStore(filepath.Join(a.dir, ".waiting-files"), workspacebundle.DefaultLimits())
	require.NoError(t, store.Put(t.Context(), workspacebundle.Descriptor{Digest: digest, Size: int64(len(data))}, data))
	return &ir.WaitingBundle{Digest: digest, DAGPath: "private/release.yaml"}
}

func TestReviewDetailsAndScopedDecision(t *testing.T) {
	t.Parallel()
	a, backend, attempt := newReviewAPI(t)
	a.config.ProjectsEnabled = true
	access := projectaccess.Access{Project: project.Project{Name: "alpha", ID: "project-a"}, Role: auth.RoleOperator}
	ctx := withProjectScope(t.Context(), access)
	status := backend.status
	status.WaitingBundle = attempt.saveReview(t, "private-workflow-contents")
	details := a.toDAGRunDetailsWithSpecSource(ctx, attempt, *status)
	require.Equal(t, access.Project.ID, *details.ApprovalProjectId)
	require.Equal(t, api.DAGRunDetailsWaitingBundleStateVerified, *details.WaitingBundleState)
	require.Equal(t, status.WaitingBundle.Digest, *details.WaitingBundleDigest)
	data, err := json.Marshal(details)
	require.NoError(t, err)
	require.NotContains(t, string(data), "private")
	require.NotContains(t, string(data), ".waiting-files")

	request := api.ApproveDAGRunStepRequestObject{
		Name: status.Name, DagRunId: status.DAGRunID, StepName: "gate",
		Params: api.ApproveDAGRunStepParams{
			ExpectedIteration: new(0), ExpectedProjectId: details.ApprovalProjectId,
			ExpectedAttemptId: details.AttemptId, ExpectedBundleDigest: details.WaitingBundleDigest,
		},
	}
	other := projectaccess.Access{Project: project.Project{Name: "beta", ID: "project-b"}, Role: auth.RoleOperator}
	viewer := access
	viewer.Role = auth.RoleViewer
	for _, tc := range []struct {
		name   string
		ctx    context.Context
		change func(*api.ApproveDAGRunStepParams)
		code   int
	}{
		{"other project", withProjectScope(t.Context(), other), nil, http.StatusConflict},
		{"other attempt", ctx, func(p *api.ApproveDAGRunStepParams) { p.ExpectedAttemptId = new("old") }, http.StatusConflict},
		{"other digest", ctx, func(p *api.ApproveDAGRunStepParams) { p.ExpectedBundleDigest = new("none") }, http.StatusConflict},
		{"no project scope", t.Context(), nil, http.StatusForbidden},
		{"viewer with legacy request", withProjectScope(t.Context(), viewer), func(p *api.ApproveDAGRunStepParams) { *p = api.ApproveDAGRunStepParams{} }, http.StatusForbidden},
	} {
		t.Run(tc.name, func(t *testing.T) {
			req := request
			if tc.change != nil {
				tc.change(&req.Params)
			}
			_, err := a.ApproveDAGRunStep(tc.ctx, req)
			require.Error(t, err)
			_, _, code := a.resolveError(err)
			require.Equal(t, tc.code, code)
			require.False(t, IsStaleManualResume(err))
			require.Equal(t, ir.NodeWaiting, status.Nodes[0].Status)
		})
	}
	records := &restAuditStore{}
	a.auditService = audit.New(records)
	resp, err := a.ApproveDAGRunStep(ctx, request)
	require.NoError(t, err)
	require.IsType(t, &api.ApproveDAGRunStep200JSONResponse{}, resp)
	require.Equal(t, ir.NodeSucceeded, status.Nodes[0].Status)
	require.True(t, IsStaleManualResume(staleManualResumeError()))
	// The second step is still waiting, so no resume was attempted.
	require.Len(t, records.entries, 1)
	require.Equal(t, "dag_step_approve", records.entries[0].Action)
	require.Equal(t, "succeeded", records.entries[0].Result)
	require.Equal(t, access.Project.ID, records.entries[0].ProjectID)
	require.NotContains(t, records.entries[0].Details, "private")
}

func TestReviewMissingSnapshotAllowsOnlyRejection(t *testing.T) {
	t.Parallel()
	a, backend, attempt := newReviewAPI(t)
	status := backend.status
	status.WaitingBundle = &ir.WaitingBundle{Digest: workspacebundle.Digest([]byte("gone")), DAGPath: "private/release.yaml"}
	details := a.toDAGRunDetailsWithSpecSource(t.Context(), attempt, *status)
	require.Nil(t, details.ApprovalProjectId)
	require.Equal(t, api.DAGRunDetailsWaitingBundleStateMissing, *details.WaitingBundleState)
	require.Equal(t, status.WaitingBundle.Digest, *details.WaitingBundleDigest)
	_, err := a.ApproveDAGRunStep(t.Context(), api.ApproveDAGRunStepRequestObject{
		Name: status.Name, DagRunId: status.DAGRunID, StepName: "gate",
	})
	require.ErrorContains(t, err, "reviewed files")
	require.NotContains(t, err.Error(), attempt.dir)
	_, err = a.PushBackDAGRunStep(t.Context(), api.PushBackDAGRunStepRequestObject{
		Name: status.Name, DagRunId: status.DAGRunID, StepName: "gate",
	})
	require.ErrorContains(t, err, "reviewed files")
	require.Equal(t, ir.NodeWaiting, status.Nodes[0].Status)
	records := &restAuditStore{}
	a.auditService = audit.New(records)
	reject := api.RejectDAGRunStepRequestObject{
		Name: status.Name, DagRunId: status.DAGRunID, StepName: "gate",
		Params: api.RejectDAGRunStepParams{ExpectedBundleDigest: new("none")},
		Body:   &api.RejectStepRequest{Reason: new("private feedback")},
	}
	_, err = a.RejectDAGRunStep(t.Context(), reject)
	require.ErrorContains(t, err, "changed")
	require.Equal(t, ir.NodeWaiting, status.Nodes[0].Status)
	reject.Params.ExpectedBundleDigest = details.WaitingBundleDigest
	resp, err := a.RejectDAGRunStep(t.Context(), reject)
	require.NoError(t, err)
	require.IsType(t, &api.RejectDAGRunStep200JSONResponse{}, resp)
	require.Equal(t, ir.NodeRejected, status.Nodes[0].Status)
	require.Len(t, records.entries, 2)
	require.Equal(t, "failed", records.entries[0].Result)
	require.Equal(t, "succeeded", records.entries[1].Result)
	require.NotEqual(t, records.entries[0].CorrelationID, records.entries[1].CorrelationID)
	for _, entry := range records.entries {
		require.Equal(t, "dag_step_reject", entry.Action)
		require.NotContains(t, entry.Details, "private feedback")
	}
}

func TestReviewSnapshotChangedAtWrite(t *testing.T) {
	t.Parallel()
	a, backend, attempt := newReviewAPI(t)
	seen := backend.status
	seen.WaitingBundle = attempt.saveReview(t, "reviewed")
	latest, err := cloneManualStatus(seen)
	require.NoError(t, err)
	latest.WaitingBundle = attempt.saveReview(t, "different")
	backend.status = latest
	_, err = a.ApproveDAGRunStep(t.Context(), api.ApproveDAGRunStepRequestObject{
		Name: seen.Name, DagRunId: seen.DAGRunID, StepName: "gate",
	})
	require.Error(t, err)
	_, _, code := a.resolveError(err)
	require.Equal(t, http.StatusConflict, code)
	require.Equal(t, ir.NodeWaiting, latest.Nodes[0].Status)
}

func TestReviewHistoryMetadata(t *testing.T) {
	t.Parallel()
	a, backend, attempt := newReviewAPI(t)
	status := backend.status
	ctx := withProjectScope(t.Context(), projectaccess.Access{
		Project: project.Project{Name: "alpha", ID: "project-a"}, Role: auth.RoleViewer,
	})
	for _, tc := range []struct {
		name      string
		bundle    *ir.WaitingBundle
		attemptID string
		want      api.DAGRunDetailsWaitingBundleState
	}{
		{"no dependency", nil, attempt.ID(), api.DAGRunDetailsWaitingBundleStateNone},
		{"superseded", nil, "older", api.DAGRunDetailsWaitingBundleStateUnavailable},
		{"malformed", &ir.WaitingBundle{Digest: "token:private", DAGPath: "private/alpha"}, attempt.ID(), api.DAGRunDetailsWaitingBundleStateMissing},
	} {
		t.Run(tc.name, func(t *testing.T) {
			status.WaitingBundle, status.AttemptID = tc.bundle, tc.attemptID
			details := toDAGRunDetails(*status, toNode)
			a.resolveHumanTaskResumePending(ctx, nil, nil, status, &details)
			require.Equal(t, tc.want, *details.WaitingBundleState)
			require.Equal(t, "project-a", *details.ApprovalProjectId)
			require.Nil(t, details.WaitingBundleDigest)
			data, err := json.Marshal(details)
			require.NoError(t, err)
			require.NotContains(t, string(data), "private")
		})
	}
}

func TestReviewHumanTaskAttemptAndFiles(t *testing.T) {
	t.Parallel()
	a, backend, attempt := newReviewAPI(t)
	status := backend.status
	status.Nodes[0].Step = ir.Step{ID: "review", Name: "Review", HumanTask: &ir.HumanTaskConfig{Prompt: "Review"}}
	attempt.dag.Steps[0] = status.Nodes[0].Step
	ctx := WithHumanTaskInput(t.Context(), humantask.Input{Values: map[string]any{}})
	req := api.CompleteHumanTaskRequestObject{
		Name: status.Name, DagRunId: status.DAGRunID, StepId: "review", Body: &api.HumanTaskInput{},
		Params: api.CompleteHumanTaskParams{ExpectedAttemptId: new("older"), ExpectedBundleDigest: new("none")},
	}
	resp, err := a.CompleteHumanTask(ctx, req)
	require.NoError(t, err)
	require.IsType(t, &api.CompleteHumanTask409JSONResponse{}, resp)
	require.Nil(t, status.Nodes[0].HumanTaskInput)
	req.Params.ExpectedAttemptId = new(status.AttemptID)
	attempt.dag.Steps[0].Dependencies = []string{"data.csv"}
	resp, err = a.CompleteHumanTask(ctx, req)
	require.NoError(t, err)
	require.IsType(t, &api.CompleteHumanTask409JSONResponse{}, resp)
	require.Nil(t, status.Nodes[0].HumanTaskInput)
	attempt.dag.Steps[0].Dependencies = nil
	resp, err = a.CompleteHumanTask(ctx, req)
	require.NoError(t, err)
	require.IsType(t, &api.CompleteHumanTask200JSONResponse{}, resp)
	require.Equal(t, ir.NodeSucceeded, status.Nodes[0].Status)
}
