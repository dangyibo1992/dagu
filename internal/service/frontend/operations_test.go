// SPDX-License-Identifier: GPL-3.0-or-later
package frontend

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/dagucloud/dagu/v2/internal/audit"
	model "github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	fileaudit "github.com/dagucloud/dagu/v2/internal/persis/file/audit"
	"github.com/go-chi/chi/v5"
	"github.com/stretchr/testify/require"
)

type settingsUsers struct{ user *model.User }

func (s settingsUsers) GetUserFromToken(context.Context, string) (*model.User, error) {
	return s.user, nil
}
func (s settingsUsers) ListUsers(context.Context) ([]*model.User, error) {
	return []*model.User{s.user}, nil
}

func TestCloudToolsOIDCSettings(t *testing.T) {
	op := &operations{}
	item := opssettings.Item{Kind: "cloudtools_oidc", Fields: map[string]string{"url": "https://cloud.example/"}}
	prepare := func() error { return op.prepare(&item, opssettings.Item{}, opssettings.Item{}, nil, true) }
	require.NoError(t, prepare())
	require.Equal(t, "https://cloud.example", item.Fields["url"])
	item.Secrets = map[string]string{"token": "old"}
	require.Error(t, prepare())
	item.Secrets = nil
	item.Fields["url"] = "https://cloud.example/api/credentials"
	require.Error(t, prepare())
}

func TestOperationsSettings(t *testing.T) {
	dir := t.TempDir()
	key := filepath.Join(dir, "key")
	require.NoError(t, os.WriteFile(key, []byte(strings.Repeat("X", 40)), 0600))
	t.Setenv("DAGU_OPS_KEY_FILE", key)
	t.Setenv("DAGU_OPS_DIR", dir)
	user := &model.User{ID: "abc", Username: "alice", Role: model.RoleViewer}
	store, err := fileaudit.New(t.TempDir(), 0)
	require.NoError(t, err)
	t.Cleanup(func() { require.NoError(t, store.Close()) })
	op := &operations{users: settingsUsers{user}, session: &Server{auditService: audit.New(store)}, public: "https://local.example"}
	router := chi.NewRouter()
	op.routes(router)
	call := func(method, body string, status int) string {
		t.Helper()
		path := "/ops-settings"
		if method == "POST" {
			path += "/test"
		}
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer test")
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		require.Equal(t, status, w.Code, w.Body.String())
		require.NotContains(t, w.Body.String(), "topsecret")
		return w.Body.String()
	}
	call("GET", "", 403)
	user.Role = model.RoleAdmin
	user.IsDisabled = true
	call("GET", "", 403)
	user.IsDisabled = false
	const draft = `{"revision":0,"item":{"kind":"custom","enabled":true,"fields":{"name":"api"},"secrets":{"value":"topsecret"}}}`
	call("POST", draft, 200)
	require.Contains(t, call("GET", "", 200), `"items":[]`)
	require.Contains(t, call("PUT", draft, 200), `"configured":["value"]`)
	call("PUT", draft, 409)
	call("PUT", `{"revision":1,"item":{"kind":"custom","enabled":true,"fields":{"name":"other"}}}`, 400)
	call("PUT", `{"revision":1,"item":{"kind":"custom","enabled":false,"fields":{"name":"api"}}}`, 200)
	_, ok, err := opssettings.Lookup("custom")
	require.True(t, ok)
	require.Error(t, err)
	state, err := opssettings.Read()
	require.NoError(t, err)
	require.Equal(t, "topsecret", state.Items["custom"].Secrets["value"])
	logs, err := store.Query(t.Context(), audit.QueryFilter{Limit: 20})
	require.NoError(t, err)
	require.Len(t, logs.Entries, 3)
	require.Len(t, state.Audit, 3)
	for _, change := range state.Audit {
		require.Equal(t, "rest", change.Source)
		require.NotEmpty(t, change.CorrelationID)
		log, err := store.Query(t.Context(), audit.QueryFilter{CorrelationID: change.CorrelationID, Limit: 2})
		require.NoError(t, err)
		require.Len(t, log.Entries, 1)
		require.Equal(t, "settings_"+change.Action, log.Entries[0].Action)
	}
	for _, entry := range logs.Entries {
		require.Equal(t, user.ID, entry.UserID)
		require.Equal(t, user.Username, entry.Username)
		require.Empty(t, entry.ProjectID)
		require.Equal(t, "rest", entry.Source)
		require.Equal(t, "setting", entry.ResourceType)
		require.Equal(t, "custom", entry.ResourceID)
		require.Equal(t, "succeeded", entry.Result)
		require.NotEmpty(t, entry.CorrelationID)
		require.Empty(t, entry.Details)
	}
	logged, err := json.Marshal(logs.Entries)
	require.NoError(t, err)
	require.NotContains(t, string(logged), "topsecret")
	require.NotContains(t, string(logged), "Bearer")
	require.Contains(t, string(logged), "settings_test")
	require.Contains(t, string(logged), "settings_save")
	raw, err := os.ReadFile(filepath.Join(dir, "settings.enc"))
	require.NoError(t, err)
	require.NotContains(t, string(raw), "topsecret")
	require.NotContains(t, string(raw), "alice")
	call("DELETE", `{"revision":2,"kind":"custom"}`, 200)
	v := opssettings.Item{Kind: "oidc", Enabled: true, Fields: map[string]string{"issuer": "https://id.example", "client_id": "client", "redirect_uri": "https://local.example/personal-oidc/callback", "accounts": `{"subject":"abc"}`}, Secrets: map[string]string{"client_secret": "topsecret"}}
	save := func(rev int, status int) {
		b, err := json.Marshal(map[string]any{"item": v, "revision": rev})
		require.NoError(t, err)
		call("PUT", string(b), status)
	}
	v.Fields["accounts"] = `{"subject":"unknown"}`
	save(3, 400)
	v.Fields["accounts"] = `{"subject":"abc"}`
	save(3, 200)
	require.NotNil(t, op.login())
	require.Same(t, op.session.auditService, op.login().AuditService)
	v.Secrets = nil
	v.Fields["issuer"] = "https://replacement.example"
	save(4, 400)
	v.Fields["issuer"] = "https://id.example"
	v.Enabled = false
	save(4, 200)
	require.Nil(t, op.login())
	roles := opssettings.Item{Kind: "roles", Enabled: true, Fields: map[string]string{"definitions": `[{"id":"custom-1","name":"Team","permissions":["execute"]}]`}}
	b, err := json.Marshal(map[string]any{"revision": 5, "item": roles})
	require.NoError(t, err)
	call("PUT", string(b), 200)
	op.users = previewUsers{settingsUsers{user}, &model.User{ID: "local", Role: model.RoleViewer, CustomRoleID: "custom-1"}}
	require.Contains(t, call("GET", "", 200), `"customRoleId":"custom-1"`)
	require.Contains(t, call("DELETE", `{"revision":6,"kind":"roles"}`, 400), "local user")
	op.users = settingsUsers{user}
	delete(v.Fields, "accounts")
	v.Fields["grants"] = `[{"kind":"group","name":"finance","role":"custom-1"}]`
	v.Enabled = true
	save(6, 200)
	require.NotNil(t, op.login())
	call("DELETE", `{"revision":7,"kind":"roles"}`, 400)
	roles.Fields["definitions"] = `[{"id":"custom-1","name":"Other","permissions":["edit"]}]`
	b, err = json.Marshal(map[string]any{"revision": 7, "item": roles})
	require.NoError(t, err)
	call("PUT", string(b), 200)
	grants, err := resolveGrants(roles, v)
	require.NoError(t, err)
	require.Equal(t, []string{"edit"}, grants[0].Permissions)
	v.Fields["grants"] = `[{"kind":"group","name":"finance","role":"bad"}]`
	save(8, 400)
	v.Fields["grants"] = `[{"kind":"user","name":"alice","role":"operator"},{"kind":"user","name":"alice","role":"admin"}]`
	save(8, 400)
	require.NoError(t, os.WriteFile(key, []byte(strings.Repeat("Y", 40)), 0600))
	call("GET", "", 503)
}

func TestRetiredIntegrationExcludedFromSettings(t *testing.T) {
	w := httptest.NewRecorder()
	old := opssettings.Item{Kind: "huaweicloud", Fields: map[string]string{"name": "old-account"}}
	writeSettings(w, opssettings.State{Items: map[string]opssettings.Item{old.Kind: old}}, nil)
	require.NotContains(t, w.Body.String(), "old-account")
	require.NotContains(t, schemas, old.Kind)
}
