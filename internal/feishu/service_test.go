// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package feishu

import (
	"context"
	"errors"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// testStart is when the fake clock starts.
var testStart = time.Date(2025, time.June, 1, 12, 0, 0, 0, time.UTC)

const (
	testTenant  = "tenant-a"
	testApp     = "cli-a"
	testChat    = "oc-chat-1"
	testMessage = "om-msg-1"
	testOpenID  = "ou-approver"
	testUser    = "user-1"
)

// fakeClock is the clock tests advance by hand.
type fakeClock struct {
	mu  sync.Mutex
	now time.Time
}

func newFakeClock(start time.Time) *fakeClock { return &fakeClock{now: start} }

func (c *fakeClock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.now
}

func (c *fakeClock) Advance(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.now = c.now.Add(d)
}

// fakeDirectory answers through the explicit bindings a test sets up. It
// never invents a user.
type fakeDirectory struct {
	bindings map[string]string
}

func newFakeDirectory() *fakeDirectory {
	return &fakeDirectory{bindings: map[string]string{}}
}

func (d *fakeDirectory) bind(tenant, openID, userID string) {
	d.bindings[tenant+"\x00"+openID] = userID
}

func (d *fakeDirectory) User(_ context.Context, id Identity) (string, error) {
	userID, ok := d.bindings[id.TenantKey+"\x00"+id.OpenID]
	if !ok {
		return "", ErrUnbound
	}
	return userID, nil
}

// fakePermissions denies whoever is not allowed, so a revoked user is
// refused on the next click.
type fakePermissions struct {
	allowed map[string]bool
}

func newFakePermissions() *fakePermissions {
	return &fakePermissions{allowed: map[string]bool{}}
}

func (p *fakePermissions) allow(userID string)  { p.allowed[userID] = true }
func (p *fakePermissions) revoke(userID string) { delete(p.allowed, userID) }

func (p *fakePermissions) CanDecide(_ context.Context, userID string, _ Target) (bool, error) {
	return p.allowed[userID], nil
}

// fakeApprovals reports the waits a test sets up; a target with no wait is
// what a run looks like after the web page decided it.
type fakeApprovals struct {
	waiting map[Target]string
}

func newFakeApprovals() *fakeApprovals {
	return &fakeApprovals{waiting: map[Target]string{}}
}

func (a *fakeApprovals) setWaiting(t Target, id string) { a.waiting[t] = id }
func (a *fakeApprovals) clearWaiting(t Target)          { delete(a.waiting, t) }

func (a *fakeApprovals) Current(_ context.Context, target Target) (WaitingInstance, error) {
	id, ok := a.waiting[target]
	if !ok {
		return WaitingInstance{}, ErrNotWaiting
	}
	return WaitingInstance{Target: target, ID: id}, nil
}

// fakeDecider stands in for the Dagu adapter. It counts the calls so tests
// can prove a decision was sent at most once, and can be set to report that
// Dagu decided elsewhere or to fail with an unknown error.
type fakeDecider struct {
	mu           sync.Mutex
	calls        int
	phase        Phase
	err          error
	lastInstance WaitingInstance
	lastAction   Action
	lastActor    Actor
}

func newFakeDecider() *fakeDecider { return &fakeDecider{phase: PhaseResuming} }

func (d *fakeDecider) setPhase(p Phase)   { d.mu.Lock(); defer d.mu.Unlock(); d.phase = p }
func (d *fakeDecider) setError(err error) { d.mu.Lock(); defer d.mu.Unlock(); d.err = err }

func (d *fakeDecider) Decide(_ context.Context, w WaitingInstance, action Action, by Actor) (Phase, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.calls++
	d.lastInstance, d.lastAction, d.lastActor = w, action, by
	if d.err != nil {
		return PhaseUnknown, d.err
	}
	// A rejection never resumes the run; an approval reaches the phase the
	// test set.
	if action == ActionReject {
		return PhaseDecided, nil
	}
	return d.phase, nil
}

func (d *fakeDecider) Calls() int { d.mu.Lock(); defer d.mu.Unlock(); return d.calls }

func (d *fakeDecider) LastInstance() WaitingInstance {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.lastInstance
}

func (d *fakeDecider) LastAction() Action {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.lastAction
}

func (d *fakeDecider) LastActor() Actor {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.lastActor
}

// fakes holds everything a test wires a service to.
type fakes struct {
	clock     *fakeClock
	approvals *fakeApprovals
	directory *fakeDirectory
	perms     *fakePermissions
	decider   *fakeDecider
}

func newFakes() *fakes {
	return &fakes{
		clock:     newFakeClock(testStart),
		approvals: newFakeApprovals(),
		directory: newFakeDirectory(),
		perms:     newFakePermissions(),
		decider:   newFakeDecider(),
	}
}

// harness wires a decision service over the fakes and a file store.
type harness struct {
	f         *fakes
	store     Store
	storePath string
	service   *DecisionService
}

func newHarness(t *testing.T) *harness {
	t.Helper()
	h := &harness{f: newFakes()}
	h.storePath = filepath.Join(t.TempDir(), "feishu", "cards.json")
	h.store = h.openStore(t)
	h.service = h.newService(t, h.store)
	return h
}

func (h *harness) openStore(t *testing.T) Store {
	t.Helper()
	store, err := NewFileStore(h.storePath)
	require.NoError(t, err)
	return store
}

// newService builds a service over the given store, keeping the same fakes,
// so a test can swap the store to stand in for a restart.
func (h *harness) newService(t *testing.T, store Store) *DecisionService {
	t.Helper()
	svc, err := NewDecisionService(Config{
		Approvals:   h.f.approvals,
		Directory:   h.f.directory,
		Permissions: h.f.perms,
		Decider:     h.f.decider,
		Store:       store,
		Now:         h.f.clock.Now,
	})
	require.NoError(t, err)
	return svc
}

func scopeFor() Scope { return Scope{TenantKey: testTenant, AppID: testApp, ChatID: testChat} }

func targetFor(runID string) Target {
	return Target{DAGName: "payment", RunID: runID, AttemptID: "attempt-1", StepName: "charge"}
}

func identityFor() Identity {
	return Identity{
		TenantKey: testTenant,
		AppID:     testApp,
		OpenID:    testOpenID,
		ChatID:    testChat,
		MessageID: testMessage,
	}
}

// issue binds a card for a waiting instance and records the message it was
// sent in, leaving it ready to be clicked.
func (h *harness) issue(t *testing.T, runID, waitingID string) Card {
	t.Helper()
	card, err := h.service.Issue(context.Background(), scopeFor(), WaitingInstance{
		Target: targetFor(runID),
		ID:     waitingID,
	}, 0)
	require.NoError(t, err)
	require.NoError(t, h.store.MarkSent(context.Background(), card.Reference, testMessage))
	return card
}

// ready issues a card and wires the happy path around it: the identity is
// bound and allowed, and Dagu waits on exactly the waiting instance the
// card was issued for.
func (h *harness) ready(t *testing.T, runID, waitingID string) Card {
	t.Helper()
	h.f.directory.bind(testTenant, testOpenID, testUser)
	h.f.perms.allow(testUser)
	h.f.approvals.setWaiting(targetFor(runID), waitingID)
	return h.issue(t, runID, waitingID)
}

func (h *harness) click(card Card, action Action) (Result, error) {
	return h.service.HandleAction(context.Background(), Callback{
		Identity: identityFor(),
		Card:     card,
		Action:   action,
	})
}

func TestIssueBindsTheCardServerSide(t *testing.T) {
	h := newHarness(t)
	ctx := context.Background()

	card, err := h.service.Issue(ctx, scopeFor(), WaitingInstance{
		Target: targetFor("run-1"),
		ID:     "wait-1",
	}, 0)
	require.NoError(t, err)

	// The reference is opaque: it says nothing about the target.
	assert.Len(t, card.Reference, 43)
	assert.NotContains(t, card.Reference, "payment")
	assert.NotContains(t, card.Reference, "run-1")
	assert.NotContains(t, card.Reference, "charge")

	b, err := h.store.Binding(ctx, card.Reference)
	require.NoError(t, err)
	assert.Equal(t, scopeFor(), b.Scope)
	assert.Equal(t, "payment", b.Waiting.Target.DAGName)
	assert.Equal(t, "run-1", b.Waiting.Target.RunID)
	assert.Equal(t, "charge", b.Waiting.Target.StepName)
	assert.Equal(t, "wait-1", b.Waiting.ID)
	assert.Equal(t, testStart, b.CreatedAt)
	assert.Equal(t, testStart.Add(DefaultCardValidity), b.ExpiresAt)
	assert.Empty(t, b.MessageID)
}

func TestIssueReusesTheCardUntilItExpires(t *testing.T) {
	h := newHarness(t)
	ctx := context.Background()
	w := WaitingInstance{Target: targetFor("run-1"), ID: "wait-1"}

	first, err := h.service.Issue(ctx, scopeFor(), w, time.Hour)
	require.NoError(t, err)
	b, err := h.store.Binding(ctx, first.Reference)
	require.NoError(t, err)
	assert.Equal(t, testStart.Add(time.Hour), b.ExpiresAt)

	// The same wait gets the same card back, never a second one.
	again, err := h.service.Issue(ctx, scopeFor(), w, time.Hour)
	require.NoError(t, err)
	assert.Equal(t, first.Reference, again.Reference)

	another, err := h.service.Issue(ctx, scopeFor(), WaitingInstance{
		Target: targetFor("run-2"),
		ID:     "wait-2",
	}, time.Hour)
	require.NoError(t, err)
	assert.NotEqual(t, first.Reference, another.Reference)

	// Past the validity a fresh card is issued for the same wait; the old
	// one is no longer clickable.
	h.f.clock.Advance(2 * time.Hour)
	renewed, err := h.service.Issue(ctx, scopeFor(), w, time.Hour)
	require.NoError(t, err)
	assert.NotEqual(t, first.Reference, renewed.Reference)
}

func TestIssueRequiresACompleteScopeAndWaitingInstance(t *testing.T) {
	h := newHarness(t)
	w := WaitingInstance{Target: targetFor("run-1"), ID: "wait-1"}
	tests := []struct {
		name  string
		scope Scope
		wait  WaitingInstance
	}{
		{"no tenant", Scope{AppID: testApp, ChatID: testChat}, w},
		{"no app", Scope{TenantKey: testTenant, ChatID: testChat}, w},
		{"no chat", Scope{TenantKey: testTenant, AppID: testApp}, w},
		{
			"no step",
			scopeFor(),
			WaitingInstance{Target: Target{DAGName: "payment", RunID: "run-1", AttemptID: "attempt-1"}, ID: "wait-1"},
		},
		{"no waiting ID", scopeFor(), WaitingInstance{Target: targetFor("run-1")}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			_, err := h.service.Issue(context.Background(), tc.scope, tc.wait, time.Hour)
			require.Error(t, err)
		})
	}
}

func TestApprovalReachesDaguOnceAndRecordsTheResume(t *testing.T) {
	h := newHarness(t)
	card := h.ready(t, "run-1", "wait-1")

	res, err := h.click(card, ActionApprove)
	require.NoError(t, err)
	assert.Equal(t, StatusDecided, res.Status)
	assert.Equal(t, OutcomeApproved, res.Outcome)
	assert.Equal(t, PhaseResuming, res.Phase)
	assert.Equal(t, ActionApprove, res.Action)

	assert.Equal(t, 1, h.f.decider.Calls())
	assert.Equal(t, "wait-1", h.f.decider.LastInstance().ID)
	assert.Equal(t, targetFor("run-1"), h.f.decider.LastInstance().Target)
	assert.Equal(t, ActionApprove, h.f.decider.LastAction())
	assert.Equal(t, testUser, h.f.decider.LastActor().UserID)
	assert.Equal(t, testOpenID, h.f.decider.LastActor().OpenID)

	rec, err := h.store.Decision(context.Background(), card.Reference)
	require.NoError(t, err)
	assert.Equal(t, DecisionDecided, rec.State)
	assert.Equal(t, OutcomeApproved, rec.Outcome)
	assert.Equal(t, PhaseResuming, rec.Phase)
	assert.Equal(t, testUser, rec.By.UserID)
}

func TestApprovalWithoutQueuedResumeReportsTheDecisionOnly(t *testing.T) {
	h := newHarness(t)
	h.f.decider.setPhase(PhaseDecided)
	card := h.ready(t, "run-1", "wait-1")

	res, err := h.click(card, ActionApprove)
	require.NoError(t, err)
	assert.Equal(t, StatusDecided, res.Status)
	assert.Equal(t, OutcomeApproved, res.Outcome)
	assert.Equal(t, PhaseDecided, res.Phase)
	assert.Contains(t, res.Reason, "has not been queued to resume")
}

func TestRejectionRecordsTheDecisionWithoutAResume(t *testing.T) {
	h := newHarness(t)
	card := h.ready(t, "run-1", "wait-1")

	res, err := h.click(card, ActionReject)
	require.NoError(t, err)
	assert.Equal(t, StatusDecided, res.Status)
	assert.Equal(t, OutcomeRejected, res.Outcome)
	assert.Equal(t, PhaseDecided, res.Phase)
	assert.Equal(t, ActionReject, h.f.decider.LastAction())
}

func TestRepeatedClickIsAnsweredFromTheRecord(t *testing.T) {
	h := newHarness(t)
	card := h.ready(t, "run-1", "wait-1")

	first, err := h.click(card, ActionApprove)
	require.NoError(t, err)
	require.Equal(t, StatusDecided, first.Status)

	second, err := h.click(card, ActionApprove)
	require.NoError(t, err)
	assert.Equal(t, StatusDuplicate, second.Status)
	assert.Equal(t, OutcomeApproved, second.Outcome)
	assert.Equal(t, PhaseResuming, second.Phase)

	// Even the opposite button changes nothing after a decision.
	third, err := h.click(card, ActionReject)
	require.NoError(t, err)
	assert.Equal(t, StatusDuplicate, third.Status)
	assert.Equal(t, OutcomeApproved, third.Outcome)
	assert.Equal(t, 1, h.f.decider.Calls())
}

func TestConcurrentClicksDecideExactlyOnce(t *testing.T) {
	h := newHarness(t)
	card := h.ready(t, "run-1", "wait-1")

	const clicks = 8
	results := make([]Result, clicks)
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i := range clicks {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			results[i], _ = h.click(card, ActionApprove)
		}()
	}
	close(start)
	wg.Wait()

	decided := 0
	for _, res := range results {
		switch res.Status {
		case StatusDecided:
			decided++
		case StatusDuplicate, StatusUnknown:
			// A loser either sees the winner's record or an unresolved
			// claim; neither sent anything to Dagu.
		case StatusSuperseded, StatusExpired, StatusDenied, StatusInvalid:
			t.Fatalf("unexpected status %q", res.Status)
		}
	}
	assert.Equal(t, 1, decided)
	assert.Equal(t, 1, h.f.decider.Calls())

	rec, err := h.store.Decision(context.Background(), card.Reference)
	require.NoError(t, err)
	assert.Equal(t, DecisionDecided, rec.State)
	assert.Equal(t, OutcomeApproved, rec.Outcome)
}

func TestExpiredCardCannotDecide(t *testing.T) {
	h := newHarness(t)
	card := h.ready(t, "run-1", "wait-1")

	h.f.clock.Advance(DefaultCardValidity)
	res, err := h.click(card, ActionApprove)
	require.NoError(t, err)
	assert.Equal(t, StatusExpired, res.Status)
	assert.Equal(t, 0, h.f.decider.Calls())

	// Nothing was claimed, so nothing blocks a fresh card for the same wait.
	_, err = h.store.Decision(context.Background(), card.Reference)
	assert.ErrorIs(t, err, ErrNotFound)
}

func TestPurgedCardIsUnknownAgain(t *testing.T) {
	h := newHarness(t)
	card := h.ready(t, "run-1", "wait-1")

	h.f.clock.Advance(48 * time.Hour)
	removed, err := h.store.PurgeExpired(context.Background(), h.f.clock.Now())
	require.NoError(t, err)
	assert.Equal(t, 1, removed)

	res, err := h.click(card, ActionApprove)
	require.NoError(t, err)
	assert.Equal(t, StatusInvalid, res.Status)
	assert.Equal(t, 0, h.f.decider.Calls())
}

func TestRevokedApproverCannotDecide(t *testing.T) {
	h := newHarness(t)
	card := h.ready(t, "run-1", "wait-1")

	h.f.perms.revoke(testUser)
	res, err := h.click(card, ActionApprove)
	require.NoError(t, err)
	assert.Equal(t, StatusDenied, res.Status)
	assert.Equal(t, 0, h.f.decider.Calls())

	_, err = h.store.Decision(context.Background(), card.Reference)
	assert.ErrorIs(t, err, ErrNotFound)
}

func TestUnboundIdentityIsDenied(t *testing.T) {
	h := newHarness(t)
	card := h.ready(t, "run-1", "wait-1")

	stranger := identityFor()
	stranger.OpenID = "ou-stranger"
	res, err := h.service.HandleAction(context.Background(), Callback{
		Identity: stranger,
		Card:     card,
		Action:   ActionApprove,
	})
	require.NoError(t, err)
	assert.Equal(t, StatusDenied, res.Status)
	assert.Equal(t, 0, h.f.decider.Calls())
}

func TestCardIsBoundToItsTenantAppChatAndMessage(t *testing.T) {
	h := newHarness(t)
	card := h.ready(t, "run-1", "wait-1")

	tests := []struct {
		name   string
		change func(*Identity)
	}{
		{"another tenant", func(id *Identity) { id.TenantKey = "tenant-b" }},
		{"another app", func(id *Identity) { id.AppID = "cli-b" }},
		{"another chat", func(id *Identity) { id.ChatID = "oc-chat-2" }},
		{"another message", func(id *Identity) { id.MessageID = "om-msg-2" }},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			id := identityFor()
			tc.change(&id)
			res, err := h.service.HandleAction(context.Background(), Callback{
				Identity: id,
				Card:     card,
				Action:   ActionApprove,
			})
			require.NoError(t, err)
			assert.Equal(t, StatusDenied, res.Status)
		})
	}
	assert.Equal(t, 0, h.f.decider.Calls())
	_, err := h.store.Decision(context.Background(), card.Reference)
	assert.ErrorIs(t, err, ErrNotFound)
}

func TestCardIsDeadUntilItsMessageIsRecorded(t *testing.T) {
	h := newHarness(t)
	h.f.directory.bind(testTenant, testOpenID, testUser)
	h.f.perms.allow(testUser)
	h.f.approvals.setWaiting(targetFor("run-1"), "wait-1")

	card, err := h.service.Issue(context.Background(), scopeFor(), WaitingInstance{
		Target: targetFor("run-1"),
		ID:     "wait-1",
	}, 0)
	require.NoError(t, err)

	res, err := h.click(card, ActionApprove)
	require.NoError(t, err)
	assert.Equal(t, StatusDenied, res.Status)

	require.NoError(t, h.store.MarkSent(context.Background(), card.Reference, testMessage))
	res, err = h.click(card, ActionApprove)
	require.NoError(t, err)
	assert.Equal(t, StatusDecided, res.Status)
}

func TestMalformedInteractionsAreInvalid(t *testing.T) {
	h := newHarness(t)
	card := h.ready(t, "run-1", "wait-1")

	tests := []struct {
		name string
		cb   Callback
	}{
		{
			"unknown card",
			Callback{Identity: identityFor(), Card: Card{Reference: "no-such-card"}, Action: ActionApprove},
		},
		{"no action", Callback{Identity: identityFor(), Card: card}},
		{"no identity", Callback{Card: card, Action: ActionApprove}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			res, err := h.service.HandleAction(context.Background(), tc.cb)
			require.NoError(t, err)
			assert.Equal(t, StatusInvalid, res.Status)
		})
	}
	assert.Equal(t, 0, h.f.decider.Calls())
}

func TestWebDecisionBeatsTheCard(t *testing.T) {
	h := newHarness(t)
	card := h.ready(t, "run-1", "wait-1")

	// The step is approved on the web page before the card is clicked.
	h.f.approvals.clearWaiting(targetFor("run-1"))

	res, err := h.click(card, ActionApprove)
	require.NoError(t, err)
	assert.Equal(t, StatusSuperseded, res.Status)
	assert.Equal(t, OutcomeSuperseded, res.Outcome)
	assert.Equal(t, 0, h.f.decider.Calls())

	rec, err := h.store.Decision(context.Background(), card.Reference)
	require.NoError(t, err)
	assert.Equal(t, DecisionDecided, rec.State)
	assert.Equal(t, OutcomeSuperseded, rec.Outcome)

	// A later click is answered from the record, not by trying again.
	again, err := h.click(card, ActionApprove)
	require.NoError(t, err)
	assert.Equal(t, StatusDuplicate, again.Status)
	assert.Equal(t, OutcomeSuperseded, again.Outcome)
	assert.Equal(t, 0, h.f.decider.Calls())
}

func TestCardYieldsWhenDaguReportsTheStepDecided(t *testing.T) {
	h := newHarness(t)
	card := h.ready(t, "run-1", "wait-1")
	h.f.decider.setError(ErrAlreadyDecided)

	res, err := h.click(card, ActionApprove)
	require.NoError(t, err)
	assert.Equal(t, StatusSuperseded, res.Status)
	assert.Equal(t, OutcomeSuperseded, res.Outcome)
	assert.Equal(t, 1, h.f.decider.Calls())
}

// A decision Dagu refuses without recording anything is closed as having
// had no effect, with a reason that sends the person to Dagu; a later
// click is answered from the record and reaches Dagu no more.
func TestRefusedDecisionClosesTheCard(t *testing.T) {
	h := newHarness(t)
	card := h.ready(t, "run-1", "wait-1")
	h.f.decider.setError(ErrRefused)

	res, err := h.click(card, ActionApprove)
	require.NoError(t, err)
	assert.Equal(t, StatusSuperseded, res.Status)
	assert.Equal(t, OutcomeSuperseded, res.Outcome)
	assert.Contains(t, res.Reason, "refused")
	assert.Contains(t, res.Reason, "decide the approval in Dagu")

	res, err = h.click(card, ActionApprove)
	require.NoError(t, err)
	assert.Equal(t, StatusDuplicate, res.Status)
	assert.Equal(t, 1, h.f.decider.Calls())
	rec, err := h.store.Decision(context.Background(), card.Reference)
	require.NoError(t, err)
	assert.Equal(t, DecisionDecided, rec.State)
}

func TestCardForAnEarlierWaitIsSuperseded(t *testing.T) {
	h := newHarness(t)
	card := h.ready(t, "run-1", "wait-1")

	// The step was pushed back and waits again as a new waiting instance.
	h.f.approvals.setWaiting(targetFor("run-1"), "wait-2")

	res, err := h.click(card, ActionApprove)
	require.NoError(t, err)
	assert.Equal(t, StatusSuperseded, res.Status)
	assert.Equal(t, 0, h.f.decider.Calls())
}

func TestRejectionLeavesTheNextRunFree(t *testing.T) {
	h := newHarness(t)
	first := h.ready(t, "run-1", "wait-1")

	res, err := h.click(first, ActionReject)
	require.NoError(t, err)
	require.Equal(t, StatusDecided, res.Status)
	require.Equal(t, OutcomeRejected, res.Outcome)

	// A new run waits at once and gets its own card.
	h.f.approvals.setWaiting(targetFor("run-2"), "wait-2")
	second := h.issue(t, "run-2", "wait-2")
	require.NotEqual(t, first.Reference, second.Reference)

	res, err = h.click(second, ActionApprove)
	require.NoError(t, err)
	assert.Equal(t, StatusDecided, res.Status)
	assert.Equal(t, OutcomeApproved, res.Outcome)
	assert.Equal(t, 2, h.f.decider.Calls())

	// The rejected card is still only its own rejection.
	again, err := h.click(first, ActionReject)
	require.NoError(t, err)
	assert.Equal(t, StatusDuplicate, again.Status)
	assert.Equal(t, OutcomeRejected, again.Outcome)
}

func TestUnresolvedDecisionIsVerifiedNotReplayed(t *testing.T) {
	h := newHarness(t)
	card := h.ready(t, "run-1", "wait-1")
	h.f.decider.setError(errors.New("dagu adapter unreachable"))

	_, err := h.click(card, ActionApprove)
	require.Error(t, err)
	require.Equal(t, 1, h.f.decider.Calls())

	// The record stays claimed: whether the decision reached Dagu is
	// unknown.
	rec, err := h.store.Decision(context.Background(), card.Reference)
	require.NoError(t, err)
	assert.Equal(t, DecisionClaimed, rec.State)
	assert.Equal(t, OutcomeUnknown, rec.Outcome)

	// Another click verifies what Dagu waits on now and sends nothing.
	h.f.decider.setError(nil)
	res, err := h.click(card, ActionApprove)
	require.NoError(t, err)
	assert.Equal(t, StatusUnknown, res.Status)
	assert.Equal(t, 1, h.f.decider.Calls())
	assert.Contains(t, res.Reason, "no recorded result")
	assert.Contains(t, res.Reason, "still waits")

	// Reconciliation settles the record; only then is a click answered
	// from it.
	require.NoError(t, h.store.Resolve(
		context.Background(), card.Reference, OutcomeApproved, PhaseResuming, h.f.clock.Now(),
	))
	res, err = h.click(card, ActionApprove)
	require.NoError(t, err)
	assert.Equal(t, StatusDuplicate, res.Status)
	assert.Equal(t, OutcomeApproved, res.Outcome)
	assert.Equal(t, 1, h.f.decider.Calls())
}

func TestUnresolvedDecisionWhenTheRunMovedOn(t *testing.T) {
	h := newHarness(t)
	card := h.ready(t, "run-1", "wait-1")
	h.f.decider.setError(errors.New("dagu adapter unreachable"))

	_, err := h.click(card, ActionApprove)
	require.Error(t, err)

	h.f.approvals.clearWaiting(targetFor("run-1"))
	res, err := h.click(card, ActionApprove)
	require.NoError(t, err)
	assert.Equal(t, StatusUnknown, res.Status)
	assert.Contains(t, res.Reason, "nothing waits")
	assert.Equal(t, 1, h.f.decider.Calls())
}

func TestRestartKeepsTheDecisionRecord(t *testing.T) {
	h := newHarness(t)
	card := h.ready(t, "run-1", "wait-1")

	res, err := h.click(card, ActionApprove)
	require.NoError(t, err)
	require.Equal(t, StatusDecided, res.Status)

	// A restarted process opens the same store and answers a repeated
	// click from the record.
	h.store = h.openStore(t)
	h.service = h.newService(t, h.store)

	res, err = h.click(card, ActionApprove)
	require.NoError(t, err)
	assert.Equal(t, StatusDuplicate, res.Status)
	assert.Equal(t, OutcomeApproved, res.Outcome)
	assert.Equal(t, 1, h.f.decider.Calls())
}

func TestNewDecisionServiceRefusesMissingSources(t *testing.T) {
	f := newFakes()
	store, err := NewFileStore(filepath.Join(t.TempDir(), "cards.json"))
	require.NoError(t, err)
	base := Config{
		Approvals:   f.approvals,
		Directory:   f.directory,
		Permissions: f.perms,
		Decider:     f.decider,
		Store:       store,
		Now:         f.clock.Now,
	}
	missing := []struct {
		name string
		drop func(Config) Config
	}{
		{"approvals", func(c Config) Config { c.Approvals = nil; return c }},
		{"directory", func(c Config) Config { c.Directory = nil; return c }},
		{"permissions", func(c Config) Config { c.Permissions = nil; return c }},
		{"decider", func(c Config) Config { c.Decider = nil; return c }},
		{"store", func(c Config) Config { c.Store = nil; return c }},
	}
	for _, tc := range missing {
		t.Run(tc.name, func(t *testing.T) {
			_, err := NewDecisionService(tc.drop(base))
			require.Error(t, err)
		})
	}
	_, err = NewDecisionService(base)
	require.NoError(t, err)
}

func TestIssueRotatedChatDoesNotReuseOldReference(t *testing.T) {
	h := newHarness(t)
	w := WaitingInstance{Target: targetFor("run-1"), ID: "wait-1"}
	scope := scopeFor()
	old, err := h.service.Issue(t.Context(), scope, w, time.Hour)
	require.NoError(t, err)
	h.f.clock.Advance(time.Second)
	scope.ChatID = "other-chat"
	current, err := h.service.Issue(t.Context(), scope, w, time.Hour)
	require.NoError(t, err)
	require.NotEqual(t, old.Reference, current.Reference)
	again, err := h.service.Issue(t.Context(), scope, w, time.Hour)
	require.NoError(t, err)
	require.Equal(t, current, again)
}
