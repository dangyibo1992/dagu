// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package dagu

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"testing"
	"time"

	api "github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/audit"
	"github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/feishu"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	"github.com/dagucloud/dagu/v2/internal/persis"
	persisfile "github.com/dagucloud/dagu/v2/internal/persis/file"
	fileaudit "github.com/dagucloud/dagu/v2/internal/persis/file/audit"
	filedag "github.com/dagucloud/dagu/v2/internal/persis/file/dag"
	persiststore "github.com/dagucloud/dagu/v2/internal/persis/store"
	"github.com/dagucloud/dagu/v2/internal/project"
	"github.com/dagucloud/dagu/v2/internal/runtime"
	frontendapi "github.com/dagucloud/dagu/v2/internal/service/frontend/api/v1"
	"github.com/dagucloud/dagu/v2/internal/service/projectaccess"
	"github.com/dagucloud/dagu/v2/internal/spec"
	"github.com/dagucloud/dagu/v2/internal/testutil"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// The workflow the tests park a run of: a plain approval, an approval that
// needs input, a human task, and a step the plain approval unblocks.
const (
	fixtureDAGName  = "payments"
	fixtureDAGRunID = "run-1"
	fixtureSpec     = `name: payments
steps:
  - name: charge
    id: charge
    run: "true"
    approval:
      prompt: Approve the charge of 100 CNY
  - name: refund
    id: refund
    run: "true"
    approval:
      prompt: Approve the refund
      input: [ticket]
      required: [ticket]
  - name: review
    id: review
    action: human.task
    with:
      prompt: Review the payment
  - name: ship
    id: ship
    depends: [charge]
    run: "true"
`
	fixtureOpenID = "ou-bob"
	fixtureBob    = "u-bob"
)

// stubAuth answers GetUser from a map the test sets up. Every other auth
// operation is unavailable, as on a server that only stores users.
type stubAuth struct {
	frontendapi.AuthService
	users map[string]*auth.User
}

func (s stubAuth) ListUsers(context.Context) ([]*auth.User, error) {
	var users []*auth.User
	for _, user := range s.users {
		users = append(users, user)
	}
	return users, nil
}

func (s stubAuth) GetUser(_ context.Context, id string) (*auth.User, error) {
	user, ok := s.users[id]
	if !ok {
		return nil, errors.New("no such user")
	}
	return user, nil
}

// fixture serves the real Dagu API over file stores holding one run parked
// at its waits, the way a run waits in production. The run is written
// directly, so no process runs; a queue for the workflow makes a resume
// enqueue instead of launching one.
type fixture struct {
	t        *testing.T
	cfg      *config.Config
	api      *frontendapi.API
	runs     *persis.DAGRunRepository
	auth     stubAuth
	attempt  string
	source   *Source
	decider  *Decider
	settings opssettings.FeishuSettings
}

func newFixture(t *testing.T) *fixture {
	t.Helper()

	ctx := context.Background()
	dataDir := t.TempDir()
	cfg := &config.Config{}
	cfg.Paths.DataDir = dataDir
	cfg.Paths.DAGRunsDir = dataDir + "/dag-runs"
	cfg.Paths.ProcDir = dataDir + "/proc"
	cfg.Paths.QueueDir = dataDir + "/queue"
	cfg.Server.Permissions = map[config.Permission]bool{config.PermissionRunDAGs: true}
	cfg.Queues.Enabled = true
	cfg.Queues.Config = []config.QueueConfig{{Name: fixtureDAGName, MaxActiveRuns: 1}}

	f := &fixture{
		t:   t,
		cfg: cfg,
		auth: stubAuth{users: map[string]*auth.User{
			fixtureBob: {
				ID: fixtureBob, Username: "bob@example.org", AuthProvider: auth.AuthProviderOIDC, Role: auth.RoleOperator,
				OIDCIssuer: "https://issuer.example", OIDCSubject: "bob",
				OIDCApproval: auth.OIDCApproval{Email: "bob@example.org", ExpiresAt: time.Now().Add(time.Hour).Unix()},
			},
			"u-alice":  {ID: "u-alice", Username: "alice", Role: auth.RoleOperator},
			"u-viewer": {ID: "u-viewer", Username: "vera", Role: auth.RoleViewer},
			"u-off":    {ID: "u-off", Username: "off", Role: auth.RoleOperator, IsDisabled: true},
		}},
		settings: opssettings.FeishuSettings{
			AppID: "cli-a", ChatID: "oc-chat",
			Routes: []opssettings.FeishuRoute{{DAG: fixtureDAGName, Step: "charge"}},
		},
	}
	f.runs = persisfile.NewDAGRunRepository(cfg)
	f.api = f.newAPI(cfg, true)

	dag, err := spec.LoadYAML(ctx, []byte(fixtureSpec))
	require.NoError(t, err)
	attempt, err := f.runs.CreateAttempt(ctx, dag, time.Now(), fixtureDAGRunID, persis.DAGRunCreateAttemptOptions{})
	require.NoError(t, err)
	require.NoError(t, attempt.Open(ctx))
	status := ir.InitialStatus(dag)
	status.DAGRunID = fixtureDAGRunID
	status.AttemptID = attempt.ID()
	status.Status = ir.Waiting
	status.FinishedAt = time.Now().UTC().Format(time.RFC3339)
	for _, node := range status.Nodes {
		switch node.Step.Name {
		case "charge", "refund", "review":
			node.Status = ir.NodeWaiting
			node.StartedAt = time.Now().UTC().Format(time.RFC3339)
		}
	}
	require.NoError(t, attempt.Write(ctx, status))
	require.NoError(t, attempt.Close(ctx))
	f.attempt = attempt.ID()

	f.source = &Source{AcceptLogin: func(issuer string, grant auth.OIDCApproval) bool { return issuer == "https://issuer.example" }, LookupEmail: func(_ context.Context, _ opssettings.FeishuSettings, openID string) (string, error) {
		if openID != fixtureOpenID {
			return "", feishu.ErrUnbound
		}
		return "Bob@Example.org", nil
	}, Runs: f.runs, Users: f.auth, API: f.api, Settings: func() (opssettings.FeishuSettings, error) { return f.settings, nil }}
	f.decider = &Decider{API: f.api}
	return f
}

// newAPI builds the API over the fixture's stores under cfg, with the
// stored users when withAuth is set.
func (f *fixture) newAPI(cfg *config.Config, withAuth bool, opts ...frontendapi.APIOption) *frontendapi.API {
	procs := persisfile.NewProcRepository(cfg)
	queueStore := persiststore.NewQueueStore(persisfile.NewBackend(cfg.Paths).Collection(persis.CollectionQueue))
	dags := testutil.NewFileDAGRepository(f.t.TempDir(), filedag.WithSkipExamples(true))
	if withAuth {
		opts = append(opts, frontendapi.WithAuthService(f.auth))
	}
	return frontendapi.New(dags, f.runs, queueStore, procs, runtime.NewManager(f.runs, procs, cfg), cfg, nil, nil,
		prometheus.NewRegistry(), nil, opts...)
}

func (f *fixture) ref() ir.DAGRunRef { return ir.NewDAGRunRef(fixtureDAGName, fixtureDAGRunID) }

// target is the approval gate of step in the fixture run.
func (f *fixture) target(step string) feishu.Target {
	return feishu.Target{DAGName: fixtureDAGName, RunID: fixtureDAGRunID, AttemptID: f.attempt, StepName: step}
}

func (f *fixture) waits() []Wait {
	_, waits, err := f.source.Waits(context.Background(), f.ref())
	require.NoError(f.t, err)
	return waits
}

func (f *fixture) wait(step string) Wait {
	f.t.Helper()
	for _, w := range f.waits() {
		if w.Instance.Target.StepName == step {
			return w
		}
	}
	f.t.Fatalf("step %s does not wait", step)
	return Wait{}
}

func (f *fixture) node(step string) *ir.Node {
	f.t.Helper()
	attempt, err := f.runs.FindAttempt(context.Background(), f.ref())
	require.NoError(f.t, err)
	status, err := attempt.ReadStatus(context.Background())
	require.NoError(f.t, err)
	node, err := status.NodeByName(step)
	require.NoError(f.t, err)
	return node
}

func (f *fixture) decide(decider *Decider, w Wait, action feishu.Action, userID string) (feishu.Phase, error) {
	return decider.Decide(context.Background(), w.Instance, action, feishu.Actor{UserID: userID, OpenID: fixtureOpenID})
}

func approveRequest(target feishu.Target) api.ApproveDAGRunStepRequestObject {
	return api.ApproveDAGRunStepRequestObject{
		Name: api.DAGName(target.DAGName), DagRunId: api.DAGRunId(target.RunID),
		StepName: api.StepName(target.StepName), Body: &api.ApproveStepRequest{},
	}
}

func TestSourceListsTheWaitsACardCanDecide(t *testing.T) {
	f := newFixture(t)
	waits := f.waits()
	require.Len(t, waits, 3)

	charge := f.wait("charge")
	assert.Empty(t, charge.WebOnly)
	assert.Equal(t, "Approve the charge of 100 CNY", charge.Prompt)
	assert.Equal(t, f.target("charge"), charge.Instance.Target)
	require.NotEmpty(t, charge.Instance.ID)

	// An approval that needs input and a human task go to the web UI,
	// each with the prompt its author wrote.
	refund, review := f.wait("refund"), f.wait("review")
	assert.Equal(t, webOnlyInput, refund.WebOnly)
	assert.Equal(t, "Approve the refund", refund.Prompt)
	assert.Equal(t, webOnlyHumanTask, review.WebOnly)
	assert.Equal(t, "Review the payment", review.Prompt)
	assert.NotEqual(t, charge.Instance.ID, refund.Instance.ID)

	// Only the plain approval is a wait a card may decide. A run that does
	// not wait, a step that is not an approval, and an earlier attempt are
	// not.
	current, err := f.source.Current(context.Background(), f.target("charge"))
	require.NoError(t, err)
	assert.Equal(t, charge.Instance, current)
	for _, target := range []feishu.Target{
		f.target("refund"),
		f.target("review"),
		f.target("ship"),
		{DAGName: fixtureDAGName, RunID: fixtureDAGRunID, AttemptID: "earlier-attempt", StepName: "charge"},
		{DAGName: fixtureDAGName, RunID: "no-such-run", AttemptID: f.attempt, StepName: "charge"},
	} {
		_, err := f.source.Current(context.Background(), target)
		assert.ErrorIs(t, err, feishu.ErrNotWaiting, target)
	}
}

// The web UI decides the plain approval first: its wait is over, the run
// resumed, and nothing a card may decide waits on it any more.
func TestSourceSeesTheWebDecision(t *testing.T) {
	f := newFixture(t)
	ctx, err := f.api.TrustedUserContext(context.Background(), "u-alice", feishuSource)
	require.NoError(t, err)
	_, err = f.api.ApproveDAGRunStep(ctx, approveRequest(f.target("charge")))
	require.NoError(t, err)

	_, err = f.source.Current(context.Background(), f.target("charge"))
	assert.ErrorIs(t, err, feishu.ErrNotWaiting)
	assert.Empty(t, f.waits())
}

func TestWaitingIDChangesWithEachNewWait(t *testing.T) {
	f := newFixture(t)
	first := f.wait("charge").Instance.ID
	assert.Equal(t, first, f.wait("charge").Instance.ID, "the same run read again is the same wait")

	// A push-back makes the step wait again as a new wait, as does a new
	// attempt of the run; a card for the first never decides the next.
	attempt, err := f.runs.FindAttempt(context.Background(), f.ref())
	require.NoError(t, err)
	status, err := attempt.ReadStatusUncached(context.Background())
	require.NoError(t, err)
	node, err := status.NodeByName("charge")
	require.NoError(t, err)
	node.ApprovalIteration++
	assert.NotEqual(t, first, waitingID(status, node))
	status.AttemptID = "attempt-2"
	assert.NotEqual(t, first, waitingID(status, node))
}

func TestUsernameIsNotApprovalIdentity(t *testing.T) {
	f := newFixture(t)
	bob := f.auth.users[fixtureBob]
	bob.OIDCApproval = auth.OIDCApproval{}
	_, err := f.source.User(t.Context(), bob.Username)
	require.ErrorIs(t, err, feishu.ErrUnbound)
	bob.OIDCApproval = auth.OIDCApproval{Email: "new@example.org", ExpiresAt: time.Now().Add(time.Hour).Unix()}
	_, err = f.source.User(t.Context(), bob.Username)
	require.ErrorIs(t, err, feishu.ErrUnbound)
	id, err := f.source.User(t.Context(), "NEW@example.org")
	require.NoError(t, err)
	require.Equal(t, fixtureBob, id)
	bob.OIDCApproval.ExpiresAt = time.Now().Unix()
	_, err = f.source.User(t.Context(), bob.OIDCApproval.Email)
	require.ErrorIs(t, err, feishu.ErrUnbound)
}

func TestSourceBindsIdentitiesAndRights(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()

	identity := feishu.Identity{ChatID: "oc-chat", AppID: "cli-a", OpenID: fixtureOpenID}
	email, err := f.source.Email(ctx, identity)
	require.NoError(t, err)
	userID, err := f.source.User(ctx, email)
	require.NoError(t, err)
	assert.Equal(t, fixtureBob, userID)

	// Only the configured app and recipient may resolve an operator.
	for _, id := range []feishu.Identity{
		{AppID: "cli-a", ChatID: "oc-old", OpenID: fixtureOpenID},
		{ChatID: "oc-chat", AppID: "cli-a", OpenID: "ou-stranger"},
		{ChatID: "oc-chat", AppID: "cli-other", OpenID: fixtureOpenID},
	} {
		_, err := f.source.Email(ctx, id)
		assert.ErrorIs(t, err, feishu.ErrUnbound, id)
	}

	// The bound user may decide the allowed step now.
	allowed, err := f.source.CanDecide(ctx, fixtureBob, f.target("charge"))
	require.NoError(t, err)
	assert.True(t, allowed)

	// A step or a workflow outside the allowlist and a run that is gone
	// are refused.
	for _, target := range []feishu.Target{
		f.target("refund"),
		{DAGName: "refund", RunID: fixtureDAGRunID, AttemptID: f.attempt, StepName: "charge"},
		{DAGName: fixtureDAGName, RunID: "no-such-run", AttemptID: f.attempt, StepName: "charge"},
	} {
		allowed, err := f.source.CanDecide(ctx, fixtureBob, target)
		require.NoError(t, err)
		assert.False(t, allowed, target)
	}
	// So is a user who is missing, disabled, or may not run DAGs.
	for _, userID := range []string{"u-viewer", "u-off", "u-nobody"} {
		allowed, err := f.source.CanDecide(ctx, userID, f.target("charge"))
		require.NoError(t, err)
		assert.False(t, allowed, userID)
	}

	for _, invalid := range []string{"", "bob", "alice", "bob@other.org", "Bob <bob@example.org>"} {
		_, err := f.source.User(ctx, invalid)
		require.ErrorIs(t, err, feishu.ErrUnbound)
	}
	bob := f.auth.users[fixtureBob]
	bob.IsDisabled = true
	_, err = f.source.User(ctx, email)
	require.ErrorIs(t, err, feishu.ErrUnbound)
	bob.IsDisabled = false
	bob.AuthProvider = auth.AuthProviderBuiltin
	_, err = f.source.User(ctx, email)
	require.ErrorIs(t, err, feishu.ErrUnbound)
	bob.AuthProvider = auth.AuthProviderOIDC
	duplicate := *bob
	duplicate.ID, duplicate.OIDCSubject = "duplicate", "another"
	duplicate.OIDCApproval.Email = "BOB@example.org"
	f.auth.users[duplicate.ID] = &duplicate
	_, err = f.source.User(ctx, email)
	require.ErrorIs(t, err, feishu.ErrUnbound)
	// An expired record must not permanently reserve a reassigned mailbox.
	duplicate.OIDCApproval.ExpiresAt = time.Now().Unix()
	id, err := f.source.User(ctx, email)
	require.NoError(t, err)
	require.Equal(t, fixtureBob, id)
	f.settings.Routes = nil
	allowed, err = f.source.CanDecide(ctx, fixtureBob, f.target("charge"))
	require.NoError(t, err)
	assert.False(t, allowed)
}

func TestDeciderApprovesAsTheBoundUser(t *testing.T) {
	f := newFixture(t)

	// The bound operator approves: the decision goes through the step
	// approval handler, which records it as that user and resumes the run.
	phase, err := f.decide(f.decider, f.wait("charge"), feishu.ActionApprove, fixtureBob)
	require.NoError(t, err)
	assert.Equal(t, feishu.PhaseResuming, phase)
	node := f.node("charge")
	assert.Equal(t, ir.NodeSucceeded, node.Status)
	assert.Equal(t, "bob@example.org", node.ApprovedBy)
	assert.Equal(t, fixtureBob, node.ApprovedByID)
	_, err = f.source.Current(context.Background(), f.target("charge"))
	assert.ErrorIs(t, err, feishu.ErrNotWaiting)
}

type cardProjects struct{ project.Registry }

func (cardProjects) Get(_ context.Context, name string) (project.Project, error) {
	if name != project.DefaultName {
		return project.Project{}, project.ErrNotFound
	}
	return project.Project{ID: "default-id", Name: project.DefaultName}, nil
}

func TestCardRechecksProjectGrant(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	f.cfg.ProjectsEnabled = true
	logs, err := fileaudit.New(t.TempDir(), 0)
	require.NoError(t, err)
	defer logs.Close()
	f.api = f.newAPI(f.cfg, true, frontendapi.WithProjectAccess(projectaccess.New(cardProjects{})), frontendapi.WithAuditService(audit.New(logs)))
	f.source.API, f.decider.API = f.api, f.api
	user := f.auth.users[fixtureBob]
	user.Role = auth.RoleViewer
	user.WorkspaceAccess = &auth.WorkspaceAccess{}
	user.ProjectGrants = []auth.ProjectGrant{{ProjectID: "default-id", Role: auth.RoleOperator}}
	wait := f.wait("charge")
	allowed, err := f.source.CanDecide(ctx, user.ID, wait.Instance.Target)
	require.NoError(t, err)
	require.True(t, allowed)

	// A grant in a different project cannot replace the default grant
	// revoked between checking the click and invoking the handler.
	user.ProjectGrants[0].ProjectID = "other-id"
	allowed, err = f.source.CanDecide(ctx, user.ID, wait.Instance.Target)
	require.NoError(t, err)
	require.False(t, allowed)
	for _, action := range []feishu.Action{feishu.ActionApprove, feishu.ActionReject} {
		_, err := f.decide(f.decider, wait, action, user.ID)
		require.ErrorIs(t, err, feishu.ErrRefused)
	}
	require.Equal(t, ir.NodeWaiting, f.node("charge").Status)
	user.ProjectGrants[0].ProjectID = "default-id"
	_, err = f.decide(f.decider, wait, feishu.ActionApprove, user.ID)
	require.NoError(t, err)
	assert.Equal(t, user.ID, f.node("charge").ApprovedByID)

	result, err := logs.Query(ctx, audit.QueryFilter{Result: "succeeded"})
	require.NoError(t, err)
	require.Len(t, result.Entries, 2)
	assert.ElementsMatch(t, []string{"dag_step_approve", "dag_step_resume"}, []string{result.Entries[0].Action, result.Entries[1].Action})
	for _, entry := range result.Entries {
		assert.Equal(t, "feishu", entry.Source)
		assert.Equal(t, "feishu_card", entry.Surface)
		assert.Equal(t, "default-id", entry.ProjectID)
		assert.Equal(t, fixtureBob, entry.UserID)
		assert.NotEmpty(t, entry.CorrelationID)
		assert.Equal(t, result.Entries[0].CorrelationID, entry.CorrelationID)
		assert.NotContains(t, entry.Details, fixtureOpenID)
	}
}

func TestCardRetriesDirectoryFailure(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	store, err := feishu.NewFileStore(filepath.Join(t.TempDir(), "cards.json"))
	require.NoError(t, err)
	service, err := feishu.NewDecisionService(feishu.Config{
		Store: store, Approvals: f.source, Directory: f.source, Permissions: f.source, Decider: f.decider,
	})
	require.NoError(t, err)
	scope := feishu.DefaultScope(f.settings.AppID, f.settings.ChatID, "")
	card, err := service.Issue(ctx, scope, f.wait("charge").Instance, 0)
	require.NoError(t, err)
	require.NoError(t, store.MarkSent(ctx, card.Reference, "msg"))
	click := feishu.Callback{Card: card, Action: feishu.ActionApprove, Identity: feishu.Identity{
		AppID: scope.AppID, ChatID: scope.ChatID, OpenID: fixtureOpenID, MessageID: "msg",
	}}
	calls := 0
	f.source.LookupEmail = func(_ context.Context, _ opssettings.FeishuSettings, openID string) (string, error) {
		calls++
		require.Equal(t, fixtureOpenID, openID)
		if calls == 1 {
			return "", errors.New("contact lookup failed")
		}
		return "bob@example.org", nil
	}
	res, err := service.HandleAction(ctx, click)
	require.NoError(t, err)
	require.Equal(t, feishu.StatusDenied, res.Status)
	require.Equal(t, ir.NodeWaiting, f.node("charge").Status)
	res, err = service.HandleAction(ctx, click)
	require.NoError(t, err)
	require.Equal(t, feishu.StatusDecided, res.Status)
	require.Equal(t, fixtureBob, f.node("charge").ApprovedByID)
	require.Equal(t, 2, calls)
}

func TestCardRechecksLoginUnderDecisionLock(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	store, err := feishu.NewFileStore(filepath.Join(t.TempDir(), "cards.json"))
	require.NoError(t, err)
	checks := 0
	f.source.AcceptLogin = func(_ string, _ auth.OIDCApproval) bool {
		checks++
		return checks == 1
	}
	svc, err := feishu.NewDecisionService(feishu.Config{Store: store, Approvals: f.source, Directory: f.source, Permissions: f.source, Decider: f.decider})
	require.NoError(t, err)
	scope := feishu.DefaultScope(f.settings.AppID, f.settings.ChatID, "")
	card, err := svc.Issue(ctx, scope, f.wait("charge").Instance, 0)
	require.NoError(t, err)
	require.NoError(t, store.MarkSent(ctx, card.Reference, "msg"))
	res, err := svc.HandleAction(ctx, feishu.Callback{Card: card, Action: feishu.ActionApprove, Identity: feishu.Identity{
		AppID: scope.AppID, ChatID: scope.ChatID, OpenID: fixtureOpenID, MessageID: "msg",
	}})
	require.NoError(t, err)
	require.Equal(t, 2, checks)
	require.Equal(t, feishu.StatusSuperseded, res.Status)
	require.Equal(t, ir.NodeWaiting, f.node("charge").Status)
}

func TestCardRechecksRouteUnderDecisionLock(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	store, err := feishu.NewFileStore(filepath.Join(t.TempDir(), "cards.json"))
	require.NoError(t, err)
	checks := 0
	service, err := feishu.NewDecisionService(feishu.Config{
		Store: store, Approvals: f.source, Directory: f.source, Permissions: f.source, Decider: f.decider,
		Active: func(context.Context, feishu.Binding) bool {
			checks++
			return checks == 1
		},
	})
	require.NoError(t, err)
	scope := feishu.DefaultScope(f.settings.AppID, f.settings.ChatID, "")
	card, err := service.Issue(ctx, scope, f.wait("charge").Instance, 0)
	require.NoError(t, err)
	require.NoError(t, store.MarkSent(ctx, card.Reference, "msg"))
	res, err := service.HandleAction(ctx, feishu.Callback{Card: card, Action: feishu.ActionApprove, Identity: feishu.Identity{
		AppID: scope.AppID, ChatID: scope.ChatID, OpenID: fixtureOpenID, MessageID: "msg",
	}})
	require.NoError(t, err)
	require.Equal(t, 2, checks)
	require.Equal(t, feishu.StatusSuperseded, res.Status)
	require.Equal(t, ir.NodeWaiting, f.node("charge").Status)
}

func TestCardDeniesMissingProjectRegistry(t *testing.T) {
	f := newFixture(t)
	f.cfg.ProjectsEnabled = true
	_, err := f.decide(f.decider, f.wait("charge"), feishu.ActionReject, fixtureBob)
	require.ErrorIs(t, err, feishu.ErrRefused)
	require.Equal(t, ir.NodeWaiting, f.node("charge").Status)
}

func TestPreviousCardAfterRestart(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "cards.json")
	scope := feishu.Scope{AppID: f.settings.AppID, ChatID: f.settings.ChatID}
	open := func() (*feishu.DecisionService, feishu.Store) {
		store, err := feishu.NewFileStore(path)
		require.NoError(t, err)
		service, err := feishu.NewDecisionService(feishu.Config{
			Store: store, Approvals: f.source, Directory: f.source, Permissions: f.source, Decider: f.decider,
		})
		require.NoError(t, err)
		return service, store
	}
	issue := func(service *feishu.DecisionService, store feishu.Store, msg string) feishu.Callback {
		card, err := service.Issue(ctx, scope, f.wait("charge").Instance, 0)
		require.NoError(t, err)
		require.NoError(t, store.MarkSent(ctx, card.Reference, msg))
		return feishu.Callback{Card: card, Action: feishu.ActionApprove, Identity: feishu.Identity{
			AppID: scope.AppID, ChatID: scope.ChatID, OpenID: fixtureOpenID, MessageID: msg,
		}}
	}
	service, store := open()
	previous := issue(service, store, "previous")
	f.pushBack(t, "charge")
	service, store = open()
	current := issue(service, store, "current")
	require.NotEqual(t, previous.Card, current.Card)
	res, err := service.HandleAction(ctx, previous)
	require.NoError(t, err)
	require.Equal(t, feishu.StatusSuperseded, res.Status)
	require.Equal(t, ir.NodeWaiting, f.node("charge").Status)
	res, err = service.HandleAction(ctx, current)
	require.NoError(t, err)
	require.Equal(t, feishu.StatusDecided, res.Status)
	service, _ = open()
	current.Action = feishu.ActionReject
	res, err = service.HandleAction(ctx, current)
	require.NoError(t, err)
	require.Equal(t, feishu.StatusDuplicate, res.Status)
	assert.Equal(t, feishu.OutcomeApproved, res.Outcome)
	assert.Equal(t, ir.NodeSucceeded, f.node("charge").Status)
}

func TestDeciderRejectsAsTheBoundUser(t *testing.T) {
	f := newFixture(t)

	phase, err := f.decide(f.decider, f.wait("charge"), feishu.ActionReject, fixtureBob)
	require.NoError(t, err)
	assert.Equal(t, feishu.PhaseDecided, phase)
	node := f.node("charge")
	assert.Equal(t, ir.NodeRejected, node.Status)
	assert.Equal(t, "bob@example.org", node.RejectedBy)
	assert.Equal(t, fixtureBob, node.RejectedByID)
}

// No right is borrowed: the decision is refused, and nothing is recorded,
// when the bound user may not run DAGs, is disabled or gone, when the
// server forbids running DAGs, or when it has no users.
func TestDeciderRefusesWithoutRecording(t *testing.T) {
	cases := map[string]struct {
		userID string
		api    func(f *fixture) *frontendapi.API
	}{
		"viewer":       {userID: "u-viewer"},
		"disabled":     {userID: "u-off"},
		"unknown user": {userID: "u-nobody"},
		"runs forbidden": {userID: fixtureBob, api: func(f *fixture) *frontendapi.API {
			cfg := *f.cfg
			cfg.Server.Permissions = map[config.Permission]bool{}
			return f.newAPI(&cfg, true)
		}},
		"no user store": {userID: fixtureBob, api: func(f *fixture) *frontendapi.API {
			return f.newAPI(f.cfg, false)
		}},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			f := newFixture(t)
			target := f.api
			if tc.api != nil {
				target = tc.api(f)
			}
			_, err := f.decide(&Decider{API: target}, f.wait("charge"), feishu.ActionApprove, tc.userID)
			assert.ErrorIs(t, err, feishu.ErrRefused)
			assert.Equal(t, ir.NodeWaiting, f.node("charge").Status)
		})
	}
}

// The first decision wins, whichever side made it: a card click after the
// web UI decided the step changes nothing and says so.
func TestDeciderYieldsToTheWebDecision(t *testing.T) {
	f := newFixture(t)
	charge, refund := f.wait("charge"), f.wait("refund")
	ctx, err := f.api.TrustedUserContext(context.Background(), "u-alice", feishuSource)
	require.NoError(t, err)
	_, err = f.api.ApproveDAGRunStep(ctx, approveRequest(f.target("charge")))
	require.NoError(t, err)

	_, err = f.decide(f.decider, charge, feishu.ActionApprove, fixtureBob)
	assert.ErrorIs(t, err, feishu.ErrAlreadyDecided)
	assert.Equal(t, "alice", f.node("charge").ApprovedBy)

	// A run that is gone is not waited on.
	_, err = f.decider.Decide(context.Background(), feishu.WaitingInstance{
		Target: feishu.Target{DAGName: fixtureDAGName, RunID: "no-such-run", AttemptID: f.attempt, StepName: "charge"}, ID: "x",
	}, feishu.ActionReject, feishu.Actor{UserID: fixtureBob})
	assert.ErrorIs(t, err, feishu.ErrNotWaiting)

	// An action a card does not carry is refused.
	_, err = f.decider.Decide(context.Background(), refund.Instance, feishu.Action("push_back"), feishu.Actor{UserID: fixtureBob})
	assert.ErrorIs(t, err, feishu.ErrRefused)
}

// pushBack begins a new wait of step: the step is sent back and waits
// again, with a new waiting ID, as a push-back leaves it in Dagu.
func (f *fixture) pushBack(t *testing.T, step string) {
	t.Helper()
	ctx := context.Background()
	attempt, err := f.runs.FindAttempt(ctx, f.ref())
	require.NoError(t, err)
	status, err := attempt.ReadStatusUncached(ctx)
	require.NoError(t, err)
	node, err := status.NodeByName(step)
	require.NoError(t, err)
	node.ApprovalIteration++
	node.StartedAt = time.Now().Add(time.Minute).UTC().Format(time.RFC3339)
	require.NoError(t, attempt.Open(ctx))
	require.NoError(t, attempt.Write(ctx, *status))
	require.NoError(t, attempt.Close(ctx))
}

func TestDeciderRejectsReplacedSnapshotAndMissingFiles(t *testing.T) {
	f := newFixture(t)
	ctx := t.Context()
	old := f.wait("charge")
	a, err := f.runs.FindAttempt(ctx, f.ref())
	require.NoError(t, err)
	status, err := a.ReadStatusUncached(ctx)
	require.NoError(t, err)
	status.WaitingBundle = &ir.WaitingBundle{Digest: strings.Repeat("a", 64), DAGPath: "original.yaml"}
	require.NoError(t, a.Open(ctx))
	require.NoError(t, a.Write(ctx, *status))
	require.NoError(t, a.Close(ctx))
	replaced := f.wait("charge")
	require.NotEmpty(t, replaced.WebOnly)
	require.NotEqual(t, old.Instance.ID, replaced.Instance.ID)
	// Even rejection, which does not need the archive, cannot target a
	// different review. Approval also requires the retained bytes.
	for _, action := range []feishu.Action{feishu.ActionApprove, feishu.ActionReject} {
		_, err = f.decide(f.decider, old, action, fixtureBob)
		require.ErrorIs(t, err, feishu.ErrAlreadyDecided)
	}
	_, err = f.decide(f.decider, replaced, feishu.ActionApprove, fixtureBob)
	require.ErrorIs(t, err, feishu.ErrAlreadyDecided)
	require.Equal(t, ir.NodeWaiting, f.node("charge").Status)
}

// The wait a card stands for can end between the service's check and the
// write: a push-back makes the step wait again as a new wait. The decision
// for the old wait must not land on the new one, which nobody has seen.
func TestDeciderDoesNotDecideAChangedWait(t *testing.T) {
	f := newFixture(t)
	charge := f.wait("charge")
	f.pushBack(t, "charge")
	next := f.wait("charge")
	require.NotEqual(t, charge.Instance.ID, next.Instance.ID)

	for _, action := range []feishu.Action{feishu.ActionApprove, feishu.ActionReject} {
		_, err := f.decide(f.decider, charge, action, fixtureBob)
		assert.ErrorIs(t, err, feishu.ErrAlreadyDecided, action)
	}
	node := f.node("charge")
	assert.Equal(t, ir.NodeWaiting, node.Status)
	assert.Empty(t, node.ApprovedBy)
	assert.Empty(t, node.RejectedBy)

	// The new wait is decided by a card of its own.
	_, err := f.decide(f.decider, next, feishu.ActionApprove, fixtureBob)
	require.NoError(t, err)
	assert.Equal(t, ir.NodeSucceeded, f.node("charge").Status)
}
