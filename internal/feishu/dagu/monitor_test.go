// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package dagu

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/eventstore"
	"github.com/dagucloud/dagu/v2/internal/feishu"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	"github.com/stretchr/testify/require"
)

type feed struct{ eventstore.Store }

func (*feed) NotificationHeadCursor(context.Context) (eventstore.DAGRunCursor, error) {
	return eventstore.DAGRunCursor{LastInboxFile: "head"}, nil
}
func (*feed) ReadNotificationEvents(_ context.Context, c eventstore.DAGRunCursor) ([]*eventstore.Event, eventstore.DAGRunCursor, error) {
	if c.LastInboxFile != "head" {
		return nil, c, nil
	}
	c.LastInboxFile = "next"
	e := &eventstore.Event{Kind: eventstore.KindDAGRun, Type: eventstore.TypeDAGRunWaiting, Data: map[string]any{
		"dag_run_status": eventstore.DAGRunStatusSnapshot{Name: fixtureDAGName, DAGRunID: fixtureDAGRunID, AttemptID: "attempt", Status: ir.Waiting},
	}}
	return []*eventstore.Event{e, e}, c, nil
}

type offlineChat struct {
	sends   atomic.Int32
	patched chan string
}

func (c *offlineChat) SendCard(context.Context, string, string) (string, error) {
	c.sends.Add(1)
	return "msg", nil
}
func (c *offlineChat) PatchCard(ctx context.Context, _ string, body string) error {
	select {
	case c.patched <- body:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

type offlineConnection struct{}

func (offlineConnection) Start(ctx context.Context) error { <-ctx.Done(); return ctx.Err() }
func (offlineConnection) Close()                          {}

func TestWaitingEventAndCardCallback(t *testing.T) {
	f := newFixture(t)
	chat := &offlineChat{patched: make(chan string, 2)}
	var submit CardSubmit
	r, err := New(Config{API: f.api, Users: f.auth, Runs: f.runs, Settings: f.source.Settings,
		StorePath: filepath.Join(t.TempDir(), "cards.json"), Events: eventstore.New(&feed{}),
		PollInterval: time.Millisecond,
		Messages:     func(string, string, feishu.Domain) feishu.MessageAPI { return chat },
		Connection: func(_, _ string, _ feishu.Domain, fn CardSubmit) (feishu.LongConnection, error) {
			submit = fn
			return offlineConnection{}, nil
		}})
	require.NoError(t, err)
	ctx := t.Context()
	r.readSettings()
	r.apply(ctx)
	defer r.Stop(context.Background())
	require.NotNil(t, submit)
	wait := f.wait("charge")
	var b feishu.Binding
	require.Eventually(t, func() bool {
		b, err = r.store.LatestBinding(ctx, wait.Instance.ID)
		return err == nil && b.MessageID != ""
	}, 3*time.Second, time.Millisecond)
	require.Equal(t, int32(1), chat.sends.Load())
	_, err = submit(ctx, feishu.CardEvent{AppID: b.Scope.AppID, TenantKey: b.Scope.TenantKey, ChatID: b.Scope.ChatID, OpenID: fixtureOpenID, MessageID: b.MessageID, ActionValue: map[string]any{"reference": b.Reference, "action": "approve"}})
	require.NoError(t, err)
	select {
	case <-chat.patched:
	case <-time.After(3 * time.Second):
		t.Fatal("no decision update")
	}
	require.Equal(t, fixtureBob, f.node("charge").ApprovedByID)
}

type failingReader struct {
	WaitReader
	fail bool
}

func (r *failingReader) Waits(ctx context.Context, ref ir.DAGRunRef) (*ir.DAGRunStatus, []Wait, error) {
	if r.fail {
		return nil, nil, errors.New("offline")
	}
	return r.WaitReader.Waits(ctx, ref)
}

type failingSender struct {
	CardSender
	sends, updates int
	fail           bool
	display        feishu.CardDisplay
	result         feishu.Result
}

func (s *failingSender) SendApprovalCard(context.Context, feishu.WaitingInstance, feishu.CardDisplay) error {
	s.sends++
	return errors.New("offline")
}
func (s *failingSender) UpdateCard(_ context.Context, _ string, display feishu.CardDisplay, result feishu.Result) error {
	s.updates++
	s.display, s.result = display, result
	if s.fail {
		return errors.New("offline")
	}
	return nil
}

func TestCardDoesNotInheritLaterReview(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	store, err := feishu.NewFileStore(filepath.Join(t.TempDir(), "cards.json"))
	require.NoError(t, err)
	card := feishu.Binding{
		Reference: "old", MessageID: "message", Waiting: f.wait("charge").Instance,
		Scope:     feishu.Scope{AppID: f.settings.AppID, TenantKey: f.settings.TenantKey, ChatID: f.settings.ChatID},
		ExpiresAt: time.Now().Add(time.Hour),
	}
	require.NoError(t, store.SaveBinding(ctx, card))
	sender := &failingSender{}
	m, err := NewMonitor(MonitorConfig{Events: &feed{}, Waits: f.source, Cards: store, Sender: sender, Settings: f.source.Settings})
	require.NoError(t, err)
	status, _, err := f.source.Waits(ctx, f.ref())
	require.NoError(t, err)
	node, err := status.NodeByName("charge")
	require.NoError(t, err)
	node.ApprovalIteration++
	node.Step.Approval.Prompt = "terms for a different review"
	node.Status, status.Status = ir.NodeRejected, ir.Rejected
	require.NoError(t, m.reconcileCard(ctx, f.settings, runKey{fixtureDAGName, fixtureDAGRunID}, card.Reference, status, nil))
	require.Equal(t, 1, sender.updates)
	require.Equal(t, feishu.StatusSuperseded, sender.result.Status)
	require.Empty(t, sender.display.Prompt)
	require.Equal(t, feishu.PhaseUnknown, sender.result.Phase)
	require.NotContains(t, sender.result.Reason, "rejected")
}

func TestCardPinsReviewedFilesAndProject(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	status, _, err := f.source.Waits(ctx, f.ref())
	require.NoError(t, err)
	status.WaitingBundle = &ir.WaitingBundle{Digest: strings.Repeat("a", 64), DAGPath: "review.yaml"}
	status.GitCommit = strings.Repeat("f", 40)
	status.ProfileName = "production"
	project := projectKey{"pay", "project1"}
	w := waitsIn(status, project)[0]
	node := status.Nodes[0]
	require.True(t, sameReview(status, node, w.Instance))
	require.NotEqual(t, w.Instance.ID, waitsIn(status, projectKey{"pay", "project2"})[0].Instance.ID)
	d := reviewDisplay(w.Prompt, w.Instance, func() string { return "https://dagu.example/?token=private" }, true)
	require.Empty(t, d.RunURL)
	require.Contains(t, d.Details, "Git commit: "+status.GitCommit)
	require.Contains(t, d.Details, "File snapshot: "+status.WaitingBundle.Digest)
	for _, link := range []string{"https://user:password@repo.example/", "https://repo.example/work?private_token=secret"} {
		node.Step.Approval.Prompt = "Inspect " + link
		wait := waitsIn(status, project)[0]
		require.NotEmpty(t, wait.WebOnly)
		require.Empty(t, wait.Prompt)
	}
	node.Step.Approval.Prompt = w.Prompt
	status.WaitingBundle.Digest = strings.Repeat("b", 64)
	require.False(t, sameReview(status, node, w.Instance))
	status.WaitingBundle = nil
	require.False(t, sameReview(status, node, w.Instance))
	node.Status = ir.NodeSucceeded
	require.True(t, sameReview(status, node, w.Instance))
	status.GitCommit = strings.Repeat("a", 40)
	require.False(t, sameReview(status, node, w.Instance))
}

func TestCardBlockedResumeCanProgressOnlyForward(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	store, err := feishu.NewFileStore(filepath.Join(t.TempDir(), "cards.json"))
	require.NoError(t, err)
	b := feishu.Binding{Reference: "ref", MessageID: "msg", Waiting: f.wait("charge").Instance,
		Scope: feishu.DefaultScope(f.settings.AppID, f.settings.TenantKey, f.settings.ChatID, ""), ExpiresAt: time.Now().Add(time.Hour)}
	require.NoError(t, store.SaveBinding(ctx, b))
	_, claimed, err := store.Claim(ctx, feishu.Decision{Reference: b.Reference, Action: feishu.ActionApprove, By: feishu.Actor{UserID: fixtureBob, OpenID: fixtureOpenID}, State: feishu.DecisionClaimed, Outcome: feishu.OutcomeUnknown, Phase: feishu.PhaseUnknown, ClaimedAt: time.Now()})
	require.NoError(t, err)
	require.True(t, claimed)
	require.NoError(t, store.Resolve(ctx, b.Reference, feishu.OutcomeApproved, feishu.PhaseBlocked, time.Now()))
	sender := &failingSender{}
	m, err := NewMonitor(MonitorConfig{Events: &feed{}, Waits: f.source, Cards: store, Sender: sender, Settings: f.source.Settings})
	require.NoError(t, err)
	status, _, err := f.source.Waits(ctx, f.ref())
	require.NoError(t, err)
	status.Nodes[0].Status = ir.NodeSucceeded
	for _, tc := range []struct {
		status ir.Status
		phase  feishu.Phase
	}{
		{ir.Queued, feishu.PhaseResuming}, {ir.Running, feishu.PhaseRunning}, {ir.Queued, feishu.PhaseRunning}, {ir.Succeeded, feishu.PhaseSucceeded}, {ir.Failed, feishu.PhaseSucceeded},
	} {
		status.Status = tc.status
		require.NoError(t, m.reconcileCard(ctx, f.settings, runKey{fixtureDAGName, fixtureDAGRunID}, b.Reference, status, nil))
		require.Equal(t, tc.phase, sender.result.Phase)
	}
	require.Equal(t, 3, sender.updates)
}

func TestMonitorRecovery(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	store, err := feishu.NewFileStore(filepath.Join(t.TempDir(), "cards.json"))
	require.NoError(t, err)
	sender := &failingSender{fail: true}
	reader := &failingReader{f.source, true}
	open := func() (*Monitor, eventstore.DAGRunCursor) {
		m, err := NewMonitor(MonitorConfig{Events: &feed{}, Waits: reader, Cards: store, Sender: sender, Settings: f.source.Settings})
		require.NoError(t, err)
		c, err := m.startCursor(ctx)
		require.NoError(t, err)
		return m, c
	}
	m, c := open()
	m.poll(ctx, &c)
	require.Len(t, m.retry, 1)
	reader.fail = false
	m, c = open()
	require.Equal(t, "next", c.LastInboxFile)
	require.True(t, m.reconcileAll(ctx, f.settings))
	require.Equal(t, 1, sender.sends)
	m, c = open()
	require.Len(t, m.retry, 1)
	b := feishu.Binding{Reference: "card", MessageID: "msg", Waiting: f.wait("charge").Instance, Scope: feishu.Scope{AppID: f.settings.AppID, TenantKey: f.settings.TenantKey, ChatID: f.settings.ChatID}, ExpiresAt: time.Now().Add(time.Hour)}
	require.NoError(t, store.SaveBinding(ctx, b))
	_, err = f.decide(f.decider, f.wait("charge"), feishu.ActionApprove, fixtureBob)
	require.NoError(t, err)
	require.True(t, m.reconcileAll(ctx, f.settings))
	require.Equal(t, 1, sender.updates)
	sender.fail = false
	m, c = open()
	require.True(t, m.reconcileAll(ctx, f.settings))
	require.Equal(t, 2, sender.updates)
	require.Empty(t, m.retry)
	for _, rotate := range []func(*opssettings.FeishuSettings){
		func(s *opssettings.FeishuSettings) { s.ChatID = "different" },
		func(s *opssettings.FeishuSettings) { s.AppID = "other" },
		func(s *opssettings.FeishuSettings) { s.TenantKey = "other" },
		func(s *opssettings.FeishuSettings) {
			s.Routes = []opssettings.FeishuRoute{{DAG: fixtureDAGName, Step: "other"}}
		},
	} {
		s := f.settings
		rotate(&s)
		m.retry[runKey{fixtureDAGName, fixtureDAGRunID}] = true
		require.True(t, m.reconcileAll(ctx, s))
		require.Equal(t, 2, sender.updates)
	}
}

type checkpointStore struct {
	feishu.Store
	fail bool
}

func (s *checkpointStore) SaveCursor(ctx context.Context, data []byte) error {
	if s.fail {
		return errors.New("storage unavailable")
	}
	return s.Store.SaveCursor(ctx, data)
}

func TestCheckpointFailureReplaysBatch(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	store, err := feishu.NewFileStore(filepath.Join(t.TempDir(), "cards.json"))
	require.NoError(t, err)
	cards := &checkpointStore{Store: store}
	sender := &failingSender{}
	m, err := NewMonitor(MonitorConfig{Events: &feed{}, Waits: f.source, Cards: cards, Sender: sender, Settings: f.source.Settings})
	require.NoError(t, err)
	c, err := m.startCursor(ctx)
	require.NoError(t, err)
	cards.fail = true
	m.poll(ctx, &c)
	require.Equal(t, "head", c.LastInboxFile)
	require.Equal(t, 1, sender.sends)
	cards.fail = false
	m.poll(ctx, &c)
	require.Equal(t, "next", c.LastInboxFile)
	require.Equal(t, 2, sender.sends)
	f.settings.Routes = nil
	m.sweep(ctx, c)
	require.Empty(t, m.retry)
	require.Equal(t, 2, sender.sends)
}

func TestIncompleteFinancialPromptRequiresWeb(t *testing.T) {
	f := newFixture(t)
	status, _, err := f.source.Waits(t.Context(), f.ref())
	require.NoError(t, err)
	n, err := status.NodeByName("charge")
	require.NoError(t, err)
	n.Step.Approval.Prompt = strings.Repeat("购", 501) + " CNY 20"
	for _, w := range waits(status) {
		if w.Instance.Target.StepName == "charge" {
			require.NotEmpty(t, w.WebOnly)
			return
		}
	}
	t.Fatal("missing wait")
}

type directChat struct {
	offlineChat
	recipient chan string
}

func (c *directChat) SendMessage(ctx context.Context, kind, id, format, body string) (string, error) {
	if kind != "open_id" || format != "interactive" {
		return "", errors.New("incorrect personal message type")
	}
	select {
	case c.recipient <- id:
	case <-ctx.Done():
		return "", ctx.Err()
	}
	return c.offlineChat.SendCard(ctx, id, body)
}

func TestLarkPersonalApprovalRevocation(t *testing.T) {
	for _, disabled := range []bool{true, false} {
		t.Run(map[bool]string{true: "disabled", false: "active"}[disabled], func(t *testing.T) {
			f := newFixture(t)
			f.settings.Platform = "lark"
			f.settings.ChatID = ""
			ctx := t.Context()
			chat := &directChat{offlineChat: offlineChat{patched: make(chan string, 2)}, recipient: make(chan string, 2)}
			var submit CardSubmit
			var revoked atomic.Bool
			checked := make(chan struct{}, 2)
			r, err := New(Config{API: f.api, Users: f.auth, Runs: f.runs, Settings: f.source.Settings,
				StorePath: filepath.Join(t.TempDir(), "cards.json"), Events: eventstore.New(&feed{}), PollInterval: time.Millisecond,
				ApprovalScope: func(_ context.Context, _ feishu.Target, s opssettings.FeishuSettings) (feishu.Scope, error) {
					if revoked.Load() {
						checked <- struct{}{}
						return feishu.Scope{}, nil
					}
					return feishu.Scope{AppID: s.AppID, TenantKey: s.TenantKey, OpenID: fixtureOpenID, Platform: "lark", RouteID: "personal"}, nil
				},
				Messages: func(_, _ string, d feishu.Domain) feishu.MessageAPI {
					require.Equal(t, feishu.DomainLark, d)
					return chat
				},
				Connection: func(_, _ string, d feishu.Domain, fn CardSubmit) (feishu.LongConnection, error) {
					require.Equal(t, feishu.DomainLark, d)
					submit = fn
					return offlineConnection{}, nil
				}})
			require.NoError(t, err)
			r.readSettings()
			r.apply(ctx)
			defer r.Stop(context.Background())
			select {
			case id := <-chat.recipient:
				require.Equal(t, fixtureOpenID, id)
			case <-time.After(3 * time.Second):
				t.Fatal("missing direct message")
			}
			wait := f.wait("charge")
			var b feishu.Binding
			require.Eventually(t, func() bool {
				b, err = r.store.LatestBinding(ctx, wait.Instance.ID)
				return err == nil && b.MessageID != ""
			}, 3*time.Second, time.Millisecond)
			// The private chat's generated ID differs from the user's Open ID.
			click := feishu.CardEvent{AppID: b.Scope.AppID, TenantKey: b.Scope.TenantKey, ChatID: "oc_private", OpenID: fixtureOpenID, MessageID: b.MessageID, ActionValue: map[string]any{"reference": b.Reference, "action": "approve"}}
			revoked.Store(disabled)
			_, err = submit(ctx, click)
			require.NoError(t, err)
			if disabled {
				select {
				case <-checked:
				case <-time.After(3 * time.Second):
					t.Fatal("missing route check")
				}
				r.Stop(ctx)
				require.Equal(t, ir.NodeWaiting, f.node("charge").Status)
				_, err = r.store.Decision(ctx, b.Reference)
				require.ErrorIs(t, err, feishu.ErrNotFound)
			} else {
				select {
				case <-chat.patched:
				case <-time.After(3 * time.Second):
					t.Fatal("missing result")
				}
				require.Equal(t, fixtureBob, f.node("charge").ApprovedByID)
			}
		})
	}
}
