// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package coordinator

import (
	"path/filepath"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/dispatch"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/stepprogress"
	coordinatorv1 "github.com/dagucloud/dagu/v2/proto/coordinator/v1"
	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

func TestStepProgressLeaseAndPathChecks(t *testing.T) {
	ctx := t.Context()
	store := newMockDAGRunStore()
	root := t.TempDir()
	leases := newTestDAGRunLeaseStore(filepath.Join(root, "leases"))
	h := NewHandler(HandlerConfig{
		DAGRunRepository:    store.repository,
		DAGRunLeaseStore:    leases,
		StaleLeaseThreshold: time.Minute,
		LogDir:              filepath.Join(root, "logs"),
	})
	run := ir.NewDAGRunRef("install", "run-1")
	key := ir.GenerateAttemptKey(run.Name, run.ID, run.Name, run.ID, "a")
	lease := dispatch.DAGRunLease{
		AttemptKey: key, DAGRun: run, Root: run, AttemptID: "a", WorkerID: "worker",
		LastHeartbeatAt: time.Now().Add(-time.Hour).UnixMilli(),
	}
	require.NoError(t, leases.Upsert(ctx, lease))
	node := &ir.Node{Step: ir.Step{Name: "patch", Progress: true}, Status: ir.NodeRunning}
	current := &ir.DAGRunStatus{
		Name: run.Name, DAGRunID: run.ID, AttemptID: "a", AttemptKey: key,
		WorkerID: "worker", Nodes: []*ir.Node{node}, Status: ir.Running, StepProgressSupported: true,
	}
	h.transformLogPaths(ctx, current)
	path := node.Stdout
	require.NotEmpty(t, path)
	frame := &coordinatorv1.StepProgressSnapshot{
		DagName: run.Name, DagRunId: run.ID, AttemptId: "a", ClaimKey: key, StepName: "patch",
		HistoryJson: []byte(`{"attempt":1,"revision":1,"phases":[{"sequence":1,"name":"patch","status":"running","startedAt":"2025-01-01T00:00:00Z"}]}`),
	}
	req := &coordinatorv1.ReportStatusRequest{WorkerId: "worker", StepProgressSnapshots: []*coordinatorv1.StepProgressSnapshot{frame}}
	_, err := h.ReportStatus(ctx, req)
	require.Equal(t, codes.FailedPrecondition, status.Code(err))
	require.False(t, h.saveAttachedProgress(ctx, req, current))
	after, err := leases.Get(ctx, key)
	require.NoError(t, err)
	require.Equal(t, lease.LastHeartbeatAt, after.LastHeartbeatAt)

	lease.LastHeartbeatAt = time.Now().UnixMilli()
	require.NoError(t, leases.Upsert(ctx, lease))
	node.Stdout = filepath.Join(root, "other")
	require.False(t, h.saveAttachedProgress(ctx, req, current))
	require.Empty(t, stepprogress.Revision(node.Stdout))
	node.Stdout = path
	current.StepProgressSupported = false
	require.False(t, h.saveAttachedProgress(ctx, req, current))
	current.StepProgressSupported = true
	node.Step.Progress = false
	require.False(t, h.saveAttachedProgress(ctx, req, current))
	node.Step.Progress = true
	req.StepProgressSnapshots = append(req.StepProgressSnapshots, &coordinatorv1.StepProgressSnapshot{
		HistoryJson: make([]byte, stepprogress.MaxBatchBytes),
	})
	require.False(t, h.saveAttachedProgress(ctx, req, current))
	req.StepProgressSnapshots = req.StepProgressSnapshots[:1]
	require.Empty(t, stepprogress.Revision(path))
	require.True(t, h.saveAttachedProgress(ctx, req, current))
	require.NotEmpty(t, stepprogress.Revision(path))
	require.Equal(t, ir.Running, current.Status)
}
