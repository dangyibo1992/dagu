// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package feishu

import (
	"context"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestFileStoreClaimsAtomically(t *testing.T) {
	store, err := NewFileStore(filepath.Join(t.TempDir(), "cards.json"))
	require.NoError(t, err)

	const claimers = 64
	claimed := make([]bool, claimers)
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i := range claimers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			_, won, err := store.Claim(context.Background(), Decision{
				Reference: "ref-1",
				Action:    ActionApprove,
				State:     DecisionClaimed,
				Outcome:   OutcomeUnknown,
				Phase:     PhaseUnknown,
			})
			assert.NoError(t, err)
			claimed[i] = won
		}()
	}
	close(start)
	wg.Wait()

	wins := 0
	for _, won := range claimed {
		if won {
			wins++
		}
	}
	assert.Equal(t, 1, wins)

	rec, err := store.Decision(context.Background(), "ref-1")
	require.NoError(t, err)
	assert.Equal(t, DecisionClaimed, rec.State)
}

func TestFileStoreSurvivesRestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "cards.json")
	at := testStart
	ctx := context.Background()

	store, err := NewFileStore(path)
	require.NoError(t, err)
	b := Binding{
		Reference: "ref-1",
		Scope:     Scope{TenantKey: "t", AppID: "a", ChatID: "c"},
		MessageID: "om-1",
		Waiting: WaitingInstance{
			Target: Target{DAGName: "d", RunID: "r", AttemptID: "at", StepName: "s"},
			ID:     "w",
		},
		CreatedAt: at,
		ExpiresAt: at.Add(time.Hour),
	}
	require.NoError(t, store.SaveBinding(ctx, b))
	_, claimed, err := store.Claim(ctx, Decision{
		Reference: "ref-1",
		Action:    ActionApprove,
		By:        Actor{UserID: "u"},
		State:     DecisionClaimed,
		Outcome:   OutcomeUnknown,
		Phase:     PhaseUnknown,
		ClaimedAt: at,
	})
	require.NoError(t, err)
	require.True(t, claimed)
	require.NoError(t, store.Resolve(ctx, "ref-1", OutcomeApproved, PhaseResuming, at))

	// A restarted process reads the same file and finds everything.
	reopened, err := NewFileStore(path)
	require.NoError(t, err)
	got, err := reopened.Binding(ctx, "ref-1")
	require.NoError(t, err)
	assert.Equal(t, b, got)
	rec, err := reopened.Decision(ctx, "ref-1")
	require.NoError(t, err)
	assert.Equal(t, DecisionDecided, rec.State)
	assert.Equal(t, OutcomeApproved, rec.Outcome)
	assert.Equal(t, PhaseResuming, rec.Phase)

	// The survived record still wins a claim, whatever the new attempt says.
	stored, claimed, err := reopened.Claim(ctx, Decision{
		Reference: "ref-1",
		Action:    ActionReject,
		State:     DecisionClaimed,
		Outcome:   OutcomeUnknown,
		Phase:     PhaseUnknown,
		ClaimedAt: at,
	})
	require.NoError(t, err)
	assert.False(t, claimed)
	assert.Equal(t, ActionApprove, stored.Action)
}

func TestFileStoreRefusesADamagedFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "cards.json")
	require.NoError(t, os.WriteFile(path, []byte("{not json"), 0o600))
	_, err := NewFileStore(path)
	require.Error(t, err)
}

func TestFileStorePurgesExpiredCardsAndOrphans(t *testing.T) {
	store, err := NewFileStore(filepath.Join(t.TempDir(), "cards.json"))
	require.NoError(t, err)
	ctx := context.Background()
	at := testStart

	binding := func(reference string, expires time.Time) Binding {
		return Binding{
			Reference: reference,
			Scope:     Scope{TenantKey: "t", AppID: "a", ChatID: "c"},
			Waiting: WaitingInstance{
				Target: Target{DAGName: "d", RunID: "r", AttemptID: "at", StepName: "s"},
				ID:     reference,
			},
			CreatedAt: at,
			ExpiresAt: expires,
		}
	}
	require.NoError(t, store.SaveBinding(ctx, binding("expired", at.Add(time.Hour))))
	require.NoError(t, store.SaveBinding(ctx, binding("live", at.Add(48*time.Hour))))
	for _, reference := range []string{"expired", "live", "ghost"} {
		_, _, err := store.Claim(ctx, Decision{
			Reference: reference,
			Action:    ActionApprove,
			State:     DecisionClaimed,
			Outcome:   OutcomeUnknown,
			Phase:     PhaseUnknown,
			ClaimedAt: at,
		})
		require.NoError(t, err)
	}

	removed, err := store.PurgeExpired(ctx, at.Add(24*time.Hour))
	require.NoError(t, err)
	assert.Equal(t, 1, removed)

	_, err = store.Binding(ctx, "expired")
	assert.ErrorIs(t, err, ErrNotFound)
	_, err = store.Decision(ctx, "expired")
	assert.ErrorIs(t, err, ErrNotFound)
	_, err = store.Decision(ctx, "ghost")
	assert.ErrorIs(t, err, ErrNotFound)

	_, err = store.Binding(ctx, "live")
	require.NoError(t, err)
	_, err = store.Decision(ctx, "live")
	require.NoError(t, err)
}

func TestFileStoreBindingGuards(t *testing.T) {
	store, err := NewFileStore(filepath.Join(t.TempDir(), "cards.json"))
	require.NoError(t, err)
	ctx := context.Background()
	at := testStart

	b := Binding{
		Reference: "ref-1",
		Scope:     Scope{TenantKey: "t", AppID: "a", ChatID: "c"},
		Waiting:   WaitingInstance{ID: "w"},
		CreatedAt: at,
		ExpiresAt: at.Add(time.Hour),
	}
	require.NoError(t, store.SaveBinding(ctx, b))
	assert.ErrorIs(t, store.SaveBinding(ctx, b), ErrConflict)
	_, err = store.Binding(ctx, "nope")
	assert.ErrorIs(t, err, ErrNotFound)

	// A card activates once, and only for the message it was sent in.
	require.NoError(t, store.MarkSent(ctx, "ref-1", "om-1"))
	require.NoError(t, store.MarkSent(ctx, "ref-1", "om-1"))
	assert.ErrorIs(t, store.MarkSent(ctx, "ref-1", "om-2"), ErrConflict)
	assert.ErrorIs(t, store.MarkSent(ctx, "nope", "om-1"), ErrNotFound)
	assert.Error(t, store.MarkSent(ctx, "ref-1", ""))
	got, err := store.Binding(ctx, "ref-1")
	require.NoError(t, err)
	assert.Equal(t, "om-1", got.MessageID)

	// The newest card for a wait is the one a restart reuses.
	older := Binding{
		Reference: "ref-0",
		Scope:     b.Scope,
		Waiting:   WaitingInstance{ID: "w"},
		CreatedAt: at.Add(-time.Hour),
		ExpiresAt: at.Add(time.Hour),
	}
	require.NoError(t, store.SaveBinding(ctx, older))
	latest, err := store.LatestBinding(ctx, "w")
	require.NoError(t, err)
	assert.Equal(t, "ref-1", latest.Reference)
	_, err = store.LatestBinding(ctx, "nowait")
	assert.ErrorIs(t, err, ErrNotFound)
}

func TestDecisionRecordsMoveForwardOnly(t *testing.T) {
	store, err := NewFileStore(filepath.Join(t.TempDir(), "cards.json"))
	require.NoError(t, err)
	ctx := context.Background()
	at := testStart

	_, claimed, err := store.Claim(ctx, Decision{
		Reference: "ref-1",
		Action:    ActionApprove,
		State:     DecisionClaimed,
		Outcome:   OutcomeUnknown,
		Phase:     PhaseUnknown,
		ClaimedAt: at,
	})
	require.NoError(t, err)
	require.True(t, claimed)

	// A claimed record cannot be advanced and cannot be resolved to
	// nonsense.
	assert.ErrorIs(t, store.Advance(ctx, "ref-1", PhaseResuming), ErrConflict)
	assert.Error(t, store.Resolve(ctx, "ref-1", OutcomeApproved, PhaseFailed, at))
	assert.Error(t, store.Resolve(ctx, "ref-1", OutcomeUnknown, PhaseUnknown, at))

	require.NoError(t, store.Resolve(ctx, "ref-1", OutcomeApproved, PhaseDecided, at))

	// A decided record is never rewritten: the same result resolves
	// idempotently, a different one conflicts.
	assert.ErrorIs(t, store.Resolve(ctx, "ref-1", OutcomeRejected, PhaseDecided, at), ErrConflict)
	assert.NoError(t, store.Resolve(ctx, "ref-1", OutcomeApproved, PhaseDecided, at))

	// Phases only move forward: decided -> resuming -> failed.
	require.NoError(t, store.Advance(ctx, "ref-1", PhaseResuming))
	require.NoError(t, store.Advance(ctx, "ref-1", PhaseFailed))
	require.NoError(t, store.Advance(ctx, "ref-1", PhaseDecided))
	rec, err := store.Decision(ctx, "ref-1")
	require.NoError(t, err)
	assert.Equal(t, PhaseFailed, rec.Phase)
	assert.ErrorIs(t, store.Advance(ctx, "nope", PhaseFailed), ErrNotFound)

	// A rejection never resumes; it can only fail.
	_, _, err = store.Claim(ctx, Decision{
		Reference: "ref-2",
		Action:    ActionReject,
		State:     DecisionClaimed,
		Outcome:   OutcomeUnknown,
		Phase:     PhaseUnknown,
		ClaimedAt: at,
	})
	require.NoError(t, err)
	require.NoError(t, store.Resolve(ctx, "ref-2", OutcomeRejected, PhaseDecided, at))
	require.NoError(t, store.Advance(ctx, "ref-2", PhaseResuming))
	rec, err = store.Decision(ctx, "ref-2")
	require.NoError(t, err)
	assert.Equal(t, PhaseDecided, rec.Phase)
	require.NoError(t, store.Advance(ctx, "ref-2", PhaseFailed))
	rec, err = store.Decision(ctx, "ref-2")
	require.NoError(t, err)
	assert.Equal(t, PhaseFailed, rec.Phase)

	// A superseded card had no effect on the run, so it never resumes; it
	// only follows its run to the run's end.
	_, _, err = store.Claim(ctx, Decision{
		Reference: "ref-3",
		Action:    ActionApprove,
		State:     DecisionClaimed,
		Outcome:   OutcomeUnknown,
		Phase:     PhaseUnknown,
		ClaimedAt: at,
	})
	require.NoError(t, err)
	require.NoError(t, store.Resolve(ctx, "ref-3", OutcomeSuperseded, PhaseUnknown, at))
	require.NoError(t, store.Advance(ctx, "ref-3", PhaseResuming))
	rec, err = store.Decision(ctx, "ref-3")
	require.NoError(t, err)
	assert.Equal(t, PhaseUnknown, rec.Phase)
	require.NoError(t, store.Advance(ctx, "ref-3", PhaseSucceeded))
	rec, err = store.Decision(ctx, "ref-3")
	require.NoError(t, err)
	assert.Equal(t, PhaseSucceeded, rec.Phase)
}

// A card no click claimed is settled when its wait ends elsewhere: the
// record closes the card for good, follows the run to its end, and answers
// a late click as having had no effect. The store keeps the owner's event
// position with the cards.
func TestFileStoreSettlesUnclickedCards(t *testing.T) {
	path := filepath.Join(t.TempDir(), "cards.json")
	store, err := NewFileStore(path)
	require.NoError(t, err)
	ctx := context.Background()
	at := testStart
	b := Binding{
		Reference: "ref-1",
		Scope:     Scope{TenantKey: "t", AppID: "a", ChatID: "c"},
		MessageID: "om-1",
		Waiting:   WaitingInstance{ID: "w"},
		CreatedAt: at,
		ExpiresAt: at.Add(time.Hour),
	}
	require.NoError(t, store.SaveBinding(ctx, b))

	assert.ErrorIs(t, store.Settle(ctx, "nope", at), ErrNotFound)
	require.NoError(t, store.Settle(ctx, "ref-1", at))
	// A settled card is owned by its record: it settles once, and a click
	// on it claims nothing.
	assert.ErrorIs(t, store.Settle(ctx, "ref-1", at), ErrConflict)
	stored, claimed, err := store.Claim(ctx, Decision{Reference: "ref-1", Action: ActionApprove, State: DecisionClaimed})
	require.NoError(t, err)
	assert.False(t, claimed)
	assert.Equal(t, OutcomeSuperseded, stored.Outcome)
	assert.Equal(t, DecisionDecided, stored.State)
	require.NoError(t, store.Advance(ctx, "ref-1", PhaseFailed))

	// A clicked card is owned by its record: settling it conflicts, since
	// its outcome may still become known.
	claimedBinding := b
	claimedBinding.Reference, claimedBinding.MessageID = "ref-2", "om-2"
	require.NoError(t, store.SaveBinding(ctx, claimedBinding))
	_, claimed, err = store.Claim(ctx, Decision{Reference: "ref-2", Action: ActionApprove, State: DecisionClaimed})
	require.NoError(t, err)
	require.True(t, claimed)
	assert.ErrorIs(t, store.Settle(ctx, "ref-2", at), ErrConflict)

	listed, err := store.ListBindings(ctx)
	require.NoError(t, err)
	assert.ElementsMatch(t, []Binding{b, claimedBinding}, listed)

	cursor, err := store.Cursor(ctx)
	require.NoError(t, err)
	assert.Empty(t, cursor)
	require.NoError(t, store.SaveCursor(ctx, []byte("position-1")))
	require.NoError(t, store.SaveCursor(ctx, []byte("position-1")))

	reopened, err := NewFileStore(path)
	require.NoError(t, err)
	cursor, err = reopened.Cursor(ctx)
	require.NoError(t, err)
	assert.Equal(t, []byte("position-1"), cursor)
	rec, err := reopened.Decision(ctx, "ref-1")
	require.NoError(t, err)
	assert.Equal(t, PhaseFailed, rec.Phase)
	assert.Equal(t, OutcomeSuperseded, rec.Outcome)
}
