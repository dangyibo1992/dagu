// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package coordinator

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/dagrun"
	"github.com/dagucloud/dagu/v2/internal/dispatch"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/persis"
	filedagrun "github.com/dagucloud/dagu/v2/internal/persis/file/dagrun"
	"github.com/dagucloud/dagu/v2/internal/proto/convert"
	"github.com/dagucloud/dagu/v2/internal/runtime/workspacebundle"
	coordinatorv1 "github.com/dagucloud/dagu/v2/proto/coordinator/v1"
	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

const waitingDefinition = "steps:\n  - name: report\n    run: cat report.txt\n    dependencies: report.txt\n"

func newWaitingRepository(t *testing.T) *persis.DAGRunRepository {
	t.Helper()
	dir := t.TempDir()
	return persis.NewDAGRunRepository(filedagrun.NewStore(dir), nil, persis.DAGRunRepositoryOptions{})
}

func waitingAttempt(t *testing.T, repo *persis.DAGRunRepository, root, run ir.DAGRunRef) (dagrun.Attempt, ir.DAGRunStatus) {
	t.Helper()
	ctx := t.Context()
	dag := &ir.DAG{Name: run.Name, YamlData: []byte(waitingDefinition)}
	opts := persis.DAGRunCreateAttemptOptions{}
	if root != run {
		opts.RootDAGRun = root
	}
	attempt, err := repo.CreateAttempt(ctx, dag, time.Now(), run.ID, opts)
	require.NoError(t, err)
	require.NoError(t, attempt.Open(ctx))
	running := ir.DAGRunStatus{
		Name: run.Name, DAGRunID: run.ID, Root: root, AttemptID: attempt.ID(), Status: ir.Running,
		AttemptKey: ir.GenerateAttemptKey(root.Name, root.ID, run.Name, run.ID, attempt.ID()), WorkerID: "worker-1",
	}
	require.NoError(t, attempt.Write(ctx, running))
	require.NoError(t, attempt.Close(ctx))
	return attempt, running
}

func waitingTask(t *testing.T, previous ir.DAGRunStatus) *coordinatorv1.Task {
	t.Helper()
	encoded, err := convert.DAGRunStatusToProto(&previous)
	require.NoError(t, err)
	return &coordinatorv1.Task{
		Operation: coordinatorv1.Operation_OPERATION_RETRY, PreviousStatus: encoded,
		Target: previous.Name, DagRunId: previous.DAGRunID, Definition: waitingDefinition,
		RootDagRunName: previous.Root.Name, RootDagRunId: previous.Root.ID,
		WorkspaceBundleDigest: workspaceBundleDigest([]byte("current")), WorkspaceBundleDagPath: "changed.yaml",
	}
}

func TestWaitingBundleReportAndRestore(t *testing.T) {
	ctx := t.Context()
	defaults, project := newWaitingRepository(t), newWaitingRepository(t)
	scope := dispatch.ProjectScope{ID: "project"}
	config := HandlerConfig{
		DAGRunRepository: defaults, DAGRunLeaseStore: newTestDAGRunLeaseStore(t.TempDir()), WorkspaceBundleDir: t.TempDir(),
		Projects: stubProjects{scope: scope, stores: &ProjectStores{DAGRunRepository: project}},
	}
	h := NewHandler(config)
	t.Cleanup(func() { h.Close(context.Background()) })
	root := ir.NewDAGRunRef("review", "run-1")
	child := ir.NewDAGRunRef("child", "run-2")
	for _, tc := range []struct {
		run     ir.DAGRunRef
		scope   dispatch.ProjectScope
		repo    *persis.DAGRunRepository
		content string
	}{
		{root, dispatch.ProjectScope{}, defaults, "default"},
		{root, scope, project, "project"},
		{child, scope, project, "child"},
	} {
		t.Run(tc.content, func(t *testing.T) {
			attempt, running := waitingAttempt(t, tc.repo, root, tc.run)
			src := t.TempDir()
			reportFile := filepath.Join(src, "report.txt")
			require.NoError(t, os.WriteFile(reportFile, []byte(tc.content), 0o600))
			desc, archive, err := workspacebundle.PackDirectory(src, workspacebundle.PackOptions{
				DAGPath: "folder/dag.yaml", DAGData: []byte(waitingDefinition), Includes: []string{"report.txt"},
			})
			require.NoError(t, err)
			digest := desc.Digest
			lease := h.attemptOwnership().leaseFromTask(&coordinatorv1.Task{
				Target: tc.run.Name, DagRunId: tc.run.ID, AttemptId: running.AttemptID, AttemptKey: running.AttemptKey,
				RootDagRunId: root.ID, RootDagRunName: root.Name, Project: convert.ProjectScopeToProto(tc.scope),
				WorkspaceBundleDigest: digest, WorkspaceBundleDagPath: "folder/dag.yaml", WorkspaceBundleResolvedRef: "rev",
			}, running.WorkerID, time.Now())
			require.NoError(t, config.DAGRunLeaseStore.Upsert(ctx, lease))

			report := running
			report.Status = ir.Waiting
			report.WaitingBundle = &ir.WaitingBundle{Digest: "worker-supplied"}
			encoded, err := convert.DAGRunStatusToProto(&report)
			require.NoError(t, err)
			request := &coordinatorv1.ReportStatusRequest{WorkerId: running.WorkerID, Status: encoded, Project: convert.ProjectScopeToProto(tc.scope)}

			// A missing source bundle must fail the write before Waiting is published.
			_, err = h.ReportStatus(ctx, request)
			require.Equal(t, codes.Internal, status.Code(err))
			before, err := attempt.ReadStatus(ctx)
			require.NoError(t, err)
			require.Equal(t, ir.Running, before.Status)

			require.NoError(t, h.workspaceBundleStore.Put(ctx, *desc, archive))
			reply, err := h.ReportStatus(ctx, request)
			require.NoError(t, err)
			require.True(t, reply.Accepted, reply.Error)
			waiting, err := attempt.ReadStatus(ctx)
			require.NoError(t, err)
			require.NotNil(t, waiting.WaitingBundle)
			require.Equal(t, digest, waiting.WaitingBundle.Digest)

			// A fresh cache and handler must recover the stored bytes and path.
			require.NoError(t, os.WriteFile(reportFile, []byte("edited after review"), 0o600))
			fresh := config
			fresh.WorkspaceBundleDir = t.TempDir()
			restarted := NewHandler(fresh)
			defer restarted.Close(context.Background())
			scoped, err := restarted.inProject(ctx, tc.scope)
			require.NoError(t, err)
			task := waitingTask(t, *waiting)
			require.NoError(t, restarted.restoreWaitingBundle(scoped, task))
			require.Equal(t, digest, task.WorkspaceBundleDigest)
			require.Equal(t, "folder/dag.yaml", task.WorkspaceBundleDagPath)
			require.Empty(t, task.WorkspaceBundleResolvedRef)
			require.Equal(t, desc.Size, task.WorkspaceBundleSize)
			restored, err := restarted.workspaceBundleStore.Get(ctx, digest)
			require.NoError(t, err)
			dest := filepath.Join(t.TempDir(), "workspace")
			require.NoError(t, workspacebundle.Extract(restored, dest, workspacebundle.Descriptor{
				Digest: task.WorkspaceBundleDigest, DAGPath: task.WorkspaceBundleDagPath, Size: task.WorkspaceBundleSize,
			}, workspacebundle.DefaultLimits()))
			reviewed, err := os.ReadFile(filepath.Join(dest, "report.txt"))
			require.NoError(t, err)
			require.Equal(t, tc.content, string(reviewed))

			if tc.scope == scope {
				require.Error(t, restarted.restoreWaitingBundle(ctx, waitingTask(t, *waiting)))
			}
			previous := *waiting
			previous.Status, previous.Resume = ir.Queued, true
			require.NoError(t, restarted.restoreWaitingBundle(scoped, waitingTask(t, previous)))
			previous.Resume = false
			previous.Status = ir.Failed
			ordinary := waitingTask(t, previous)
			require.NoError(t, restarted.restoreWaitingBundle(scoped, ordinary))
			require.NotEqual(t, digest, ordinary.WorkspaceBundleDigest)
			previous.PendingStepRetries = []ir.PendingStepRetry{{StepName: "report"}}
			step := waitingTask(t, previous)
			require.NoError(t, restarted.restoreWaitingBundle(scoped, step))
			require.Equal(t, digest, step.WorkspaceBundleDigest)
			require.True(t, restarted.attemptOwnership().leaseFromTask(step, running.WorkerID, time.Now()).WorkspaceBundleReviewed)
			previous.AttemptID = "obsolete"
			require.Error(t, restarted.restoreWaitingBundle(scoped, waitingTask(t, previous)))
			changed := waitingTask(t, *waiting)
			changed.Definition += "# edited"
			require.Error(t, restarted.restoreWaitingBundle(scoped, changed))

			// Even a good hot cache must never mask a lost or tampered snapshot.
			retained, err := waitingBundleStore(attempt)
			require.NoError(t, err)
			file, _, err := retained.Open(ctx, digest)
			require.NoError(t, err)
			path := file.Name()
			require.NoError(t, file.Close())
			require.NoError(t, os.WriteFile(path, []byte("replacement"), 0o600))
			require.Error(t, restarted.restoreWaitingBundle(scoped, waitingTask(t, *waiting)))
			require.NoError(t, os.Remove(path))
			require.Error(t, restarted.restoreWaitingBundle(scoped, waitingTask(t, *waiting)))
		})
	}
}

func TestWaitingBundleLegacyResume(t *testing.T) {
	registerCommandExecutorCapsForCoordinatorTest()
	ctx := t.Context()
	h := NewHandler(HandlerConfig{DAGRunRepository: newWaitingRepository(t)})
	defer h.Close(context.Background())
	previous := ir.DAGRunStatus{Name: "review", DAGRunID: "legacy", Status: ir.Queued, Resume: true}
	task := waitingTask(t, previous)
	task.WorkspaceBundleDigest = ""
	require.Equal(t, codes.FailedPrecondition, status.Code(h.restoreWaitingBundle(ctx, task)))
	task.Definition = "steps:\n  - run: echo hello\n"
	require.NoError(t, h.restoreWaitingBundle(ctx, task))
	previous.Resume = false
	previous.PendingStepRetries = []ir.PendingStepRetry{{StepName: "report"}}
	require.NoError(t, h.restoreWaitingBundle(ctx, waitingTask(t, previous)))
	previous.Nodes = []*ir.Node{{Status: ir.NodeWaiting}}
	require.True(t, resumesWaitingBundle(&previous))
}

func TestWaitingBundleRejectsFailedReplacement(t *testing.T) {
	ctx := t.Context()
	repo := newWaitingRepository(t)
	h := NewHandler(HandlerConfig{DAGRunRepository: repo, WorkspaceBundleDir: t.TempDir()})
	defer h.Close(context.Background())
	run := ir.NewDAGRunRef("report", "run")
	attempt, report := waitingAttempt(t, repo, run, run)
	report.Status = ir.Waiting
	digest := workspaceBundleDigest([]byte("original"))
	require.NoError(t, h.workspaceBundleStore.Put(ctx, workspacebundle.Descriptor{Digest: digest}, []byte("original")))
	lease := &dispatch.DAGRunLease{DAGRun: run, AttemptID: attempt.ID(), WorkspaceBundleDigest: digest,
		WorkspaceBundleDAGPath: "dag.yaml"}
	child := report
	child.Name, child.DAGRunID = "child", "other"
	require.NoError(t, h.keepWaitingBundle(ctx, attempt, &child, lease))
	require.Nil(t, child.WaitingBundle)
	require.NoError(t, h.keepWaitingBundle(ctx, attempt, &report, lease))
	lease.WorkspaceBundleDigest = workspaceBundleDigest([]byte("second"))
	require.NoError(t, h.workspaceBundleStore.Put(ctx, workspacebundle.Descriptor{Digest: lease.WorkspaceBundleDigest}, []byte("second")))
	dir := attempt.(interface{ Dir() string }).Dir()
	// A regular file blocks creation of the new snapshot's directory.
	require.NoError(t, os.WriteFile(filepath.Join(dir, ".waiting-files", lease.WorkspaceBundleDigest[:2]), []byte("blocked"), 0o600))
	require.Error(t, h.keepWaitingBundle(ctx, attempt, &report, lease))
	require.Equal(t, digest, report.WaitingBundle.Digest)
	store, err := waitingBundleStore(attempt)
	require.NoError(t, err)
	data, err := store.Get(ctx, digest)
	require.NoError(t, err)
	require.Equal(t, "original", string(data))
}

func TestWaitingBundleRejectsStrippedResume(t *testing.T) {
	registerCommandExecutorCapsForCoordinatorTest()
	ctx := t.Context()
	runs := newMockDAGRunStore()
	h := NewHandler(HandlerConfig{DAGRunRepository: runs.repository})
	defer h.Close(context.Background())
	queued := &ir.DAGRunStatus{
		Name: "report", DAGRunID: "run", AttemptID: "queued01", Status: ir.Queued, Resume: true,
		WaitingBundle: &ir.WaitingBundle{Digest: workspaceBundleDigest([]byte("reviewed"))},
	}
	runs.addAttempt(queued.DAGRun(), queued)
	stripped := *queued
	stripped.Resume, stripped.WaitingBundle = false, nil
	_, err := h.prepareAttemptForDispatch(ctx, waitingTask(t, stripped))
	require.ErrorContains(t, err, "reviewed workspace changed")
}

func TestWaitingBundleSurvivesRepeatedStepRetryReport(t *testing.T) {
	ctx := t.Context()
	repo := newWaitingRepository(t)
	leases := newTestDAGRunLeaseStore(t.TempDir())
	h := NewHandler(HandlerConfig{DAGRunRepository: repo, DAGRunLeaseStore: leases, WorkspaceBundleDir: t.TempDir()})
	defer h.Close(context.Background())
	run := ir.NewDAGRunRef("report", "run")
	attempt, report := waitingAttempt(t, repo, run, run)
	digest := workspaceBundleDigest([]byte("reviewed"))
	require.NoError(t, h.workspaceBundleStore.Put(ctx, workspacebundle.Descriptor{Digest: digest}, []byte("reviewed")))
	require.NoError(t, leases.Upsert(ctx, dispatch.DAGRunLease{
		DAGRun: run, Root: run, AttemptID: report.AttemptID, AttemptKey: report.AttemptKey,
		WorkerID: report.WorkerID, ClaimedAt: time.Now().UnixMilli(), LastHeartbeatAt: time.Now().UnixMilli(),
		WorkspaceBundleDigest: digest, WorkspaceBundleReviewed: true,
		WorkspaceBundleDAGPath: "dag.yaml",
	}))
	report.Status = ir.Failed
	report.PendingStepRetries = []ir.PendingStepRetry{{StepName: "report"}}
	encoded, err := convert.DAGRunStatusToProto(&report)
	require.NoError(t, err)
	for range 2 {
		reply, err := h.ReportStatus(ctx, &coordinatorv1.ReportStatusRequest{WorkerId: report.WorkerID, Status: encoded})
		require.NoError(t, err)
		require.True(t, reply.Accepted, reply.Error)
		_, err = leases.Get(ctx, report.AttemptKey)
		require.ErrorIs(t, err, dispatch.ErrDAGRunLeaseNotFound)
		stored, err := attempt.ReadStatus(ctx)
		require.NoError(t, err)
		require.NotNil(t, stored.WaitingBundle)
		require.Equal(t, digest, stored.WaitingBundle.Digest)
	}
}
