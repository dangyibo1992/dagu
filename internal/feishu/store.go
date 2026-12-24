// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package feishu

import (
	"context"
	"time"
)

// Store persists card bindings and their decision records. The contract is
// what keeps a card from deciding twice:
//
//   - Claim is atomic: of any number of actions for one reference, exactly
//     one wins, whichever goroutine or process gets there first.
//   - Records survive a restart, so a callback repeated after a crash is
//     still answered from the record, not by deciding again.
//   - A claimed record is only ever filled in with a known outcome
//     (Resolve) or moved forward through its phases (Advance); a decided
//     record is never rewritten.
//   - PurgeExpired removes cards past their validity, with their records.
type Store interface {
	// SaveBinding stores b. It reports ErrConflict when a binding already
	// exists for the reference.
	SaveBinding(ctx context.Context, b Binding) error
	// Binding returns the binding for a card reference, or ErrNotFound.
	Binding(ctx context.Context, reference string) (Binding, error)
	// LatestBinding returns the newest binding for a waiting instance, or
	// ErrNotFound when none exists.
	LatestBinding(ctx context.Context, waitingID string) (Binding, error)
	// MarkSent records the message a card was sent in, which activates the
	// card. It reports ErrNotFound when the binding is missing, and
	// ErrConflict when the card was already sent in a different message.
	MarkSent(ctx context.Context, reference, messageID string) error
	// SentMessage returns the ID of the message a card was sent in, or
	// ErrNotFound when the card is unknown or was never confirmed sent.
	SentMessage(ctx context.Context, reference string) (string, error)
	// Decision returns the decision record for a card reference, or
	// ErrNotFound.
	Decision(ctx context.Context, reference string) (Decision, error)
	// Claim atomically records the first decision attempt for a card. When
	// none exists it stores d and returns it with claimed true. When one
	// exists it returns the stored record with claimed false; the stored
	// record wins whatever d says.
	Claim(ctx context.Context, d Decision) (Decision, bool, error)
	// Resolve records the first known outcome of a claimed decision. It
	// reports ErrNotFound when no record exists, ErrConflict when a
	// different outcome is already recorded, and an error when outcome and
	// phase do not go together.
	Resolve(ctx context.Context, reference string, outcome Outcome, phase Phase, at time.Time) error
	// Advance moves a decided decision forward along its phases: an
	// approval decided -> resuming -> succeeded or failed, a rejection
	// decided -> failed, and a card that had no effect follows its run to
	// succeeded or failed. A phase that is not ahead of the recorded one
	// is a no-op. It reports ErrNotFound when no record exists, and
	// ErrConflict when the record is still claimed.
	Advance(ctx context.Context, reference string, phase Phase) error
	// PurgeExpired removes bindings whose validity ended before cutoff,
	// together with their decision records, and any decision records left
	// without a binding. It returns how many bindings it removed.
	PurgeExpired(ctx context.Context, cutoff time.Time) (int, error)
	// ListBindings returns every binding the store holds.
	ListBindings(ctx context.Context) ([]Binding, error)
	// Settle records that a card no click claimed had no effect: its wait
	// ended elsewhere, in Dagu or with the run. A later click on the card
	// is answered from the record and decides nothing. It reports
	// ErrNotFound when the card is unknown and ErrConflict when a decision
	// record exists, which Resolve or Advance owns.
	Settle(ctx context.Context, reference string, at time.Time) error
	// Cursor returns the position its owner saved, or nil when it saved
	// none. The store keeps it with the cards so both survive a restart.
	Cursor(ctx context.Context) ([]byte, error)
	// SaveCursor stores the position of the run events its owner read.
	SaveCursor(ctx context.Context, cursor []byte) error
}
