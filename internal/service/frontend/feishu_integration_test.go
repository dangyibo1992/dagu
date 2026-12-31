// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package frontend

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/eventstore"
	"github.com/dagucloud/dagu/v2/internal/feishu"
	bridge "github.com/dagucloud/dagu/v2/internal/feishu/dagu"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	"github.com/dagucloud/dagu/v2/internal/persis"
	persisfile "github.com/dagucloud/dagu/v2/internal/persis/file"
	filedag "github.com/dagucloud/dagu/v2/internal/persis/file/dag"
	persiststore "github.com/dagucloud/dagu/v2/internal/persis/store"
	"github.com/dagucloud/dagu/v2/internal/runtime"
	"github.com/dagucloud/dagu/v2/internal/spec"
	"github.com/dagucloud/dagu/v2/internal/testutil"
	"github.com/stretchr/testify/require"
)

// A synthetic inbox delivers the same snapshot twice. An observed cursor
// proves the monitor finished recording the binding before a click.
type approvalInbox struct {
	eventstore.Store
	events chan *eventstore.Event
	seen   atomic.Value
}

func (*approvalInbox) NotificationHeadCursor(context.Context) (eventstore.DAGRunCursor, error) {
	return eventstore.DAGRunCursor{LastInboxFile: "start"}, nil
}
func (i *approvalInbox) ReadNotificationEvents(_ context.Context, c eventstore.DAGRunCursor) ([]*eventstore.Event, eventstore.DAGRunCursor, error) {
	i.seen.Store(c.LastInboxFile)
	select {
	case e := <-i.events:
		c.LastInboxFile = e.Data["dag_run_status"].(eventstore.DAGRunStatusSnapshot).DAGRunID
		return []*eventstore.Event{e, e}, c, nil
	default:
		return nil, c, nil
	}
}

type approvalWire struct {
	sends   atomic.Int32
	cards   chan string
	patches chan string
}

func (w *approvalWire) SendCard(ctx context.Context, chat, body string) (string, error) {
	if chat != "oc_demo" {
		return "", fmt.Errorf("unexpected chat")
	}
	id := fmt.Sprintf("om_%d", w.sends.Add(1))
	select {
	case w.cards <- body:
		return id, nil
	case <-ctx.Done():
		return "", ctx.Err()
	}
}
func (w *approvalWire) PatchCard(ctx context.Context, id, body string) error {
	select {
	case w.patches <- body:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
func (*approvalWire) Start(ctx context.Context) error { <-ctx.Done(); return ctx.Err() }
func (*approvalWire) Close()                          {}

func TestFeishuApprovalRestartAndNewRun(t *testing.T) {
	exerciseApproval(t, "")
}

func exerciseApproval(t *testing.T, platform string) {
	ctx := t.Context()
	dir := t.TempDir()
	key := filepath.Join(dir, "key")
	require.NoError(t, os.WriteFile(key, []byte(strings.Repeat("x", 40)), 0600))
	t.Setenv("DAGU_OPS_DIR", dir)
	t.Setenv("DAGU_OPS_KEY_FILE", key)
	cfg := newServeConfig()
	cfg.Server.Permissions = map[config.Permission]bool{config.PermissionRunDAGs: true}
	cfg.Paths.QueueDir = filepath.Join(dir, "queue")
	cfg.Paths.ProcDir = filepath.Join(dir, "proc")
	cfg.Queues.Enabled = true
	cfg.Queues.Config = []config.QueueConfig{{Name: "example", MaxActiveRuns: 1}}
	setup := feishuServerSetup(t, cfg)
	setup.ProcRepository = persisfile.NewProcRepository(cfg)
	setup.DAGRunManager = runtime.NewManager(setup.DAGRunRepository, setup.ProcRepository, cfg)
	setup.QueueStore = persiststore.NewQueueStore(persisfile.NewBackend(cfg.Paths).Collection(persis.CollectionQueue))
	setup.DAGRepository = testutil.NewFileDAGRepository(t.TempDir(), filedag.WithSkipExamples(true))
	const issuer = "https://issuer.example"
	policy := opssettings.Item{Kind: "oidc", Enabled: true, Fields: map[string]string{"issuer": issuer, "grants": `[{"kind":"user","name":"alice","role":"operator"}]`}}
	state, err := opssettings.Commit(0, "admin", "save", policy)
	require.NoError(t, err)
	user, err := setup.Stores.AuthService.ProvisionPersonalOIDC(ctx, issuer, "alice", "alice", auth.RoleOperator, auth.OIDCApproval{Email: "alice@example.org", AccessRevision: state.AccessRevision})
	require.NoError(t, err)
	srv, err := NewServer(setup)
	require.NoError(t, err)
	in := &approvalInbox{events: make(chan *eventstore.Event, 1)}
	wire := &approvalWire{cards: make(chan string, 8), patches: make(chan string, 8)}
	settings := opssettings.Item{Kind: "feishu", Enabled: true,
		Fields:  map[string]string{"app_id": "cli_demo", "chat_id": "oc_demo", "allowlist": `[{"dag":"example","step":"gate"}]`},
		Secrets: map[string]string{"app_secret": "fake-secret"}}
	if platform != "" {
		settings.Fields["platform"] = platform
		if platform == "lark" {
			delete(settings.Fields, "chat_id")
		} else {
			settings.Fields["chat_id"] = "oc_legacy"
		}
	}
	state, err = opssettings.Commit(state.Revision, "admin", "save", settings)
	require.NoError(t, err)
	var route approvalRoute
	if platform != "" {
		route = setupChannelApproval(t, platform)
	}
	denied := make(chan struct{}, 1)
	start := func() (*bridge.Runtime, bridge.CardSubmit, func()) {
		t.Helper()
		callbacks := make(chan bridge.CardSubmit, 1)
		r, err := bridge.New(bridge.Config{
			AcceptLogin: func(issuer string, grant auth.OIDCApproval) bool {
				ok := srv.acceptApprovalLogin(issuer, grant)
				if !ok {
					select {
					case denied <- struct{}{}:
					default:
					}
				}
				return ok
			},
			LookupEmail: func(_ context.Context, _ opssettings.FeishuSettings, id string) (string, error) {
				if id != "ou_demo" {
					return "", feishu.ErrUnbound
				}
				return "Alice@example.org", nil
			},
			ApprovalScope: route, API: srv.apiV1, Runs: setup.DAGRunRepository, Users: srv.authService,
			StorePath: filepath.Join(dir, "cards.json"), Events: eventstore.New(in), PollInterval: 5 * time.Millisecond,
			Messages: func(string, string, feishu.Domain) feishu.MessageAPI { return wire },
			Connection: func(_, _ string, domain feishu.Domain, submit bridge.CardSubmit) (feishu.LongConnection, error) {
				if platform != "" && string(domain) != platform {
					return nil, fmt.Errorf("unexpected domain")
				}
				callbacks <- submit
				return wire, nil
			}})
		require.NoError(t, err)
		lifetime, cancel := context.WithCancel(ctx)
		done := make(chan struct{})
		go func() { defer close(done); r.Run(lifetime) }()
		stop := func() {
			cancel()
			select {
			case <-done:
			case <-time.After(3 * time.Second):
				t.Fatal("runtime did not stop")
			}
		}
		t.Cleanup(stop)
		require.Eventually(t, func() bool { return r.Status().State == bridge.StateConnected }, 3*time.Second, time.Millisecond)
		return r, <-callbacks, stop
	}
	// Persist waiting attempts directly. There is no runner or worker, so
	// approval can only queue a local continuation.
	park := func(id, action string) feishu.CardEvent {
		t.Helper()
		dag, err := spec.LoadYAML(ctx, []byte(`name: example
steps:
 - name: gate
   run: "echo command-must-not-leak"
   approval:
     prompt: "Charge warning. Demo account, 1 x sample, maximum CNY 1.00."
 - name: finish
   depends: [gate]
   run: "true"
`))
		require.NoError(t, err)
		a, err := setup.DAGRunRepository.CreateAttempt(ctx, dag, time.Now(), id, persis.DAGRunCreateAttemptOptions{})
		require.NoError(t, err)
		require.NoError(t, a.Open(ctx))
		status := ir.InitialStatus(dag)
		status.DAGRunID = id
		status.AttemptID = a.ID()
		status.Status = ir.Waiting
		status.FinishedAt = time.Now().UTC().Format(time.RFC3339)
		status.Nodes[0].Status = ir.NodeWaiting
		status.Nodes[0].StartedAt = status.FinishedAt
		require.NoError(t, a.Write(ctx, status))
		require.NoError(t, a.Close(ctx))
		in.events <- &eventstore.Event{Kind: eventstore.KindDAGRun, Type: eventstore.TypeDAGRunWaiting, Data: map[string]any{"dag_run_status": eventstore.DAGRunStatusSnapshot{Name: "example", DAGRunID: id, AttemptID: a.ID(), Status: ir.Waiting}}}
		require.Eventually(t, func() bool { return in.seen.Load() == id }, 3*time.Second, time.Millisecond)
		require.Len(t, wire.cards, 1)
		body := <-wire.cards
		require.Contains(t, body, "maximum CNY 1.00")
		require.NotContains(t, body, "command-must-not-leak")
		require.NotContains(t, body, "fake-secret")
		var card struct {
			Elements []struct {
				Actions []struct {
					Value   map[string]any
					Confirm map[string]any
				}
			}
		}
		require.NoError(t, json.Unmarshal([]byte(body), &card))
		for _, el := range card.Elements {
			for _, button := range el.Actions {
				if button.Value["action"] == action {
					require.NotEmpty(t, button.Confirm)
					require.Len(t, button.Value, 2)
					return feishu.CardEvent{AppID: "cli_demo", OpenID: "ou_demo", ChatID: "oc_demo", MessageID: fmt.Sprintf("om_%d", wire.sends.Load()), ActionValue: button.Value}
				}
			}
		}
		t.Fatal("missing button")
		return feishu.CardEvent{}
	}
	node := func(id string) *ir.Node {
		t.Helper()
		a, err := setup.DAGRunRepository.FindAttempt(ctx, ir.NewDAGRunRef("example", id))
		require.NoError(t, err)
		s, err := a.ReadStatus(ctx)
		require.NoError(t, err)
		n, err := s.NodeByName("gate")
		require.NoError(t, err)
		return n
	}
	click := func(submit bridge.CardSubmit, e feishu.CardEvent) {
		t.Helper()
		reply, err := submit(ctx, e)
		require.NoError(t, err)
		require.Equal(t, feishu.ReplyToastInfo, reply.ToastType)
		select {
		case patch := <-wire.patches:
			require.NotContains(t, patch, `"button"`)
		case <-time.After(3 * time.Second):
			t.Fatal("missing card update")
		}
	}
	_, submit, stop := start()
	old := park("first", "reject")
	click(submit, old)
	require.Equal(t, user.ID, node("first").RejectedByID)
	stop()
	in.seen.Store("")
	r, submit, _ := start()
	require.Eventually(t, func() bool { return in.seen.Load() == "first" }, 3*time.Second, time.Millisecond)
	require.Equal(t, int32(1), wire.sends.Load())
	// Startup can patch the rejected card when the run reaches its final phase.
	for len(wire.patches) > 0 {
		require.NotContains(t, <-wire.patches, `"button"`)
	}
	next := park("second", "approve")
	require.NotEqual(t, old.ActionValue["reference"], next.ActionValue["reference"])
	click(submit, old)
	require.Equal(t, ir.NodeWaiting, node("second").Status)
	click(submit, next)
	require.Equal(t, user.ID, node("second").ApprovedByID)
	require.Equal(t, int32(2), wire.sends.Load())
	// The stored account still has the old role until the next login.
	pending := park("third", "reject")
	policy.Fields["grants"] = `[{"kind":"user","name":"alice","role":"viewer"}]`
	state, err = opssettings.Commit(state.Revision, "admin", "save", policy)
	require.NoError(t, err)
	_, err = submit(ctx, pending)
	require.NoError(t, err)
	select {
	case <-denied:
	case <-time.After(3 * time.Second):
		t.Fatal("old approval session was not refused")
	}
	require.Equal(t, ir.NodeWaiting, node("third").Status)
	settings.Enabled = false
	_, err = opssettings.Commit(state.Revision, "admin", "save", settings)
	require.NoError(t, err)
	require.Eventually(t, func() bool { return r.Status().State == bridge.StateOff }, 3*time.Second, time.Millisecond)
	_, err = submit(ctx, next)
	require.Error(t, err)
}
