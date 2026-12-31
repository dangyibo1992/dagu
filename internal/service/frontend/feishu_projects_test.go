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

	v1 "github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/audit"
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
	"github.com/dagucloud/dagu/v2/internal/persis/file/projectregistry"
	persiststore "github.com/dagucloud/dagu/v2/internal/persis/store"
	"github.com/dagucloud/dagu/v2/internal/project"
	"github.com/dagucloud/dagu/v2/internal/runtime"
	api "github.com/dagucloud/dagu/v2/internal/service/frontend/api/v1"
	delivery "github.com/dagucloud/dagu/v2/internal/service/notification"
	"github.com/dagucloud/dagu/v2/internal/service/projectaccess"
	"github.com/dagucloud/dagu/v2/internal/spec"
	"github.com/dagucloud/dagu/v2/internal/testutil"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/stretchr/testify/require"
)

type projectMessage struct{ chat, id, body string }

// Feed the monitor only the test's explicit notifications.
func (*approvalInbox) Emit(context.Context, *eventstore.Event) error { return nil }

type projectWire struct {
	approvalWire
	messages    chan projectMessage
	connections atomic.Int32
}

func (w *projectWire) SendCard(_ context.Context, chat, body string) (string, error) {
	id := fmt.Sprintf("om_%d", w.sends.Add(1))
	w.messages <- projectMessage{chat, id, body}
	return id, nil
}

func (m projectMessage) click(t *testing.T) feishu.CardEvent {
	t.Helper()
	var body struct {
		Elements []struct {
			Actions []struct{ Value map[string]any }
		}
	}
	require.NoError(t, json.Unmarshal([]byte(m.body), &body))
	for _, el := range body.Elements {
		for _, action := range el.Actions {
			if action.Value["action"] == "approve" {
				require.Len(t, action.Value, 2)
				return feishu.CardEvent{AppID: "cli_demo", OpenID: "ou_demo", ChatID: m.chat, MessageID: m.id, ActionValue: action.Value}
			}
		}
	}
	t.Fatal("approval missing")
	return feishu.CardEvent{}
}

// Project stores deliberately share every run coordinate, including attempt
// ID and timestamp. Only the registered project selects the target.
func TestFeishuProjectIsolation(t *testing.T) {
	ctx := t.Context()
	cfg := newServeConfig()
	setup := feishuServerSetup(t, cfg)
	cfg.ProjectsEnabled = true
	cfg.Server.Permissions = map[config.Permission]bool{config.PermissionRunDAGs: true}
	cfg.Queues.Enabled = true
	cfg.Queues.Config = []config.QueueConfig{{Name: "example", MaxActiveRuns: 1}}
	reg := projectregistry.New(t.TempDir())
	_, err := reg.EnsureDefault(ctx)
	require.NoError(t, err)
	projects := map[string]project.Project{}
	inboxes := map[string]*approvalInbox{}
	storage := map[string]*persisfile.ProjectStores{}
	apis := map[string]*api.API{}
	now := time.Now().UTC()
	ref := ir.NewDAGRunRef("example", "same-run")
	dag, err := spec.LoadYAML(ctx, []byte("name: example\nsteps:\n - name: gate\n   run: echo withheld\n   approval:\n     prompt: Approve a change\n - name: finish\n   depends: [gate]\n   run: 'true'\n"))
	require.NoError(t, err)
	for _, name := range []string{"alpha", "beta", "off"} {
		p, err := reg.Create(ctx, project.CreateInput{Name: name})
		require.NoError(t, err)
		projects[name] = p
		local := *cfg
		dir := t.TempDir()
		local.Paths.DataDir = dir
		local.Paths.DAGRunsDir = filepath.Join(dir, "dag-runs")
		local.Paths.QueueDir = filepath.Join(dir, "queue")
		local.Paths.ProcDir = filepath.Join(dir, "proc")
		runs := persisfile.NewDAGRunRepository(&local)
		procs := persisfile.NewProcRepository(&local)
		queue := persiststore.NewQueueStore(persisfile.NewBackend(local.Paths).Collection(persis.CollectionQueue))
		dags := testutil.NewFileDAGRepository(t.TempDir(), filedag.WithSkipExamples(true))
		storage[p.ID] = &persisfile.ProjectStores{DAGRunRepository: runs}
		inboxes[name] = &approvalInbox{events: make(chan *eventstore.Event, 4)}
		svc := delivery.New(newNotificationStores(t, nil).Notification, nil, delivery.WithProjectsEnabled(true), delivery.WithProject(p.Name), delivery.WithProjectID(p.ID))
		apis[p.ID] = api.New(dags, runs, queue, procs, runtime.NewManager(runs, procs, &local), &local, nil, nil, prometheus.NewRegistry(), nil,
			api.WithEventService(eventstore.New(inboxes[name])), api.WithNotificationService(svc), api.WithAuthService(setup.Stores.AuthService), api.WithProjectAccess(projectaccess.New(reg)))
		a, err := runs.CreateAttempt(ctx, dag, now, ref.ID, persis.DAGRunCreateAttemptOptions{AttemptID: "shared01"})
		require.NoError(t, err)
		require.NoError(t, a.Open(ctx))
		s := ir.InitialStatus(dag)
		s.Status, s.DAGRunID, s.AttemptID = ir.Waiting, ref.ID, a.ID()
		s.FinishedAt = now.Format(time.RFC3339)
		s.Nodes[0].Status, s.Nodes[0].StartedAt = ir.NodeWaiting, s.FinishedAt
		s.ProfileName = "production"
		require.NoError(t, a.Write(ctx, s))
		require.NoError(t, a.Close(ctx))
	}
	cache := persisfile.NewProjectStoreCache(reg, &persisfile.ProjectStores{}, func(_ context.Context, p project.Project) (*persisfile.ProjectStores, error) {
		return storage[p.ID], nil
	}, nil)
	require.NoError(t, cache.Refresh(ctx))
	srv := &Server{approvalProjects: reg, projectAPIs: &projectAPIs{
		ctx: ctx, stores: cache, apis: map[projectAPIKey]projectAPI{}, forgets: map[string]int{},
		build: func(p project.Project, _ *persisfile.ProjectStores, _ bool) (*api.API, error) { return apis[p.ID], nil },
	}}
	user := &auth.User{
		ID: "operator", Username: "alice", AuthProvider: auth.AuthProviderOIDC,
		OIDCIssuer: "https://issuer.example", OIDCSubject: "alice",
		OIDCApproval: auth.OIDCApproval{Email: "alice@example.org", ExpiresAt: time.Now().Add(time.Hour).Unix()},
		Role:         auth.RoleViewer, WorkspaceAccess: &auth.WorkspaceAccess{},
		ProjectGrants: []auth.ProjectGrant{
			{ProjectID: projects["alpha"].ID, Role: auth.RoleOperator},
			{ProjectID: projects["beta"].ID, Role: auth.RoleOperator},
		}}
	require.NoError(t, setup.Stores.UserStore.Create(ctx, user))
	settings := opssettings.FeishuSettings{Platform: "feishu", AppID: "cli_demo", ChatID: "oc_default", AppSecret: "fake-secret"}
	for _, name := range []string{"alpha", "beta"} {
		settings.Routes = append(settings.Routes, opssettings.FeishuRoute{Project: name, ProjectID: projects[name].ID, DAG: ref.Name, Step: "gate", ChatID: "oc_" + name})
	}
	dir := t.TempDir()
	storePath := filepath.Join(dir, "cards.json")
	wire := &projectWire{messages: make(chan projectMessage, 8)}
	wire.patches = make(chan string, 12)
	rootInbox := &approvalInbox{events: make(chan *eventstore.Event, 1)}
	start := func() (bridge.CardSubmit, func()) {
		callback := make(chan bridge.CardSubmit, 1)
		r, err := bridge.New(bridge.Config{
			AcceptLogin: func(issuer string, grant auth.OIDCApproval) bool { return issuer == "https://issuer.example" },
			LookupEmail: func(_ context.Context, _ opssettings.FeishuSettings, id string) (string, error) {
				if id != "ou_demo" {
					return "", feishu.ErrUnbound
				}
				return "Alice@example.org", nil
			},
			Project: srv.feishuProject, API: apis[projects["off"].ID], Runs: setup.DAGRunRepository, Users: setup.Stores.AuthService,
			StorePath: storePath, Events: eventstore.New(rootInbox), PollInterval: 5 * time.Millisecond,
			Settings: func() (opssettings.FeishuSettings, error) { return settings, nil }, PublicURL: func() string { return "https://dagu.example" },
			Messages: func(string, string, feishu.Domain) feishu.MessageAPI { return wire },
			Connection: func(_, _ string, _ feishu.Domain, submit bridge.CardSubmit) (feishu.LongConnection, error) {
				wire.connections.Add(1)
				callback <- submit
				return wire, nil
			},
		})
		require.NoError(t, err)
		life, cancel := context.WithCancel(ctx)
		done := make(chan struct{})
		go func() { defer close(done); r.Run(life) }()
		stop := func() {
			cancel()
			select {
			case <-done:
			case <-time.After(5 * time.Second):
				t.Fatal("receiver blocked")
			}
		}
		t.Cleanup(stop)
		select {
		case cb := <-callback:
			return cb, stop
		case <-time.After(5 * time.Second):
			t.Fatal("missing receiver")
		}
		return nil, nil
	}
	emit := func(in *approvalInbox) {
		in.events <- &eventstore.Event{Kind: eventstore.KindDAGRun, Type: eventstore.TypeDAGRunWaiting, Data: map[string]any{"dag_run_status": eventstore.DAGRunStatusSnapshot{Name: ref.Name, DAGRunID: ref.ID, AttemptID: "shared01", Status: ir.Waiting}}}
	}
	read := func(name string) *ir.DAGRunStatus {
		a, err := storage[projects[name].ID].DAGRunRepository.FindAttempt(ctx, ref)
		require.NoError(t, err)
		s, err := a.ReadStatusUncached(ctx)
		require.NoError(t, err)
		return s
	}
	_, stop := start()
	for _, in := range inboxes {
		emit(in)
	}
	emit(rootInbox)
	require.Eventually(t, func() bool {
		return inboxes["alpha"].seen.Load() == ref.ID && inboxes["beta"].seen.Load() == ref.ID && rootInbox.seen.Load() == ref.ID
	}, 5*time.Second, 10*time.Millisecond)
	stop()
	require.Equal(t, int32(1), wire.connections.Load())
	require.Nil(t, inboxes["off"].seen.Load())
	require.Len(t, wire.messages, 2)
	clicks := map[string]feishu.CardEvent{}
	for len(wire.messages) > 0 {
		msg := <-wire.messages
		name := strings.TrimPrefix(msg.chat, "oc_")
		require.Contains(t, []string{"alpha", "beta"}, name)
		require.Contains(t, msg.body, "?project="+name)
		require.Contains(t, msg.body, "production")
		require.Contains(t, msg.body, "Git commit: unavailable")
		require.Contains(t, msg.body, "sha256:")
		require.NotContains(t, msg.body, "withheld")
		clicks[name] = msg.click(t)
	}
	require.Len(t, clicks, 2)
	require.NotEqual(t, clicks["alpha"].ActionValue["reference"], clicks["beta"].ActionValue["reference"])
	for _, in := range inboxes {
		in.seen.Store("")
	}
	submit, stop := start()
	require.Eventually(t, func() bool { return inboxes["alpha"].seen.Load() == ref.ID && inboxes["beta"].seen.Load() == ref.ID }, 5*time.Second, 10*time.Millisecond)
	require.Empty(t, wire.messages)
	// The card survives the restart, but a revoked grant does not.
	user.ProjectGrants = user.ProjectGrants[:1]
	require.NoError(t, setup.Stores.UserStore.Update(ctx, user))
	click := func(e feishu.CardEvent) {
		reply, err := submit(ctx, e)
		require.NoError(t, err)
		require.Equal(t, feishu.ReplyToastInfo, reply.ToastType)
	}
	forged := clicks["alpha"]
	forged.MessageID, forged.ChatID = clicks["beta"].MessageID, clicks["beta"].ChatID
	click(forged)
	click(clicks["beta"])
	require.Never(t, func() bool { return len(wire.patches) > 0 }, 200*time.Millisecond, 10*time.Millisecond)
	require.Equal(t, ir.NodeWaiting, read("alpha").Nodes[0].Status)
	require.Equal(t, ir.NodeWaiting, read("beta").Nodes[0].Status)
	click(clicks["alpha"])
	require.Eventually(t, func() bool { return len(wire.patches) == 1 }, 5*time.Second, time.Millisecond)
	result := <-wire.patches
	require.Contains(t, result, "Approved")
	require.Contains(t, result, "?project=alpha")
	require.Contains(t, result, "production")
	require.Equal(t, user.ID, read("alpha").Nodes[0].ApprovedByID)
	click(clicks["alpha"])
	require.Eventually(t, func() bool { return len(wire.patches) == 1 }, 5*time.Second, time.Millisecond)
	<-wire.patches
	p := projects["beta"]
	user.ProjectGrants = []auth.ProjectGrant{{ProjectID: p.ID, Role: auth.RoleOperator}}
	require.NoError(t, setup.Stores.UserStore.Update(ctx, user))
	click(clicks["alpha"])
	require.Never(t, func() bool { return len(wire.patches) > 0 }, 200*time.Millisecond, 10*time.Millisecond)
	apiCtx, err := apis[p.ID].TrustedProjectUserContext(ctx, user.ID, audit.SourceContext{}, p.Name, p.ID)
	require.NoError(t, err)
	_, err = apis[p.ID].RejectDAGRunStep(apiCtx, v1.RejectDAGRunStepRequestObject{Name: ref.Name, DagRunId: ref.ID, StepName: "gate"})
	require.NoError(t, err)
	require.Equal(t, user.ID, read("beta").Nodes[0].RejectedByID)
	click(clicks["beta"])
	require.Eventually(t, func() bool { return len(wire.patches) == 1 }, 5*time.Second, time.Millisecond)
	require.Contains(t, <-wire.patches, "Had no effect")
	require.Equal(t, ir.NodeRejected, read("beta").Nodes[0].Status)
	require.Equal(t, ir.NodeWaiting, read("off").Nodes[0].Status)
	stop()
	data, err := os.ReadFile(storePath)
	require.NoError(t, err)
	require.NotContains(t, string(data), "fake-secret")
	require.NotContains(t, string(data), "withheld")
	require.Contains(t, string(data), p.ID)
	_, err = reg.SetDeleting(ctx, p.ID, true)
	require.NoError(t, err)
	_, err = srv.feishuProject(ctx, p.Name, p.ID)
	require.Error(t, err)
}
