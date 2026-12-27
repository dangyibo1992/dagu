// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package feishu

import (
	"context"
	"errors"
	"fmt"
	"math"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	larkevent "github.com/larksuite/oapi-sdk-go/v3/event"
	larkcallback "github.com/larksuite/oapi-sdk-go/v3/event/dispatcher/callback"
)

// fakeMessages stands in for the Feishu IM API. It records what went out
// and can fail a number of calls with a transient or a final error.
type fakeMessages struct {
	mu        sync.Mutex
	attempts  int      // every SendCard call, failed or not
	sent      []string // card JSON sent, one per successful SendCard
	patched   []string // card JSON patched, one per PatchCard
	sendErrs  []error  // errors for SendCard, consumed in order
	patchErrs []error  // errors for PatchCard, consumed in order
	nextID    int
}

func newFakeMessages() *fakeMessages { return &fakeMessages{} }

func (m *fakeMessages) failNextSend(errs ...error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.sendErrs = append(m.sendErrs, errs...)
}

func (m *fakeMessages) SendCard(_ context.Context, _ string, cardJSON string) (string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.attempts++
	if len(m.sendErrs) > 0 {
		err := m.sendErrs[0]
		m.sendErrs = m.sendErrs[1:]
		return "", err
	}
	m.nextID++
	m.sent = append(m.sent, cardJSON)
	return fmt.Sprintf("om-%d", m.nextID), nil
}

func (m *fakeMessages) sendAttempts() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.attempts
}

func (m *fakeMessages) PatchCard(_ context.Context, _, cardJSON string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if len(m.patchErrs) > 0 {
		err := m.patchErrs[0]
		m.patchErrs = m.patchErrs[1:]
		return err
	}
	m.patched = append(m.patched, cardJSON)
	return nil
}

func (m *fakeMessages) sendCalls() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.sent)
}

func (m *fakeMessages) patchCalls() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.patched)
}

func (m *fakeMessages) lastPatch() string {
	m.mu.Lock()
	defer m.mu.Unlock()
	if len(m.patched) == 0 {
		return ""
	}
	return m.patched[len(m.patched)-1]
}

// fakeConnection stands in for the Feishu long connection: Start blocks
// until Close or the context ends. When failFirstStarts set a number, the
// first Start calls return instead of blocking, so the transport's
// reconnect loop is what brings the connection back.
type fakeConnection struct {
	mu      sync.Mutex
	starts  int
	returns int
	closed  bool
	release chan struct{}
	once    sync.Once
}

func newFakeConnection() *fakeConnection {
	return &fakeConnection{release: make(chan struct{})}
}

func (c *fakeConnection) failFirstStarts(n int) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.returns = n
}

func (c *fakeConnection) Start(ctx context.Context) error {
	c.mu.Lock()
	c.starts++
	current, returns := c.starts, c.returns
	c.mu.Unlock()
	if current <= returns {
		return errors.New("connection dropped")
	}
	select {
	case <-c.release:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (c *fakeConnection) Close() {
	c.mu.Lock()
	c.closed = true
	c.mu.Unlock()
	c.once.Do(func() { close(c.release) })
}

func (c *fakeConnection) startCalls() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.starts
}

func (c *fakeConnection) isClosed() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.closed
}

// closeBlockingConnection holds Close open after the transport has begun
// stopping, so a test can deliver a callback in that interval.
type closeBlockingConnection struct {
	*fakeConnection
	closeStarted chan struct{}
	closeRelease chan struct{}
}

func (c *closeBlockingConnection) Close() {
	close(c.closeStarted)
	<-c.closeRelease
	c.fakeConnection.Close()
}

// fakeCardDecider stands in for the decision service where a test needs to
// hold the processing open or set the result by hand.
type fakeCardDecider struct {
	mu     sync.Mutex
	calls  []Callback
	result Result
	err    error
}

func newFakeCardDecider() *fakeCardDecider { return &fakeCardDecider{} }

func (d *fakeCardDecider) HandleAction(_ context.Context, cb Callback) (Result, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.calls = append(d.calls, cb)
	if d.err != nil {
		return Result{}, d.err
	}
	return d.result, nil
}

func (d *fakeCardDecider) callCount() int {
	d.mu.Lock()
	defer d.mu.Unlock()
	return len(d.calls)
}

// gatedDecider wraps the real decision path and holds every call open
// until its gate closes, so a test can prove the transport answered before
// the decision finished.
type gatedDecider struct {
	inner CardDecider
	gate  chan struct{}
}

// uninterruptibleDecider models a downstream call that does not return when
// its context ends. Stop must still honor its own caller's context.
type uninterruptibleDecider struct {
	started chan struct{}
	release chan struct{}
}

func (d *uninterruptibleDecider) HandleAction(context.Context, Callback) (Result, error) {
	close(d.started)
	<-d.release
	return Result{Status: StatusDenied}, nil
}

func (d *gatedDecider) HandleAction(ctx context.Context, cb Callback) (Result, error) {
	select {
	case <-d.gate:
	case <-ctx.Done():
		return Result{}, ctx.Err()
	}
	return d.inner.HandleAction(ctx, cb)
}

// stubIssuer satisfies the issuer contract without touching the store.
type stubIssuer struct{}

func (stubIssuer) Issue(context.Context, Scope, WaitingInstance, time.Duration) (Card, error) {
	return Card{Reference: "ref-stub"}, nil
}

// transportHarness wires a transport over the T001 decision service, a fake
// message API, and a fake connection, with every wait stubbed out so tests
// never sleep.
type transportHarness struct {
	svc       *harness
	msgs      *fakeMessages
	conn      *fakeConnection
	transport *Transport
}

func newTransportHarness(t *testing.T) *transportHarness {
	t.Helper()
	return newTransportHarnessWithConfig(t, nil)
}

// newTransportHarnessWithConfig tunes the transport's config before it is
// built. The tune callback receives the harness, so it can wrap the real
// decision service.
func newTransportHarnessWithConfig(t *testing.T, tune func(h *transportHarness, cfg *TransportConfig)) *transportHarness {
	t.Helper()
	tr := &transportHarness{
		svc:  newHarness(t),
		msgs: newFakeMessages(),
		conn: newFakeConnection(),
	}
	tr.transport = tr.newTransport(t, func(cfg *TransportConfig) {
		if tune != nil {
			tune(tr, cfg)
		}
	})
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = tr.transport.Stop(ctx)
	})
	return tr
}

func (tr *transportHarness) newTransport(t *testing.T, tune func(*TransportConfig)) *Transport {
	t.Helper()
	cfg := TransportConfig{
		AppID:      testApp,
		TenantKey:  testTenant,
		ChatID:     testChat,
		Decisions:  tr.svc.service,
		Issuer:     tr.svc.service,
		Cards:      tr.svc.store,
		MessageAPI: tr.msgs,
		Connection: tr.conn,
		Now:        tr.svc.f.clock.Now,
	}
	if tune != nil {
		tune(&cfg)
	}
	transport, err := NewTransport(cfg)
	require.NoError(t, err)
	tr.stubWaits(transport)
	return transport
}

// stubWaits keeps a transport from ever sleeping for real: its send
// backoff and its rate pacing return at once. Tests that need the pace
// replace them by hand.
func (tr *transportHarness) stubWaits(transport *Transport) {
	transport.sleep = func(context.Context, time.Duration) error { return nil }
	transport.limiter.sleep = func(_ context.Context, d time.Duration) error {
		tr.svc.f.clock.Advance(d)
		return nil
	}
}

func (tr *transportHarness) start(t *testing.T) {
	t.Helper()
	require.NoError(t, tr.transport.Start(context.Background()))
}

// newRestartTransport builds a second transport over the same store,
// service, and clock, with its own message API — what a restarted process
// would hold.
func (tr *transportHarness) newRestartTransport(t *testing.T, msgs *fakeMessages) *Transport {
	t.Helper()
	transport, err := NewTransport(TransportConfig{
		AppID:      testApp,
		TenantKey:  testTenant,
		ChatID:     testChat,
		Decisions:  tr.svc.service,
		Issuer:     tr.svc.service,
		Cards:      tr.svc.store,
		MessageAPI: msgs,
		Connection: newFakeConnection(),
		Now:        tr.svc.f.clock.Now,
	})
	require.NoError(t, err)
	tr.stubWaits(transport)
	return transport
}

// sendCard sends the approval card for one waiting instance through the
// transport, the way the run lifecycle would.
func (tr *transportHarness) sendCard(t *testing.T, runID, waitingID string) error {
	t.Helper()
	tr.svc.f.directory.bind(testTenant, testOpenID, testUser)
	tr.svc.f.perms.allow(testUser)
	tr.svc.f.approvals.setWaiting(targetFor(runID), waitingID)
	return tr.transport.SendApprovalCard(context.Background(), WaitingInstance{
		Target: targetFor(runID),
		ID:     waitingID,
	}, CardDisplay{Workflow: "payment", Step: "charge", Prompt: "Approve the charge?"})
}

// reference reads the opaque reference the card for a waiting instance was
// issued with.
func (tr *transportHarness) reference(t *testing.T, waitingID string) string {
	t.Helper()
	b, err := tr.svc.store.LatestBinding(context.Background(), waitingID)
	require.NoError(t, err)
	return b.Reference
}

// clickEvent is the card action event a press on one of the card's buttons
// delivers: it comes from the message the card was sent in.
func (tr *transportHarness) clickEvent(t *testing.T, waitingID string, action Action) CardEvent {
	t.Helper()
	reference := tr.reference(t, waitingID)
	messageID, err := tr.svc.store.SentMessage(context.Background(), reference)
	require.NoError(t, err)
	return CardEvent{
		AppID:     testApp,
		TenantKey: testTenant,
		OpenID:    testOpenID,
		ChatID:    testChat,
		MessageID: messageID,
		ActionValue: map[string]any{
			"reference": reference,
			"action":    string(action),
		},
	}
}

func submit(t *testing.T, transport *Transport, e CardEvent) CardActionReply {
	t.Helper()
	reply, err := transport.HandleCardAction(context.Background(), e)
	require.NoError(t, err)
	return reply
}

func TestTransportRejectsEventsFromAnotherAppOrTenant(t *testing.T) {
	tr := newTransportHarness(t)
	tr.start(t)
	require.NoError(t, tr.sendCard(t, "run-1", "wait-1"))

	for name, mutate := range map[string]func(*CardEvent){
		"another app":    func(e *CardEvent) { e.AppID = "cli-other" },
		"another tenant": func(e *CardEvent) { e.TenantKey = "tenant-b" },
		"no operator":    func(e *CardEvent) { e.OpenID = "" },
		"no chat":        func(e *CardEvent) { e.ChatID = "" },
		"no message":     func(e *CardEvent) { e.MessageID = "" },
		"no reference":   func(e *CardEvent) { e.ActionValue = map[string]any{"action": "approve"} },
		"another action": func(e *CardEvent) {
			e.ActionValue = map[string]any{"reference": tr.reference(t, "wait-1"), "action": "execute"}
		},
		"no action": func(e *CardEvent) { e.ActionValue = nil },
	} {
		e := tr.clickEvent(t, "wait-1", ActionApprove)
		mutate(&e)
		_, err := tr.transport.HandleCardAction(context.Background(), e)
		assert.ErrorIs(t, err, errRejected, name)
	}
	assert.Zero(t, tr.svc.f.decider.Calls(), "a refused event reaches nothing")
	assert.Zero(t, tr.msgs.patchCalls(), "a refused event updates nothing")
}

func TestTransportAnswersPromptlyAndShowsTheResult(t *testing.T) {
	tr := newTransportHarness(t)
	tr.start(t)
	require.NoError(t, tr.sendCard(t, "run-1", "wait-1"))

	reply := submit(t, tr.transport, tr.clickEvent(t, "wait-1", ActionApprove))
	assert.Equal(t, ReplyToastInfo, reply.ToastType)
	assert.NotEmpty(t, reply.ToastContent)

	require.Eventually(t, func() bool {
		return tr.svc.f.decider.Calls() == 1 && tr.msgs.patchCalls() == 1
	}, 2*time.Second, 5*time.Millisecond, "the accepted action is decided and the card updated")

	// The decision carried the waiting instance the card was bound to.
	assert.Equal(t, "run-1", tr.svc.f.decider.LastInstance().Target.RunID)
	assert.Equal(t, "wait-1", tr.svc.f.decider.LastInstance().ID)

	rendered := tr.msgs.lastPatch()
	assert.Contains(t, rendered, "Approved")
	assert.NotContains(t, rendered, `"tag":"action"`, "a decided card decides no more")
}

func TestTransportRespondsBeforeTheDecisionFinishes(t *testing.T) {
	gate := make(chan struct{})
	tr := newTransportHarnessWithConfig(t, func(h *transportHarness, cfg *TransportConfig) {
		cfg.Decisions = &gatedDecider{inner: h.svc.service, gate: gate}
	})
	tr.start(t)
	require.NoError(t, tr.sendCard(t, "run-1", "wait-1"))

	// The reply comes back while the decision is still held open, so the
	// long connection answers in time and the work stays bounded behind
	// it.
	reply := submit(t, tr.transport, tr.clickEvent(t, "wait-1", ActionApprove))
	assert.Equal(t, ReplyToastInfo, reply.ToastType)
	assert.Zero(t, tr.svc.f.decider.Calls(), "the decision is still running")

	close(gate)
	require.Eventually(t, func() bool {
		return tr.msgs.patchCalls() == 1
	}, 2*time.Second, 5*time.Millisecond, "the result shows once the decision finished")
}

func TestTransportLeavesTheCardAloneForPersonalResults(t *testing.T) {
	tr := newTransportHarness(t)
	tr.start(t)
	require.NoError(t, tr.sendCard(t, "run-1", "wait-1"))

	// Someone the directory does not bind presses the button: the click is
	// refused before anything is claimed, and the shared card says nothing
	// about it.
	e := tr.clickEvent(t, "wait-1", ActionApprove)
	e.OpenID = "ou-stranger"
	submit(t, tr.transport, e)

	// A bound approver clicking the same card decides it, and that is the
	// only thing the card shows.
	submit(t, tr.transport, tr.clickEvent(t, "wait-1", ActionApprove))
	require.Eventually(t, func() bool {
		return tr.msgs.patchCalls() == 1
	}, 2*time.Second, 5*time.Millisecond)
	assert.Contains(t, tr.msgs.lastPatch(), "Approved")
}

// A card for an approval that must be decided in the web UI names what
// waits and why, carries no buttons, and is sent once per wait.
func TestTransportSendsAWebDecisionCardOnce(t *testing.T) {
	tr := newTransportHarness(t)
	tr.start(t)
	tr.svc.f.approvals.setWaiting(targetFor("run-1"), "wait-1")
	w := WaitingInstance{Target: targetFor("run-1"), ID: "wait-1"}
	display := CardDisplay{Workflow: "payment", Step: "charge", Prompt: "Approve the charge?"}

	require.NoError(t, tr.transport.SendWebDecisionCard(context.Background(), w, display,
		"This approval needs input that a card cannot carry."))
	require.NoError(t, tr.transport.SendWebDecisionCard(context.Background(), w, display,
		"This approval needs input that a card cannot carry."))

	require.Equal(t, 1, tr.msgs.sendCalls(), "one wait carries one card")
	sent := tr.msgs.sent[0]
	assert.Contains(t, sent, webDecisionTitle)
	assert.Contains(t, sent, "needs input that a card cannot carry")
	assert.Contains(t, sent, "Approve the charge?")
	assert.NotContains(t, sent, `"tag":"button"`)
	assert.NotContains(t, sent, `"tag":"action"`)
	assert.NotContains(t, sent, tr.reference(t, "wait-1"), "a card without buttons needs no reference")

	// The card is closed when its wait ends: the result shows on the same
	// message, with the workflow and step it was about.
	require.NoError(t, tr.transport.UpdateCard(context.Background(), tr.reference(t, "wait-1"), display,
		Result{Status: StatusSuperseded, Outcome: OutcomeSuperseded, Reason: "Decided in Dagu."}))
	require.Equal(t, 1, tr.msgs.patchCalls())
	assert.Contains(t, tr.msgs.lastPatch(), "Had no effect")
	assert.Contains(t, tr.msgs.lastPatch(), "Decided in Dagu.")
	assert.Contains(t, tr.msgs.lastPatch(), "Workflow: payment")
}

// Updating a card reports what stopped it, and nothing is sent for a
// result that concerns only the person who clicked.
func TestTransportUpdateCardReportsFailures(t *testing.T) {
	tr := newTransportHarness(t)
	tr.start(t)
	require.NoError(t, tr.sendCard(t, "run-1", "wait-1"))
	reference := tr.reference(t, "wait-1")

	err := tr.transport.UpdateCard(context.Background(), "never-issued", CardDisplay{},
		Result{Status: StatusSuperseded})
	require.ErrorIs(t, err, ErrNotFound)
	require.NoError(t, tr.transport.UpdateCard(context.Background(), reference, CardDisplay{},
		Result{Status: StatusDenied, Reason: "not for the chat"}))
	assert.Zero(t, tr.msgs.patchCalls())

	tr.msgs.patchErrs = []error{&apiError{Code: codeRateLimited, Transient: true}, errors.New("feishu said no")}
	err = tr.transport.UpdateCard(context.Background(), reference, CardDisplay{},
		Result{Status: StatusExpired})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "update the card")
	assert.NotContains(t, err.Error(), "secret")
}

func TestTransportDropsActionsWhenTheQueueIsFull(t *testing.T) {
	gate := make(chan struct{})
	defer func() {
		select {
		case <-gate:
		default:
			close(gate)
		}
	}()
	tr := newTransportHarnessWithConfig(t, func(h *transportHarness, cfg *TransportConfig) {
		cfg.Handlers = 1
		cfg.QueueSize = 1
		cfg.Decisions = &gatedDecider{inner: h.svc.service, gate: gate}
	})
	tr.start(t)
	require.NoError(t, tr.sendCard(t, "run-1", "wait-1"))

	// The single handler sits on the first action, the queue holds the
	// second, and the third is dropped with a reply that says the click
	// was not processed.
	first := submit(t, tr.transport, tr.clickEvent(t, "wait-1", ActionApprove))
	assert.Equal(t, ReplyToastInfo, first.ToastType)
	// Wait until the worker owns the first click before filling the buffer.
	require.Eventually(t, func() bool { return len(tr.transport.jobs) == 0 }, time.Second, time.Millisecond)
	second := submit(t, tr.transport, tr.clickEvent(t, "wait-1", ActionApprove))
	assert.Equal(t, ReplyToastInfo, second.ToastType)
	third := submit(t, tr.transport, tr.clickEvent(t, "wait-1", ActionApprove))
	assert.Equal(t, ReplyToastError, third.ToastType)
	assert.Equal(t, replyBusy, third.ToastContent)

	close(gate)
	require.Eventually(t, func() bool {
		return tr.svc.f.decider.Calls() == 1
	}, 2*time.Second, 5*time.Millisecond)
}

func TestTransportDoesNotReplayAnUnresolvedAction(t *testing.T) {
	tr := newTransportHarness(t)
	tr.start(t)
	require.NoError(t, tr.sendCard(t, "run-1", "wait-1"))

	// The decider fails after the record was claimed: the action is
	// unresolved, so nothing is sent again and the card says nothing.
	tr.svc.f.decider.setError(errors.New("dagu unavailable"))
	submit(t, tr.transport, tr.clickEvent(t, "wait-1", ActionApprove))
	require.Eventually(t, func() bool {
		return tr.svc.f.decider.Calls() == 1
	}, 2*time.Second, 5*time.Millisecond)
	assert.Zero(t, tr.msgs.patchCalls())
	assert.Equal(t, 1, tr.msgs.sendCalls(), "the card itself was sent once")

	// A later click is answered from the record and decides nothing again.
	tr.svc.f.decider.setError(nil)
	tr.svc.f.decider.setPhase(PhaseResuming)
	submit(t, tr.transport, tr.clickEvent(t, "wait-1", ActionApprove))

	// The stop drains both actions before the check, so the assertions see
	// what the transport really did with the second one.
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	require.NoError(t, tr.transport.Stop(ctx))
	assert.Equal(t, 1, tr.svc.f.decider.Calls(), "the record decided once")
	assert.Zero(t, tr.msgs.patchCalls(), "an unresolved action is never replayed")
}

func TestSendApprovalCardSendsOnceAndRecordsTheMessage(t *testing.T) {
	tr := newTransportHarness(t)
	require.NoError(t, tr.sendCard(t, "run-1", "wait-1"))

	assert.Equal(t, 1, tr.msgs.sendCalls())
	messageID, err := tr.svc.store.SentMessage(context.Background(), tr.reference(t, "wait-1"))
	require.NoError(t, err)
	assert.NotEmpty(t, messageID)

	// The card shows what the display carried, and nothing else.
	assert.Contains(t, tr.msgs.sent[0], "Approve the charge?")
	assert.Contains(t, tr.msgs.sent[0], "payment")

	// A second call for the same wait finds the live card and sends
	// nothing: one wait carries one card.
	require.NoError(t, tr.sendCard(t, "run-1", "wait-1"))
	assert.Equal(t, 1, tr.msgs.sendCalls())
}

func TestSendApprovalCardAcrossARestartDoesNotStackCards(t *testing.T) {
	tr := newTransportHarness(t)
	require.NoError(t, tr.sendCard(t, "run-1", "wait-1"))

	// A new transport over the same store and service — what a restart
	// looks like — finds the live card through the store and sends
	// nothing.
	freshMsgs := newFakeMessages()
	transport := tr.newRestartTransport(t, freshMsgs)

	require.NoError(t, transport.SendApprovalCard(context.Background(), WaitingInstance{
		Target: targetFor("run-1"),
		ID:     "wait-1",
	}, CardDisplay{Workflow: "payment", Step: "charge"}))
	assert.Zero(t, freshMsgs.sendCalls())
}

func TestSendApprovalCardRetriesOnlyTransientFailures(t *testing.T) {
	t.Run("transient", func(t *testing.T) {
		tr := newTransportHarness(t)
		tr.msgs.failNextSend(
			&apiError{Code: codeRateLimited, Msg: "Too Many Requests", Transient: true},
			&apiError{Msg: "connection dropped", Transient: true},
		)
		require.NoError(t, tr.sendCard(t, "run-1", "wait-1"))
		assert.Equal(t, 3, tr.msgs.sendAttempts(), "the third try succeeds")
		assert.Equal(t, 1, tr.msgs.sendCalls())
		messageID, err := tr.svc.store.SentMessage(context.Background(), tr.reference(t, "wait-1"))
		require.NoError(t, err)
		assert.NotEmpty(t, messageID)
	})
	t.Run("final", func(t *testing.T) {
		tr := newTransportHarness(t)
		tr.msgs.failNextSend(&apiError{Code: 230001, Msg: "invalid receive id"})
		require.Error(t, tr.sendCard(t, "run-1", "wait-1"))
		assert.Equal(t, 1, tr.msgs.sendAttempts(), "a rejected message is not tried again")
		assert.Zero(t, tr.msgs.sendCalls())
	})
	t.Run("bounded", func(t *testing.T) {
		tr := newTransportHarness(t)
		tr.msgs.failNextSend(
			&apiError{Msg: "timeout", Transient: true},
			&apiError{Msg: "timeout", Transient: true},
			&apiError{Msg: "timeout", Transient: true},
		)
		require.Error(t, tr.sendCard(t, "run-1", "wait-1"))
		assert.Equal(t, 3, tr.msgs.sendAttempts(), "the tries stay bounded")
		assert.Zero(t, tr.msgs.sendCalls())
	})
}

func TestTransportPacesCardSends(t *testing.T) {
	tr := newTransportHarnessWithConfig(t, func(_ *transportHarness, cfg *TransportConfig) {
		cfg.SendRatePerSecond = 1
		cfg.SendBurst = 1
	})

	// The pacing waits are recorded and the fake clock advanced by them,
	// so the test proves the pace without standing still.
	var waits []time.Duration
	tr.transport.sleep = func(_ context.Context, d time.Duration) error {
		waits = append(waits, d)
		tr.svc.f.clock.Advance(d)
		return nil
	}
	tr.transport.limiter.sleep = tr.transport.sleep

	for i, waiting := range []string{"wait-1", "wait-2", "wait-3"} {
		runID := fmt.Sprintf("run-%d", i+1)
		tr.svc.f.directory.bind(testTenant, testOpenID, testUser)
		tr.svc.f.perms.allow(testUser)
		tr.svc.f.approvals.setWaiting(targetFor(runID), waiting)
		require.NoError(t, tr.transport.SendApprovalCard(context.Background(), WaitingInstance{
			Target: targetFor(runID),
			ID:     waiting,
		}, CardDisplay{Workflow: "payment", Step: "charge"}))
	}
	assert.Equal(t, 3, tr.msgs.sendCalls())
	// One token a second: the second and third sends each wait about a
	// second.
	require.Len(t, waits, 2)
	assert.GreaterOrEqual(t, waits[0], 900*time.Millisecond)
	assert.GreaterOrEqual(t, waits[1], 900*time.Millisecond)
}

func TestTransportStopDrainsAcceptedActions(t *testing.T) {
	tr := newTransportHarness(t)
	tr.start(t)
	require.NoError(t, tr.sendCard(t, "run-1", "wait-1"))

	tr.svc.f.decider.setPhase(PhaseResuming)
	const clicks = 8
	for range clicks {
		submit(t, tr.transport, tr.clickEvent(t, "wait-1", ActionApprove))
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	require.NoError(t, tr.transport.Stop(ctx))
	assert.True(t, tr.conn.isClosed())
	// One click decides; the rest are answered from the record. Every one
	// of them updates the card with what it saw.
	assert.Equal(t, 1, tr.svc.f.decider.Calls())
	assert.Equal(t, clicks, tr.msgs.patchCalls())

	// After the stop, further actions are refused and nothing runs.
	_, err := tr.transport.HandleCardAction(context.Background(), tr.clickEvent(t, "wait-1", ActionApprove))
	assert.ErrorIs(t, err, errRejected)
	assert.Equal(t, 1, tr.svc.f.decider.Calls())
}

func TestTransportStopHonorsItsContext(t *testing.T) {
	decider := &uninterruptibleDecider{started: make(chan struct{}), release: make(chan struct{})}
	tr := newTransportHarnessWithConfig(t, func(_ *transportHarness, cfg *TransportConfig) {
		cfg.Decisions = decider
		cfg.Handlers = 1
	})
	tr.start(t)
	_, err := tr.transport.HandleCardAction(context.Background(), CardEvent{
		AppID: testApp, TenantKey: testTenant, OpenID: testOpenID,
		ChatID: testChat, MessageID: testMessage,
		ActionValue: map[string]any{"reference": "ref-stop", "action": "approve"},
	})
	require.NoError(t, err)
	<-decider.started

	stopCtx, cancel := context.WithCancel(context.Background())
	cancel()
	stopped := make(chan error, 1)
	go func() { stopped <- tr.transport.Stop(stopCtx) }()
	select {
	case err := <-stopped:
		require.ErrorIs(t, err, context.Canceled)
	case <-time.After(250 * time.Millisecond):
		close(decider.release)
		<-stopped
		require.FailNow(t, "Stop waited for an uninterruptible decision after its context ended")
	}
	close(decider.release)
	tr.transport.workers.Wait()
}

func TestTransportRejectsActionsWhileStopping(t *testing.T) {
	var conn *closeBlockingConnection
	tr := newTransportHarnessWithConfig(t, func(h *transportHarness, cfg *TransportConfig) {
		conn = &closeBlockingConnection{
			fakeConnection: h.conn,
			closeStarted:   make(chan struct{}),
			closeRelease:   make(chan struct{}),
		}
		cfg.Connection = conn
		cfg.Decisions = newFakeCardDecider()
	})
	tr.start(t)
	stopped := make(chan error, 1)
	closeReleased := false
	defer func() {
		if !closeReleased {
			close(conn.closeRelease)
		}
	}()
	go func() { stopped <- tr.transport.Stop(context.Background()) }()
	<-conn.closeStarted
	tr.transport.workers.Wait()

	for range 32 {
		_, err := tr.transport.HandleCardAction(context.Background(), CardEvent{
			AppID: testApp, TenantKey: testTenant, OpenID: testOpenID,
			ChatID: testChat, MessageID: testMessage,
			ActionValue: map[string]any{"reference": "ref-stopping", "action": "approve"},
		})
		require.ErrorIs(t, err, errRejected)
	}
	close(conn.closeRelease)
	closeReleased = true
	require.NoError(t, <-stopped)
}

func TestTransportRestartsTheConnectionWhenItReturns(t *testing.T) {
	tr := newTransportHarness(t)
	tr.conn.failFirstStarts(2)
	tr.start(t)

	require.Eventually(t, func() bool {
		return tr.conn.startCalls() >= 3
	}, 2*time.Second, 5*time.Millisecond, "the connection is started again after it returned")

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	require.NoError(t, tr.transport.Stop(ctx))
}

func TestTransportValidatesItsConfig(t *testing.T) {
	valid := TransportConfig{
		AppID:      testApp,
		TenantKey:  testTenant,
		ChatID:     testChat,
		Decisions:  newFakeCardDecider(),
		Issuer:     stubIssuer{},
		Cards:      mustStore(t),
		MessageAPI: newFakeMessages(),
		Connection: newFakeConnection(),
	}
	_, err := NewTransport(valid)
	require.NoError(t, err)

	for name, mutate := range map[string]func(*TransportConfig){
		"no decisions":      func(c *TransportConfig) { c.Decisions = nil },
		"no issuer":         func(c *TransportConfig) { c.Issuer = nil },
		"no card records":   func(c *TransportConfig) { c.Cards = nil },
		"no app":            func(c *TransportConfig) { c.AppID = "" },
		"no tenant":         func(c *TransportConfig) { c.TenantKey = "" },
		"no chat":           func(c *TransportConfig) { c.ChatID = "" },
		"foreign domain":    func(c *TransportConfig) { c.Domain = Domain("https://example.invalid") },
		"negative limits":   func(c *TransportConfig) { c.Handlers = -1 },
		"negative timeout":  func(c *TransportConfig) { c.ActionTimeout = -time.Second },
		"not a number rate": func(c *TransportConfig) { c.SendRatePerSecond = math.NaN() },
		"infinite rate":     func(c *TransportConfig) { c.SendRatePerSecond = math.Inf(1) },
	} {
		cfg := valid
		mutate(&cfg)
		_, err := NewTransport(cfg)
		assert.Error(t, err, name)
	}

	// Without injected adapters the transport builds the official SDK ones
	// from the app secret, and building dials nothing.
	cfg := valid
	cfg.MessageAPI = nil
	cfg.Connection = nil
	cfg.AppSecret = "test-secret"
	transport, err := NewTransport(cfg)
	require.NoError(t, err)
	assert.IsType(t, &SDKMessages{}, transport.msgs)
	assert.IsType(t, &SDKConnection{}, transport.conn)
}

func mustStore(t *testing.T) Store {
	t.Helper()
	store, err := NewFileStore(t.TempDir() + "/cards.json")
	require.NoError(t, err)
	return store
}

// sdkCardActionEvent builds the SDK's card action event the way a
// card.action.trigger delivery carries it.
func sdkCardActionEvent(appID, tenantKey, openID, chatID, messageID, reference, action string) *larkcallback.CardActionTriggerEvent {
	return &larkcallback.CardActionTriggerEvent{
		EventV2Base: &larkevent.EventV2Base{
			Header: &larkevent.EventHeader{
				EventID:   "evt-1",
				EventType: "card.action.trigger",
				AppID:     appID,
				TenantKey: tenantKey,
			},
		},
		Event: &larkcallback.CardActionTriggerRequest{
			Operator: &larkcallback.Operator{TenantKey: &tenantKey, OpenID: openID},
			Action:   &larkcallback.CallBackAction{Value: map[string]any{"reference": reference, "action": action}},
			Context:  &larkcallback.Context{OpenChatID: chatID, OpenMessageID: messageID},
		},
	}
}

func TestSDKAdaptersFlattenCardEvents(t *testing.T) {
	e := sdkCardActionEvent("cli-a", "tenant-a", "ou-1", "oc-1", "om-1", "ref-1", "approve")
	event, ok := cardEventFromSDK(e)
	require.True(t, ok)
	assert.Equal(t, "cli-a", event.AppID)
	assert.Equal(t, "tenant-a", event.TenantKey)
	assert.Equal(t, "ou-1", event.OpenID)
	assert.Equal(t, "oc-1", event.ChatID)
	assert.Equal(t, "om-1", event.MessageID)
	assert.Equal(t, map[string]any{"reference": "ref-1", "action": "approve"}, event.ActionValue)

	// Flattening passes through what the event carries; the transport's
	// source checks refuse the flattened event when a field is missing. A
	// missing header, though, leaves nothing to verify.
	_, ok = cardEventFromSDK(nil)
	assert.False(t, ok)
	headless := sdkCardActionEvent("cli-a", "tenant-a", "ou-1", "oc-1", "om-1", "ref-1", "approve")
	headless.EventV2Base.Header = nil
	_, ok = cardEventFromSDK(headless)
	assert.False(t, ok)

	partial := sdkCardActionEvent("cli-a", "tenant-a", "ou-1", "oc-1", "om-1", "ref-1", "approve")
	partial.Event.Operator = nil
	event, ok = cardEventFromSDK(partial)
	require.True(t, ok)
	assert.Empty(t, event.OpenID)

	partial = sdkCardActionEvent("cli-a", "tenant-a", "ou-1", "oc-1", "om-1", "ref-1", "approve")
	partial.Event.Context = nil
	event, ok = cardEventFromSDK(partial)
	require.True(t, ok)
	assert.Empty(t, event.ChatID)
	assert.Empty(t, event.MessageID)
}

func TestSDKConnectionNeedsAHandler(t *testing.T) {
	_, err := NewSDKConnection("cli-a", "secret", DomainFeishu, nil)
	assert.Error(t, err)
}

func TestSDKConnectionCanStartAgainAfterItStops(t *testing.T) {
	conn, err := NewSDKConnection("cli-a", "secret", DomainFeishu,
		func(context.Context, CardEvent) (CardActionReply, error) {
			return CardActionReply{}, nil
		})
	require.NoError(t, err)

	// An already canceled context makes the official SDK finish before it
	// dials. A fresh client is still needed for the next Start call.
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	require.ErrorIs(t, conn.Start(ctx), context.Canceled)
	require.ErrorIs(t, conn.Start(ctx), context.Canceled)
}

func TestReplyToSDKCarriesTheToast(t *testing.T) {
	assert.Nil(t, replyToSDK(CardActionReply{}))
	resp := replyToSDK(CardActionReply{ToastType: ReplyToastError, ToastContent: replyBusy})
	require.NotNil(t, resp)
	require.NotNil(t, resp.Toast)
	assert.Equal(t, ReplyToastError, resp.Toast.Type)
	assert.Equal(t, replyBusy, resp.Toast.Content)
}
