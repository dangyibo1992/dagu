// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package feishu

import (
	"errors"
	"time"
)

// DecisionState is where a card's decision record stands.
type DecisionState string

const (
	// DecisionClaimed means an action was taken on the card but its result
	// never became known. Such a card is only ever re-verified; its
	// decision is never sent again.
	DecisionClaimed DecisionState = "claimed"
	// DecisionDecided means the outcome is known.
	DecisionDecided DecisionState = "decided"
)

// Outcome is what a decision record settled on.
type Outcome string

const (
	// OutcomeUnknown is the outcome of a claimed record whose result is
	// not known yet.
	OutcomeUnknown Outcome = "unknown"
	// OutcomeApproved means the approval reached Dagu.
	OutcomeApproved Outcome = "approved"
	// OutcomeRejected means the rejection reached Dagu.
	OutcomeRejected Outcome = "rejected"
	// OutcomeSuperseded means the card had no effect: Dagu had already
	// recorded a decision for the step elsewhere, or the waiting instance
	// the card stands for is gone.
	OutcomeSuperseded Outcome = "superseded"
)

// Phase says how far the run got after a decision. Reporting distinguishes
// the decision being recorded, the run waiting to resume, and the run
// finishing.
type Phase string

const (
	// PhaseUnknown is the phase of a decision whose result is not known.
	PhaseUnknown Phase = "unknown"
	// PhaseDecided means Dagu recorded the decision; resuming the run has
	// not been queued yet.
	PhaseDecided Phase = "decided"
	// PhaseResuming means the run is queued to resume.
	PhaseResuming Phase = "resuming"
	// PhaseBlocked means approval was saved but resuming failed.
	PhaseBlocked Phase = "blocked"
	// PhaseRunning means a runner accepted the continuation.
	PhaseRunning Phase = "running"
	// PhaseSucceeded means the run finished successfully after the
	// decision.
	PhaseSucceeded Phase = "succeeded"
	// PhaseFailed means the run failed after the decision.
	PhaseFailed Phase = "failed"
)

// Decision is one card's decision record. A card decides once: the first
// action claims the record, and the record is filled in only when the
// outcome becomes known.
type Decision struct {
	// Reference is the card the record belongs to.
	Reference string `json:"reference"`
	// Action is what the first action on the card asked for.
	Action Action `json:"action"`
	// By attributes the decision to the mapped Dagu user.
	By Actor `json:"by"`
	// State is claimed until the outcome becomes known.
	State DecisionState `json:"state"`
	// Outcome and Phase are the recorded result; unknown while claimed.
	Outcome Outcome `json:"outcome"`
	Phase   Phase   `json:"phase"`
	// ClaimedAt is when the first action on the card was taken.
	ClaimedAt time.Time `json:"claimedAt"`
	// ResolvedAt is when the outcome became known.
	ResolvedAt time.Time `json:"resolvedAt,omitempty"`
}

// Status is what became of one card interaction.
type Status string

const (
	// StatusDecided means the action reached Dagu and was applied.
	StatusDecided Status = "decided"
	// StatusDuplicate means the card was already decided; the recorded
	// result is in Result.Outcome and Result.Phase.
	StatusDuplicate Status = "duplicate"
	// StatusUnknown means an earlier action on the card has no recorded
	// result. The service verified what Dagu waits on now and sent
	// nothing again.
	StatusUnknown Status = "unknown"
	// StatusSuperseded means the card had no effect: Dagu waits no longer,
	// or had already decided the step elsewhere.
	StatusSuperseded Status = "superseded"
	// StatusExpired means the card is past its validity.
	StatusExpired Status = "expired"
	// StatusDenied means the interaction was refused before anything was
	// claimed: the identity is unmapped, lacks permission, or does not
	// match the card's tenant, app, chat, or message.
	StatusDenied Status = "denied"
	// StatusInvalid means the interaction is malformed or names no card.
	StatusInvalid Status = "invalid"
)

// Result reports what became of one card interaction. Reason is safe to
// show the person who clicked: it names no secret, command, log, or step
// output.
type Result struct {
	// Status is what became of the interaction.
	Status Status `json:"status"`
	// Reference is the card that was pressed.
	Reference string `json:"reference"`
	// Action is what the interaction asked for.
	Action Action `json:"action"`
	// Outcome and Phase repeat the recorded result when a decision record
	// exists, so a repeated click is answered with what already happened.
	Outcome Outcome `json:"outcome"`
	Phase   Phase   `json:"phase"`
	// Reason explains the result in words a person can read.
	Reason string `json:"reason,omitempty"`
}

// errInvalidResolution reports an outcome and phase that cannot be recorded
// together.
var errInvalidResolution = errors.New("outcome and phase do not go together")

// validResolution reports whether an outcome and phase may be recorded when
// a claimed decision becomes decided. A superseded card had no effect; an
// approval lands recorded, possibly with the run already queued to resume;
// a rejection only records the decision.
func validResolution(outcome Outcome, phase Phase) bool {
	switch outcome {
	case OutcomeSuperseded:
		return phase == PhaseUnknown
	case OutcomeApproved:
		return phase == PhaseDecided || phase == PhaseResuming || phase == PhaseBlocked
	case OutcomeRejected:
		return phase == PhaseDecided
	case OutcomeUnknown:
		return false
	}
	return false
}

// phaseAhead reports whether a decided record may move from its recorded
// phase to phase. An approval moves decided -> resuming -> succeeded or
// failed, in that order and never back; a rejection can only fail; a card
// that had no effect follows its run to succeeded or failed. A phase that
// is not ahead is left alone, so a slow reconciliation cannot pull a
// finished run back.
func phaseAhead(outcome Outcome, from, to Phase) bool {
	if phaseRank(to) <= phaseRank(from) {
		return false
	}
	switch outcome {
	case OutcomeApproved:
		return to == PhaseResuming || to == PhaseRunning || to == PhaseBlocked || to == PhaseSucceeded || to == PhaseFailed
	case OutcomeRejected:
		return to == PhaseFailed
	case OutcomeSuperseded:
		return to == PhaseSucceeded || to == PhaseFailed
	case OutcomeUnknown:
		return false
	}
	return false
}

// phaseRank orders the phases a run moves along after a decision. Succeeded
// and failed are both final.
func phaseRank(p Phase) int {
	switch p {
	case PhaseUnknown:
		return 0
	case PhaseDecided:
		return 1
	case PhaseBlocked:
		return 2
	case PhaseResuming:
		return 3
	case PhaseRunning:
		return 4
	case PhaseSucceeded, PhaseFailed:
		return 5
	}
	return 0
}
