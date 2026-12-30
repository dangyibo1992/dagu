// SPDX-License-Identifier: GPL-3.0-or-later

package frontend

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	model "github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/gitsync"
	"github.com/dagucloud/dagu/v2/internal/gitsync/pushhook"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	"github.com/dagucloud/dagu/v2/internal/persis/file/projectregistry"
	"github.com/dagucloud/dagu/v2/internal/project"
	"github.com/dagucloud/dagu/v2/internal/secret"
	"github.com/go-chi/chi/v5"
	"github.com/stretchr/testify/require"
)

type hookSync struct {
	gitsync.Service
	cfg   gitsync.Config
	calls atomic.Int32
}

func (s *hookSync) GetConfig(context.Context) (*gitsync.Config, error) { return &s.cfg, nil }
func (s *hookSync) Pull(context.Context) (*gitsync.SyncResult, error) {
	s.calls.Add(1)
	return &gitsync.SyncResult{Success: true}, nil
}

type hookStore struct {
	secret.Store
	token string
	sec   *secret.Secret
}

func (s *hookStore) List(context.Context, secret.ListOptions) ([]*secret.Secret, error) {
	return []*secret.Secret{s.sec}, nil
}
func (s *hookStore) GetByRef(_ context.Context, workspace, ref string) (*secret.Secret, error) {
	if workspace != secret.GlobalWorkspace || ref != s.sec.Ref {
		return nil, secret.ErrNotFound
	}
	return s.sec, nil
}
func (s *hookStore) ReadValue(context.Context, string) (string, *secret.VersionMetadata, error) {
	return s.token, nil, nil
}

func setupHookSettings(t *testing.T) {
	t.Helper()
	dir := t.TempDir()
	key := filepath.Join(dir, "key")
	require.NoError(t, os.WriteFile(key, []byte(strings.Repeat("X", 40)), 0600))
	t.Setenv("DAGU_OPS_DIR", dir)
	t.Setenv("DAGU_OPS_KEY_FILE", key)
}

func TestGitLabPush(t *testing.T) {
	setupHookSettings(t)
	user := &model.User{Username: "admin", Role: model.RoleViewer}
	cfg := gitsync.Config{Enabled: true, Repository: "gitlab.example.com/platform/app", Branch: "main"}
	main, infra := &hookSync{cfg: cfg}, &hookSync{cfg: cfg}
	infra.cfg.Path = "infra"
	store := &hookStore{token: "private-token", sec: &secret.Secret{ID: "id", Ref: "hooks/gitlab", ProviderType: secret.ProviderDaguManaged, Status: secret.StatusActive}}
	srv := &Server{syncService: main, gitSources: &sourceSet{}, hookSecrets: store}
	srv.gitSources.index.Store(&sourceIndex{"infra": {Source: gitsync.Source{ID: "infra", Config: &infra.cfg}, svc: infra}})
	hooks, err := newGitLabHooks(srv.gitLabTarget)
	require.NoError(t, err)
	defer hooks.queue.Close()
	op := &operations{users: settingsUsers{user}, base: "/base", public: "https://local.example/base/", gitlab: hooks}
	router := chi.NewRouter()
	op.routes(router)
	const settings = "/base/ops-settings/gitlab-push?project=default&sourceId="
	call := func(method, path, body, token, event string, status int) string {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		if method == "POST" {
			req.Header.Set(pushhook.HeaderToken, token)
			req.Header.Set(pushhook.HeaderEvent, pushhook.PushEvent)
			req.Header.Set(pushhook.HeaderEventUUID, event)
		} else {
			req.Header.Set("Authorization", "Bearer test")
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		require.Equal(t, status, w.Code, w.Body.String())
		require.NotContains(t, w.Body.String(), store.token)
		return w.Body.String()
	}
	get := func(source string, status int) string {
		t.Helper()
		return call("GET", settings+source, "", "", "", status)
	}
	put := func(source string, revision int, enabled bool, pin string, status int) string {
		t.Helper()
		body := fmt.Sprintf(`{"revision":%d,"enabled":%t,"gitlabProjectId":42,"secretRef":"hooks/gitlab","target":%q}`, revision, enabled, pin)
		out := call("PUT", settings+source, body, "", "", status)
		var response struct{ Callback string }
		require.NoError(t, json.Unmarshal([]byte(out), &response))
		return strings.TrimPrefix(response.Callback, "https://local.example")
	}
	get("default", 403)
	user.Role = model.RoleAdmin
	get("none", 404)
	original := get("default", 200)
	require.Contains(t, original, `"enabled":false`)
	require.Contains(t, original, `"secretRefs":["hooks/gitlab"]`)
	put("default", 0, true, "stale", 409)
	pin := main.cfg.PullTarget()
	callback := put("default", 0, true, pin, 200)
	require.True(t, strings.HasPrefix(callback, "/base/hooks/gitlab/"))
	put("default", 0, true, pin, 409)
	second := put("infra", 1, true, infra.cfg.PullTarget(), 200)
	require.NotEqual(t, callback, second)
	state, err := opssettings.Read()
	require.NoError(t, err)
	require.NotContains(t, fmt.Sprint(state), store.token)
	const body = `{"object_kind":"push","project":{"id":42},"ref":"refs/heads/main","after":"0123456789012345678901234567890123456789","repository":{"url":"https://untrusted.invalid"}}`
	post := func(url, content, token, id string, status int) {
		t.Helper()
		call("POST", url, content, token, id, status)
	}
	post(callback, body, "wrong", "one", 401)
	post(callback, body, store.token, "", 400)
	post(callback, strings.Replace(body, "main", "next", 1), store.token, "one", 204)
	post(callback, strings.Replace(body, "42", "43", 1), store.token, "one", 204)
	post(callback, strings.Repeat("x", 1<<20+1), store.token, "one", 413)
	post(callback, body, store.token, "one", 202)
	post(callback, body, store.token, "one", 204)
	post(second, body, store.token, "one", 202)
	hooks.queue.Wait()
	require.EqualValues(t, 1, main.calls.Load())
	require.EqualValues(t, 1, infra.calls.Load())
	old := store.token
	store.token = "rotated-token"
	post(callback, body, old, "two", 401)
	post(callback, body, store.token, "two", 202)
	hooks.queue.Wait()
	require.EqualValues(t, 2, main.calls.Load())
	store.sec.Status = secret.StatusDisabled
	post(callback, body, store.token, "three", 503)
	put("default", 2, true, pin, 422)
	require.Empty(t, put("default", 2, false, pin, 200))
	post(callback, body, store.token, "four", 404)
	require.Error(t, hooks.pull(t.Context(), 1))
	require.EqualValues(t, 2, main.calls.Load())
	store.sec.Status = secret.StatusActive
	current := put("default", 3, true, pin, 200)
	require.NotEqual(t, callback, current)

	// Pausing sync retains the binding but cannot accept events.
	main.cfg.Enabled = false
	require.Contains(t, get("default", 200), `"callback":""`)
	post(current, body, store.token, "paused", 404)
	require.Error(t, hooks.pull(t.Context(), 4))
	main.cfg.Enabled = true
	require.Contains(t, get("default", 200), current)

	// Switching away and back must not resurrect a callback or queued pull.
	for _, branch := range []string{"release", "main"} {
		require.NoError(t, storedUpdate(func(c *gitsync.Config) error {
			c.Branch = branch
			return nil
		})(&main.cfg))
		require.Contains(t, get("default", 200), `"enabled":false`)
		post(current, body, store.token, "stale", 404)
		require.Error(t, hooks.pull(t.Context(), 4))
	}
	require.EqualValues(t, 2, main.calls.Load())
	put("default", 4, true, pin, 409)
	require.NotEqual(t, current, put("default", 4, true, main.cfg.PullTarget(), 200))
	post(second, body, store.token, "unaffected", 202)
	hooks.queue.Wait()
	require.EqualValues(t, 2, infra.calls.Load())
}

func TestGitLabTargetChanges(t *testing.T) {
	old := gitsync.Config{Enabled: true, Repository: testSyncRepo, Branch: "main"}
	for field, change := range map[string]func(*gitsync.Config){
		"repository": func(c *gitsync.Config) { c.Repository += "-other" },
		"branch":     func(c *gitsync.Config) { c.Branch = "dev" },
		"path":       func(c *gitsync.Config) { c.Path = "infra" },
		"inventory":  func(c *gitsync.Config) { c.InventoryPath = "nodes.json" },
	} {
		t.Run(field, func(t *testing.T) {
			cfg := old
			require.NoError(t, storedUpdate(func(c *gitsync.Config) error {
				change(c)
				return nil
			})(&cfg))
			require.NoError(t, storedUpdate(func(c *gitsync.Config) error {
				*c = old
				return nil
			})(&cfg))
			require.NotEqual(t, old.PullTarget(), cfg.PullTarget())
			pin := cfg.PullTarget()
			require.NoError(t, storedUpdate(func(c *gitsync.Config) error {
				c.PushEnabled = true
				c.Auth.Token = "new-token"
				return nil
			})(&cfg))
			require.Equal(t, pin, cfg.PullTarget())
		})
	}
}

func TestGitLabConfigReload(t *testing.T) {
	setupHookSettings(t)
	cfg := &gitsync.Config{Repository: testSyncRepo, Branch: "main", FromConfigFile: true}
	var rev int64
	for _, key := range []string{"default/default", "default/infra", "default/apps", "ops/default"} {
		name, id, _ := strings.Cut(key, "/")
		_, err := opssettings.Commit(rev, "admin", "save", opssettings.Item{
			Kind: gitLabPrefix + key, Enabled: true, Fields: map[string]string{
				"project": name, "source": id, "target": cfg.PullTarget(),
			},
		})
		require.NoError(t, err)
		rev++
	}
	// The main repository changed branches, infra was removed and apps
	// was only paused. Other projects are unaffected by server config.
	primary := *cfg
	primary.Branch = "release"
	sources := &sourceSet{}
	sources.index.Store(&sourceIndex{"apps": {Source: gitsync.Source{Config: cfg}}})
	require.NoError(t, retireChangedGitLabHooks(&primary, sources))
	require.NoError(t, retireChangedGitLabHooks(cfg, sources))
	state, err := opssettings.Read()
	require.NoError(t, err)
	require.NotContains(t, state.Items, gitLabPrefix+"default/default")
	require.NotContains(t, state.Items, gitLabPrefix+"default/infra")
	require.True(t, state.Items[gitLabPrefix+"default/apps"].Enabled)
	require.True(t, state.Items[gitLabPrefix+"ops/default"].Enabled)
}

func TestGitLabProjectBinding(t *testing.T) {
	setupHookSettings(t)
	ctx := t.Context()
	cfg := &config.Config{}
	syncs, projects := startProjectSyncs(t, cfg, map[string]*gitsync.Config{"ops": nil, "dev": nil})
	srv := &Server{approvalProjects: projectregistry.New(cfg.Paths.DataDir), projectSyncs: syncs}
	ops, err := srv.gitLabTarget(ctx, "ops", "default")
	require.NoError(t, err)
	require.Equal(t, gitLabPrefix+projects["ops"].ID+"/default", ops.kind)
	require.NotNil(t, ops.secrets)
	sec, err := secret.New(secret.CreateInput{Ref: "hooks/gitlab", ProviderType: secret.ProviderDaguManaged}, time.Now())
	require.NoError(t, err)
	require.NoError(t, ops.secrets.Create(ctx, sec, &secret.WriteValueInput{Value: "ops-token", CreatedAt: time.Now()}))
	dev, err := srv.gitLabTarget(ctx, "dev", "default")
	require.NoError(t, err)
	_, err = dev.token(ctx, sec.Ref)
	require.Error(t, err)
	token, err := ops.token(ctx, sec.Ref)
	require.NoError(t, err)
	require.Equal(t, "ops-token", token)

	// The encrypted settings outlive the project that registered this URL.
	old := opssettings.Item{Kind: gitLabPrefix + "retired-id/default", Enabled: true, Fields: map[string]string{"project": "ops", "source": "default", "callback": "old-url"}}
	_, err = opssettings.Commit(0, "admin", "save", old)
	require.NoError(t, err)
	hooks, err := newGitLabHooks(srv.gitLabTarget)
	require.NoError(t, err)
	defer hooks.queue.Close()
	_, _, err = hooks.find(ctx, "callback", "old-url")
	require.ErrorIs(t, err, project.ErrNotFound)
}
