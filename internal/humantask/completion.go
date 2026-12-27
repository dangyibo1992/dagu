// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package humantask

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/persis"
)

// Complete validates and durably completes one human task, then queues the run when possible.
func (s *Service) Complete(ctx context.Context, request CompleteRequest) (Result, error) {
	s.defaults()
	if s.DAGRunRepository == nil {
		return Result{}, errorf(ErrorInternal, "DAG-run repository is not configured")
	}
	request.StepID = strings.TrimSpace(request.StepID)
	if request.StepID == "" {
		return Result{}, errorf(ErrorInvalid, "human task step ID must not be empty")
	}
	if request.ExpectedIteration != nil && *request.ExpectedIteration < 0 {
		return Result{}, errorf(ErrorInvalid, "expected push-back iteration must not be negative")
	}

	target, err := s.loadTarget(ctx, request.DAGName, request.DAGRunID, request.StepID)
	if err != nil {
		return Result{}, err
	}
	node, err := findNodeByID(target.status.Nodes, request.StepID)
	if err != nil {
		return Result{}, err
	}
	// Callers without an iteration can decide the current review. Even for
	// them a concurrent push-back must not move the decision to another one.
	iteration := node.ApprovalIteration
	if err := checkExpectedIteration(request.StepID, request.ExpectedIteration, iteration); err != nil {
		return Result{}, err
	}
	completion, outputsValue, err := prepareCompletion(target.dag, node, request.Input)
	if err != nil {
		return Result{}, err
	}

	if nodeCompleted(node) {
		if !bytes.Equal(node.HumanTaskInput, completion.Canonical) {
			return Result{}, errorf(ErrorConflict, "human task step %q was already completed with different input", request.StepID)
		}
		return s.queueCompletedTaskResume(ctx, target)
	}

	if target.status.Status != ir.Waiting {
		return Result{}, errorf(
			ErrorConflict,
			"DAG-run %s is not waiting (status: %s)",
			target.ref,
			target.status.Status,
		)
	}

	completedAt := s.Now().UTC().Format(time.RFC3339)
	var concurrentlyCompleted *ir.DAGRunStatus
	updated, swapped, err := s.DAGRunRepository.CompareAndSwapLatestAttemptStatus(
		ctx,
		target.ref,
		target.status.AttemptID,
		ir.Waiting,
		func(latest *ir.DAGRunStatus) error {
			if err := s.checkReview(target, latest); err != nil {
				return err
			}
			latestNode, err := findNodeByID(latest.Nodes, request.StepID)
			if err != nil {
				return err
			}
			if err := checkExpectedIteration(request.StepID, &iteration, latestNode.ApprovalIteration); err != nil {
				return err
			}
			if nodeCompleted(latestNode) {
				if !bytes.Equal(latestNode.HumanTaskInput, completion.Canonical) {
					return errorf(ErrorConflict, "human task step %q was already completed with different input", request.StepID)
				}
				concurrentlyCompleted = latest
				return errCompletionAlreadyApplied
			}
			if latestNode.Status != ir.NodeWaiting {
				return errorf(
					ErrorConflict,
					"human task step %q is not waiting (status: %s)",
					request.StepID,
					latestNode.Status,
				)
			}

			latestNode.HumanTaskInput = append(json.RawMessage(nil), completion.Canonical...)
			latestNode.HumanTaskCompletedBy = request.CompletedBy
			latestNode.HumanTaskCompletedByID = request.CompletedByID
			if outputsValue == "" {
				latestNode.StepOutputsValue = nil
			} else {
				latestNode.StepOutputsValue = &outputsValue
			}
			latestNode.FinishedAt = completedAt
			latestNode.Status = ir.NodeSucceeded
			return nil
		}, persis.DAGRunCompareAndSwapOptions{},
	)
	if errors.Is(err, errCompletionAlreadyApplied) {
		return s.queueCompletedTaskResume(ctx, target.withStatus(concurrentlyCompleted))
	}
	if err != nil {
		return Result{}, classifyMutationError("failed to complete human task", err)
	}
	if !swapped {
		return s.resolveCompletionConflict(ctx, target, updated, completion.Canonical, iteration)
	}

	result := resultFor(updated, request.StepID, false)
	return s.enqueueResume(ctx, target.withStatus(updated), result)
}

func (s *Service) queueCompletedTaskResume(ctx context.Context, target *target) (Result, error) {
	if err := s.checkReview(target, target.status); err != nil {
		return Result{}, err
	}
	result := resultFor(target.status, target.stepID, true)
	return s.enqueueResume(ctx, target, result)
}

func (s *Service) resolveCompletionConflict(
	ctx context.Context,
	target *target,
	updated *ir.DAGRunStatus,
	canonical json.RawMessage,
	iteration int,
) (Result, error) {
	if updated != nil && updated.AttemptID == target.status.AttemptID {
		latestNode, err := findNodeByID(updated.Nodes, target.stepID)
		if err == nil && latestNode.ApprovalIteration == iteration && nodeCompleted(latestNode) {
			if !bytes.Equal(latestNode.HumanTaskInput, canonical) {
				return Result{}, errorf(ErrorConflict, "human task step %q was already completed with different input", target.stepID)
			}
			return s.queueCompletedTaskResume(ctx, target.withStatus(updated))
		}
	}
	return Result{}, errorf(
		ErrorConflict,
		"DAG-run changed while completing human task %q; inspect its current status and retry",
		target.stepID,
	)
}
