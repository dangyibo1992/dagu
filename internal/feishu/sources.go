// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package feishu

import (
	"context"
	"errors"
)

// Sentinel errors the data sources, the store, and the Dagu adapter return.
var (
	// ErrNotFound reports that the store holds no record for a reference.
	ErrNotFound = errors.New("no such card record")
	// ErrConflict reports that the record changed in a way the caller may
	// not make: a binding exists under the reference, the card was sent in
	// another message, or a decided record may not be rewritten.
	ErrConflict = errors.New("card record changed elsewhere")
	// ErrNotWaiting reports that nothing waits for approval on a target.
	ErrNotWaiting = errors.New("nothing waits for approval on this run")
	// ErrUnbound reports that no explicit binding maps a Feishu identity to
	// a Dagu user. Identity is never inferred from a name or an address.
	ErrUnbound = errors.New("the Feishu identity is not bound to a Dagu user")
	// ErrAlreadyDecided reports that Dagu has already recorded a decision
	// for the waiting instance, so a card decision cannot be applied. The
	// recorded decision always wins.
	ErrAlreadyDecided = errors.New("the step was already decided elsewhere")
	// ErrRefused reports that Dagu refused the decision before recording
	// anything: the mapped user lost the right to decide, or the server
	// forbids it. Nothing reached Dagu, so the card is settled as having
	// had no effect rather than left with an unknown outcome.
	ErrRefused = errors.New("Dagu refused the decision")
)

// Approvals reports what currently waits for approval in Dagu. The Dagu
// adapter provides it.
type Approvals interface {
	// Current returns the waiting instance the target waits on now, or
	// ErrNotWaiting when nothing waits. The instance it returns carries
	// the ID the card was issued for when it is the same wait.
	Current(ctx context.Context, target Target) (WaitingInstance, error)
}

// Directory maps verified Feishu identities to Dagu user IDs through the
// explicit bindings an administrator maintains. It never infers identity
// from a name, an e-mail address, or chat membership, and chat membership is
// never approval rights.
type Directory interface {
	// User returns the Dagu user ID bound to the identity, or ErrUnbound.
	User(ctx context.Context, id Identity) (string, error)
}

// Permissions answers, at decision time, whether a Dagu user may still
// decide an approval. Implementations check the user's live permission and
// the administrator's workflow and step allowlist, so rights or allowlists
// changed after a card was issued apply to its next click.
type Permissions interface {
	// CanDecide reports whether the user may currently decide the target's
	// approval. False denies the click.
	CanDecide(ctx context.Context, userID string, target Target) (bool, error)
}

// Actor attributes a decision to the Dagu user the clicked identity is
// bound to.
type Actor struct {
	// UserID is the immutable Dagu user ID from the explicit binding.
	UserID string `json:"userID"`
	// OpenID is the Feishu open_id the action came from, for audit only.
	OpenID string `json:"openID"`
}

// Decider applies a card decision to Dagu. Implementations must decide
// against Dagu's latest state, so a decision lands only while the step
// still waits, and must never overwrite a decision Dagu already recorded.
type Decider interface {
	// Decide applies action to the waiting instance and returns the phase
	// it reached: PhaseDecided when the decision is recorded, PhaseResuming
	// when the run is also queued to resume. It returns ErrAlreadyDecided
	// or ErrNotWaiting when Dagu's state has moved on, and ErrRefused when
	// Dagu refused it without recording anything. Any other error leaves
	// the outcome unknown, whether or not the decision was applied.
	Decide(ctx context.Context, w WaitingInstance, action Action, by Actor) (Phase, error)
}
