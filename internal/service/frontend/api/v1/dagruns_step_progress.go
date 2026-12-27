// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"errors"
	"io/fs"

	"github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/stepprogress"
)

// readStepPhases uses the same run and node as a log read. Old runs and
// executions without a saved snapshot have no progress to show.
func readStepPhases(node *ir.Node, progress bool, attempt *int) (*api.StepPhaseHistory, error) {
	if !progress || (attempt != nil && *attempt < 1) {
		return nil, badRequest("progressAttempt must be positive and requires progress=true")
	}
	if !node.Step.Progress || node.Stdout == "" {
		return nil, nil
	}
	saved, err := stepprogress.Read(node.Stdout, valueOf(attempt))
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, errors.New("failed to read step progress")
	}
	history := &api.StepPhaseHistory{
		Attempt:       saved.Attempt,
		LatestAttempt: saved.LatestAttempt,
		Truncated:     saved.Truncated,
		ReportedAt:    saved.ReportedAt,
		Gap:           boolOrNil(saved.Gap),
		Phases:        make([]api.StepPhase, len(saved.Phases)),
	}
	if saved.EarliestAttempt > 1 {
		history.EarliestAttempt = &saved.EarliestAttempt
	}
	for i, phase := range saved.Phases {
		p := api.StepPhase{
			Id:         stringOrNil(phase.ID),
			Sequence:   phase.Sequence,
			Name:       phase.Name,
			Status:     api.StepPhaseStatus(phase.Status),
			Message:    stringOrNil(phase.Message),
			Current:    phase.Current,
			Total:      phase.Total,
			StartedAt:  phase.StartedAt,
			FinishedAt: phase.FinishedAt,
		}
		// The runner might have stopped before its final write. A stale
		// previous attempt must not inherit a later execution's end time.
		if p.Status == api.StepPhaseStatusRunning && (saved.Attempt < saved.LatestAttempt || node.Status.IsDone()) {
			p.Status = api.StepPhaseStatusInterrupted
			if saved.Attempt == saved.LatestAttempt {
				p.FinishedAt = parseRunTime(node.FinishedAt)
				if node.Status == ir.NodeAborted {
					p.Status = api.StepPhaseStatusCanceled
				}
			}
		}
		history.Phases[i] = p
	}
	return history, nil
}
