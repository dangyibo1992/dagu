// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package coordinator

import (
	"context"

	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/stepprogress"
	coordinatorv1 "github.com/dagucloud/dagu/v2/proto/coordinator/v1"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/proto"
)

// reportStepProgress is a data-only update. It has no authority to change
// a run status, renew a lease, or bootstrap an attempt.
func (h *Handler) reportStepProgress(ctx context.Context, req *coordinatorv1.ReportStatusRequest) (*coordinatorv1.ReportStatusResponse, error) {
	frames := req.StepProgressSnapshots
	if len(frames) != 1 || frames[0] == nil || proto.Size(frames[0]) > stepprogress.MaxBatchBytes {
		return nil, status.Error(codes.InvalidArgument, "one progress snapshot is required")
	}
	f := frames[0]
	id, err := progressIdentity(req.WorkerId, f)
	if err != nil {
		return nil, status.Error(codes.InvalidArgument, "invalid progress identity")
	}
	key := h.runKey(ctx, id.dagRun.ID)
	held := h.runLocks.lock(key)
	defer h.runLocks.unlock(key, held)
	// Check the claim before even consulting the project's log paths.
	if !h.progressLeaseActive(ctx, id) {
		return nil, status.Error(codes.FailedPrecondition, remoteAttemptRejectedLeaseInactive)
	}
	_, current, err := h.resolveLatestAttempt(ctx, id.dagRun.Name, id.dagRun.ID, id.root)
	if err != nil || current == nil || current.Status != ir.Running {
		return &coordinatorv1.ReportStatusResponse{}, nil
	}
	saved := h.saveProgressFrame(ctx, f, id, current)
	return &coordinatorv1.ReportStatusResponse{Accepted: saved, StepProgressAccepted: saved}, nil
}

func progressIdentity(workerID string, f *coordinatorv1.StepProgressSnapshot) (attemptIdentity, error) {
	return newAttemptIdentity(f.ClaimKey, workerID, ir.NewDAGRunRef(f.DagName, f.DagRunId),
		ir.NewDAGRunRef(f.RootDagRunName, f.RootDagRunId), f.AttemptId)
}

func (h *Handler) progressLeaseActive(ctx context.Context, id attemptIdentity) bool {
	lease, err := h.attemptLease(ctx, id)
	return err == nil && lease != nil && lease.IsFresh(h.clock().UTC(), h.staleLeaseThreshold)
}

// saveAttachedProgress runs under the normal status writer's lock, after
// ownership checks but before publishing the terminal status. A refusal or
// storage error can never change the worker's execution result.
func (h *Handler) saveAttachedProgress(ctx context.Context, req *coordinatorv1.ReportStatusRequest, current *ir.DAGRunStatus) bool {
	if len(req.StepProgressSnapshots) == 0 || len(req.StepProgressSnapshots) > stepprogress.MaxBatchSnapshots {
		return false
	}
	remaining := stepprogress.MaxBatchBytes
	for _, f := range req.StepProgressSnapshots {
		remaining -= proto.Size(f)
		if f == nil || remaining < 0 {
			return false
		}
	}
	id, err := statusIdentity(req.WorkerId, current)
	if err != nil || !h.progressLeaseActive(ctx, id) {
		return false
	}
	saved := true
	for _, f := range req.StepProgressSnapshots {
		frameID, err := progressIdentity(req.WorkerId, f)
		if err != nil || id != frameID || !h.saveProgressFrame(ctx, f, id, current) {
			saved = false
		}
	}
	return saved
}

func (h *Handler) saveProgressFrame(ctx context.Context, frame *coordinatorv1.StepProgressSnapshot, id attemptIdentity, current *ir.DAGRunStatus) bool {
	actual, err := statusIdentity(current.WorkerID, current)
	if err != nil || actual != id || !current.StepProgressSupported || frame.StepName == "" {
		return false
	}
	logDir := h.stores(ctx).LogDir
	if logDir == "" {
		return false
	}
	var step *ir.Node
	logNodes(current, func(node *ir.Node, name string) {
		if name == frame.StepName {
			step = node
		}
	})
	if step == nil || !step.Step.Progress || step.Stdout == "" {
		return false
	}
	// A retry advances RetryCount. A completed repeat advances DoneCount.
	// The current execution is not counted yet when it runs or is aborted.
	maxAttempt := step.RetryCount + step.DoneCount
	switch step.Status {
	case ir.NodeRunning, ir.NodeAborted, ir.NodeRetrying:
		maxAttempt++
	case ir.NodeFailed, ir.NodeSucceeded, ir.NodePartiallySucceeded:
	default:
		return false
	}
	// Re-derive the path, including legacy ownership, from the accepted
	// identity. Never write to an arbitrary path supplied by a worker.
	dag, run, attempt := logAttempt(current)
	path := stepLogPath(logDir, dag, run, attempt, frame.StepName,
		StreamTypeToExtension(coordinatorv1.LogStreamType_LOG_STREAM_TYPE_STDOUT), func() []string { return logStepNames(current) })
	if step.Stdout != path {
		return false
	}
	repeat := step.Step.RepeatPolicy
	continuous := repeat.RepeatMode != "" && repeat.Limit <= 0
	return stepprogress.SaveRemote(path, frame.HistoryJson, maxAttempt, continuous) == nil
}
