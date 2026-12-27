// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package queue

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/dagucloud/dagu/v2/internal/cmn/logger"
	"github.com/dagucloud/dagu/v2/internal/cmn/logger/tag"
	"github.com/dagucloud/dagu/v2/internal/cmn/stringutil"
	"github.com/dagucloud/dagu/v2/internal/dagrun"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/persis"
)

// DAGRunNotQueuedError reports that the latest visible attempt is no longer queued.
type DAGRunNotQueuedError struct {
	Status    ir.Status
	HasStatus bool
}

func (e *DAGRunNotQueuedError) Error() string {
	if e == nil || !e.HasStatus {
		return "dag-run is not queued"
	}
	return fmt.Sprintf("dag-run is not queued: %s", e.Status)
}

// AbortQueuedDAGRun undoes a retry queued on an existing attempt. The run
// keeps its history. A pending wait or automatic retry ends in the same
// write, so a scheduler cannot start it again between restoration and stop.
//
// For new attempts, the aborted callbacks release any coordinator hold
// before hiding the attempt. A callback error leaves the attempt visible.
// Only runs with no remaining visible attempts are removed. Restart-policy
// runs stay visible with a stop request, and retry-disabled runs stay
// visible without one.
func AbortQueuedDAGRun(ctx context.Context, dagRunRepository *persis.DAGRunRepository, dagRun ir.DAGRunRef, aborted ...func(context.Context) error) error {
	attempt, err := dagRunRepository.FindAttempt(ctx, dagRun)
	if err != nil {
		return err
	}

	status, err := attempt.ReadStatus(ctx)
	if err != nil {
		return err
	}
	if status == nil || status.Status != ir.Queued {
		return newDAGRunNotQueuedError(status)
	}

	retry := queuedOnExistingAttempt(status)
	currentStatus, swapped, err := CancelQueuedAttempt(ctx, dagRunRepository, dagRun, attempt.ID(), status, "")
	if err != nil {
		return err
	}
	if !swapped {
		if currentStatus != nil && currentStatus.Status == ir.Queued {
			return ErrRetryStaleLatest
		}
		return newDAGRunNotQueuedError(currentStatus)
	}
	if retry {
		// The coordinator holds no worker reservation for a queued retry.
		return nil
	}
	for _, fn := range aborted {
		if err := fn(ctx); err != nil {
			return err
		}
	}

	// The scheduler derives the next restart from the latest visible run, so
	// hiding this one would make it queue the same run again.
	if status.TriggerType == ir.TriggerTypeRestart {
		if err := attempt.Abort(ctx); err != nil {
			return fmt.Errorf("record stop request: %w", err)
		}
		return nil
	}

	// A retry-disabled run keeps its only attempt as a readable aborted run,
	// without a stop request.
	if status.RetryDisabled {
		return nil
	}

	if err := attempt.Hide(ctx); err != nil {
		logger.Warn(ctx, "Queued DAG-run was aborted but hiding the attempt failed",
			tag.DAG(dagRun.Name),
			tag.RunID(dagRun.ID),
			tag.AttemptID(attempt.ID()),
			tag.Error(err),
		)
		return fmt.Errorf("hide aborted attempt: %w", err)
	}

	_, err = dagRunRepository.FindAttempt(ctx, dagRun)
	if errors.Is(err, dagrun.ErrNoStatusData) {
		if err := dagRunRepository.RemoveDAGRun(ctx, dagRun, persis.DAGRunRemoveOptions{}); err != nil {
			return fmt.Errorf("remove empty dag-run record: %w", err)
		}
		return nil
	}
	if err != nil {
		return err
	}

	return nil
}

// CancelQueuedAttempt updates only the observed queue admission. The caller
// handles queue removal and visibility. A suspension reason belongs only to
// an unstarted run, since a retry has an execution result of its own.
func CancelQueuedAttempt(
	ctx context.Context, repository *persis.DAGRunRepository, ref ir.DAGRunRef,
	attemptID string, status *ir.DAGRunStatus, reason string,
) (*ir.DAGRunStatus, bool, error) {
	retry := queuedOnExistingAttempt(status)
	finishedAt := stringutil.FormatTime(time.Now().UTC())
	return repository.CompareAndSwapLatestAttemptStatus(
		ctx, ref, attemptID, ir.Queued,
		func(latest *ir.DAGRunStatus) error {
			if !sameRetryAdmission(latest, status) || queuedOnExistingAttempt(latest) != retry {
				return ErrRetryStaleLatest
			}
			latest.PID = 0
			latest.PIDStartedAt = 0
			latest.LeaseAt = 0
			if retry {
				undoQueuedRetry(latest, finishedAt)
				return nil
			}
			latest.Status = ir.Aborted
			latest.FinishedAt = finishedAt
			latest.WorkerID = ""
			if reason != "" {
				latest.Error = reason
			}
			return nil
		}, persis.DAGRunCompareAndSwapOptions{ExpectedAttemptKey: status.AttemptKey, FromRetriedOutcome: retry},
	)
}

func queuedOnExistingAttempt(status *ir.DAGRunStatus) bool {
	return status.Retried != nil || (status.TriggerType == ir.TriggerTypeRetry && status.StartedAt != "")
}

func undoQueuedRetry(latest *ir.DAGRunStatus, finishedAt string) {
	latest.Resume = false
	latest.ResumeAdmission = nil
	outcome := latest.Retried
	if outcome == nil {
		// Older versions queued retries without saving the displaced result.
		// Keep the execution history visible without guessing the outcome.
		if latest.FinishedAt != "" {
			finishedAt = latest.FinishedAt
		}
		dagrun.AbortWaiting(latest, finishedAt)
		return
	}
	latest.Retried = nil
	latest.Status = outcome.Status
	latest.Conditions = outcome.Conditions
	latest.TriggerType = outcome.TriggerType
	latest.TriggerActor = outcome.TriggerActor
	latest.WorkerID = outcome.WorkerID
	latest.QueuedAt = outcome.QueuedAt
	latest.AutoRetryCount = outcome.AutoRetryCount
	switch {
	case latest.Status == ir.Waiting:
		dagrun.AbortWaiting(latest, finishedAt)
	case dagrun.CanCancelFailedAutoRetryPendingRun(latest):
		latest.Status = ir.Aborted
	}
}

func newDAGRunNotQueuedError(status *ir.DAGRunStatus) *DAGRunNotQueuedError {
	if status == nil {
		return &DAGRunNotQueuedError{}
	}
	return &DAGRunNotQueuedError{
		Status:    status.Status,
		HasStatus: true,
	}
}
