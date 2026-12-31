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

	model "github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	"github.com/go-chi/chi/v5"
	"github.com/stretchr/testify/require"
)

type previewUsers struct {
	settingsUsers
	sso *model.User
}

func (s previewUsers) ListUsers(context.Context) ([]*model.User, error) {
	return []*model.User{s.user, s.sso}, nil
}

func TestOperationsOIDCPreview(t *testing.T) {
	dir := t.TempDir()
	key := filepath.Join(dir, "key")
	require.NoError(t, os.WriteFile(key, []byte(strings.Repeat("x", 40)), 0600))
	t.Setenv("DAGU_OPS_DIR", dir)
	t.Setenv("DAGU_OPS_KEY_FILE", key)
	actor := &model.User{ID: "a", Role: model.RoleViewer}
	sso := &model.User{ID: "s", Role: model.RoleViewer, AuthProvider: model.AuthProviderOIDC, OIDCIssuer: "https://id.example", OIDCSubject: "bob", IsDisabled: true}
	op := &operations{users: previewUsers{settingsUsers{actor}, sso}, base: "/base"}
	router := chi.NewRouter()
	op.routes(router)
	call := func(body string, status int) string {
		t.Helper()
		req := httptest.NewRequest("POST", "/base/ops-settings/oidc/preview", strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer test")
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		require.Equal(t, status, w.Code, w.Body.String())
		require.Equal(t, "no-store", w.Header().Get("Cache-Control"))
		return w.Body.String()
	}
	call("{}", 403)
	actor.Role = model.RoleAdmin
	actor.IsDisabled = true
	call("{}", 403)
	actor.IsDisabled = false
	roles := opssettings.Item{Kind: "roles", Enabled: true, Fields: map[string]string{"definitions": `[{"id":"custom-1","name":"One","permissions":["view","edit"]},{"id":"custom-2","name":"Two","permissions":["view","execute"]}]`}}
	before, err := opssettings.Commit(0, "admin", "save", roles)
	require.NoError(t, err)
	call(`{"revision":0,"subject":"bob"}`, 409)
	call(`{"revision":1,"subject":"bob","client_secret":"no"}`, 400)
	call(`{"revision":1,"subject":"bob","groups":[""]}`, 400)
	call(`{"revision":1,"subject":"bob","grants":[{"kind":"group","name":"ops","role":"admin","permissions":["edit"]}]}`, 400)
	call(`{"revision":1,"subject":"bob","grants":[{"kind":"group","name":"ops","role":"custom-3"}]}`, 400)
	call(`{"revision":1,"subject":"bob","grants":[{"kind":"group","name":"ops","role":"admin"},{"kind":"group","name":"ops","role":"viewer"}]}`, 400)
	const custom = `{"kind":"group","name":"ops","role":"custom-1"},{"kind":"group","name":"dev","role":"custom-2"}`
	const builtins = `{"kind":"group","name":"team","role":"admin"},{"kind":"group","name":"staff","role":"operator"}`
	const user = `{"kind":"user","name":"bob","role":"viewer"}`
	check := func(grants, uid, issuer, want string) {
		t.Helper()
		accounts := map[string]string{}
		if uid != "" {
			accounts["bob"] = uid
		}
		body, err := json.Marshal(map[string]any{"revision": before.Revision, "subject": "bob", "issuer": issuer, "groups": []string{"ops", "dev", "team", "staff"}, "grants": json.RawMessage("[" + grants + "]"), "accounts": accounts})
		require.NoError(t, err)
		require.JSONEq(t, want, call(string(body), 200))
	}
	check(custom, "", "", `{"bound":false,"rules":[0,1],"role":"viewer","permissions":["view","edit","execute"]}`)
	check(custom+","+builtins, "", "", `{"bound":false,"rules":[2],"role":"admin"}`)
	check(custom+","+builtins+","+user, "", "", `{"bound":false,"rules":[4],"role":"viewer"}`)
	check(user, "", sso.OIDCIssuer, `{"bound":false,"rules":[0],"denial":"disabled"}`)
	check("", "a", "", `{"bound":true,"role":"admin"}`)
	check(builtins, "a", "", `{"bound":true,"rules":[0],"role":"admin"}`)
	check(custom, "a", "", `{"bound":true,"rules":[0,1],"denial":"bindingConflict"}`)
	check(user, "a", "", `{"bound":true,"rules":[0],"denial":"bindingConflict"}`)
	check(user, "s", "", `{"bound":true,"rules":[0],"denial":"invalidBinding"}`)
	check(`{"kind":"user","name":"Bob","role":"admin"}`, "a", "", `{"bound":true,"denial":"unmatched"}`)
	check("", "", "", `{"bound":false,"denial":"unmatched"}`)
	sso.AuthProvider = model.AuthProviderBuiltin
	sso.IsDisabled = false
	sso.CustomRoleID = "custom-1"
	check("", "s", "", `{"bound":true,"role":"viewer","permissions":["view","edit"]}`)
	check(user, "s", "", `{"bound":true,"rules":[0],"denial":"bindingConflict"}`)
	after, err := opssettings.Read()
	require.NoError(t, err)
	require.Equal(t, before, after)
}
