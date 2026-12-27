// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package coordinator

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io/fs"
	"path/filepath"
	"slices"

	"github.com/dagucloud/dagu/v2/internal/cmn/logger"
	"github.com/dagucloud/dagu/v2/internal/cmn/logger/tag"
	"github.com/dagucloud/dagu/v2/internal/dagrun"
	"github.com/dagucloud/dagu/v2/internal/dispatch"
	"github.com/dagucloud/dagu/v2/internal/ir"
	runtimeexec "github.com/dagucloud/dagu/v2/internal/runtime/executor"
	"github.com/dagucloud/dagu/v2/internal/runtime/workspacebundle"
	coordinatorv1 "github.com/dagucloud/dagu/v2/proto/coordinator/v1"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

// The attempt directory is private to the project's run repository. A DAG's
// working directory can be edited by steps and must never hold its approval.
func waitingBundleStore(attempt dagrun.Attempt) (*workspacebundle.Store, error) {
	located, ok := attempt.(interface{ Dir() string })
	if !ok || located.Dir() == "" {
		return nil, errors.New("attempt storage cannot retain workspace bundles")
	}
	return workspacebundle.NewStore(filepath.Join(located.Dir(), ".waiting-files"), workspacebundle.DefaultLimits()), nil
}

// Both stores verify the lease's digest. Copy into an independent file so
// cache cleanup or corruption cannot affect the retained approval. A failed
// write or status CAS leaves the previous digest and its bytes intact.
func copyWaitingBundle(ctx context.Context, dst, src *workspacebundle.Store, digest string) (int64, error) {
	if src == nil || dst == nil {
		return 0, errors.New("workspace bundle storage is not configured")
	}
	file, size, err := src.Open(ctx, digest)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) || errors.Is(err, workspacebundle.ErrInvalidBundle) {
			return 0, fmt.Errorf("%w: %w", dispatch.ErrMissingWaitingBundle, err)
		}
		return 0, err
	}
	defer func() { _ = file.Close() }()
	return size, dst.PutReader(ctx, workspacebundle.Descriptor{Digest: digest, Size: size}, file)
}

func (h *Handler) keepWaitingBundle(ctx context.Context, attempt dagrun.Attempt, report *ir.DAGRunStatus, lease *dispatch.DAGRunLease) error {
	// In-process children share their caller's claim, not its workspace.
	if lease == nil || lease.WorkspaceBundleDigest == "" || lease.DAGRun != report.DAGRun() {
		return nil
	}
	// A caller can schedule a step retry after a sub-run resumes. Carry the
	// reviewed files into that attempt, but let ordinary retries start fresh.
	if report.Status != ir.Waiting && !report.Status.IsTerminal() {
		return nil
	}
	if !goesOnAfterWait(report) && !(lease.WorkspaceBundleReviewed && len(ir.PendingStepRetriesFromStatus(report)) > 0) {
		return nil
	}
	if lease.Project != scopeOf(ctx) || lease.AttemptID != attempt.ID() || lease.AttemptID != report.AttemptID {
		return errors.New("workspace bundle belongs to a different attempt")
	}
	if _, err := workspacebundle.NormalizeRelativePath(lease.WorkspaceBundleDAGPath); err != nil {
		return fmt.Errorf("invalid workspace bundle DAG path: %w", err)
	}
	store, err := waitingBundleStore(attempt)
	if err != nil {
		return err
	}
	if _, err := copyWaitingBundle(ctx, store, h.workspaceBundleStore, lease.WorkspaceBundleDigest); err != nil {
		return err
	}
	report.WaitingBundle = &ir.WaitingBundle{
		Digest: lease.WorkspaceBundleDigest, DAGPath: lease.WorkspaceBundleDAGPath,
	}
	return nil
}

func goesOnAfterWait(previous *ir.DAGRunStatus) bool {
	return previous.Status == ir.Waiting || (previous.Status == ir.Queued && previous.Resume) ||
		slices.ContainsFunc(previous.Nodes, func(node *ir.Node) bool { return node != nil && node.Status == ir.NodeWaiting })
}

func resumesWaitingBundle(previous *ir.DAGRunStatus) bool {
	return goesOnAfterWait(previous) || (previous.WaitingBundle != nil && len(ir.PendingStepRetriesFromStatus(previous)) > 0)
}

// restoreWaitingBundle runs before consulting the live source or the cache.
// Only the coordinator's persisted status chooses a digest. PreviousStatus
// and any already-uploaded bundle are supplied by the caller.
func (h *Handler) restoreWaitingBundle(ctx context.Context, task *coordinatorv1.Task) error {
	if task.Operation != coordinatorv1.Operation_OPERATION_RETRY || task.PreviousStatus == nil {
		return nil
	}
	previous, err := retriedStatus(task)
	if err != nil {
		return status.Error(codes.InvalidArgument, err.Error())
	}
	if !goesOnAfterWait(previous) && len(ir.PendingStepRetriesFromStatus(previous)) == 0 {
		return nil
	}
	root := ir.DAGRunRef{Name: task.RootDagRunName, ID: task.RootDagRunId}
	attempt, latest, err := h.resolveLatestAttempt(ctx, task.Target, task.DagRunId, root)
	if err != nil && !errors.Is(err, dagrun.ErrDAGRunIDNotFound) {
		return status.Error(codes.Internal, "failed to read the waiting attempt")
	}
	if latest == nil || latest.WaitingBundle == nil {
		// Pre-upgrade waits have no verified snapshot. Never replace a
		// reviewed dependency with the current file, even if it still exists.
		if previous.WaitingBundle != nil {
			return missingWaitingBundle()
		}
		if !goesOnAfterWait(previous) {
			return nil
		}
		candidate, err := loadDispatchWorkspaceDAG(ctx, task, []byte(task.Definition), "")
		if err != nil {
			return status.Error(codes.InvalidArgument, "invalid dispatch DAG definition: "+err.Error())
		}
		if task.WorkspaceBundleDigest != "" || runtimeexec.HasDAGFileDependencies(candidate) {
			return missingWaitingBundle()
		}
		return nil
	}
	if latest.Name != task.Target || latest.DAGRunID != task.DagRunId || previous.DAGRun() != latest.DAGRun() ||
		(!previous.Root.Zero() && previous.Root != latest.Root) ||
		previous.AttemptID != attempt.ID() || latest.AttemptID != attempt.ID() ||
		(previous.WaitingBundle != nil && *previous.WaitingBundle != *latest.WaitingBundle) {
		return status.Error(codes.FailedPrecondition, "waiting attempt changed; reload it before resuming")
	}
	dag, err := attempt.ReadDAG(ctx)
	if err != nil || dag == nil || !bytes.Equal(dag.YamlData, []byte(task.Definition)) {
		return status.Error(codes.FailedPrecondition, "DAG definition differs from the waiting attempt")
	}
	saved := latest.WaitingBundle
	store, err := waitingBundleStore(attempt)
	if err != nil {
		return missingWaitingBundle()
	}
	size, err := copyWaitingBundle(ctx, h.workspaceBundleStore, store, saved.Digest)
	if err != nil {
		logger.Error(ctx, "Failed to restore the files of a waiting run", tag.RunID(task.DagRunId), tag.Error(err))
		if errors.Is(err, dispatch.ErrMissingWaitingBundle) {
			return missingWaitingBundle()
		}
		return status.Error(codes.Unavailable, "could not access the reviewed files")
	}
	task.WorkspaceBundleDigest, task.WorkspaceBundleSize = saved.Digest, size
	task.WorkspaceBundleDagPath = saved.DAGPath
	// Source references may contain credentials. The verified archive is
	// self-contained, so neither its history nor a resume needs those URLs.
	task.WorkspaceBundleOriginalRef, task.WorkspaceBundleResolvedRef = "", ""
	logger.Info(ctx, "Resuming with the files retained for review", tag.RunID(task.DagRunId))
	return nil
}

func missingWaitingBundle() error {
	return reasonedRefusal(codes.FailedPrecondition, reasonMissingWaitingBundle, dispatch.ErrMissingWaitingBundle.Error())
}
