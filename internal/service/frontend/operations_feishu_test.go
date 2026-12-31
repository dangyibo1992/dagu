// SPDX-License-Identifier: GPL-3.0-or-later
package frontend

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	model "github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	"github.com/dagucloud/dagu/v2/internal/persis/file/projectregistry"
	"github.com/dagucloud/dagu/v2/internal/project"
	"github.com/go-chi/chi/v5"
	"github.com/stretchr/testify/require"
)

type feishuUsers struct{ list []*model.User }

func (u feishuUsers) GetUserFromToken(context.Context, string) (*model.User, error) {
	return u.list[0], nil
}
func (u feishuUsers) ListUsers(context.Context) ([]*model.User, error) { return u.list, nil }

type fakeFeishuLink struct {
	probes []opssettings.FeishuSettings
	status opssettings.FeishuStatus
	err    error
}

func (f *fakeFeishuLink) Probe(_ context.Context, s opssettings.FeishuSettings) error {
	f.probes = append(f.probes, s)
	return f.err
}
func (f *fakeFeishuLink) DiscoverTenant(context.Context, opssettings.FeishuSettings) (string, error) {
	return "tenant_1", f.err
}

func (f *fakeFeishuLink) Status() opssettings.FeishuStatus { return f.status }

func TestFeishuSettings(t *testing.T) {
	dir := t.TempDir()
	key := filepath.Join(dir, "key")
	require.NoError(t, os.WriteFile(key, []byte(strings.Repeat("X", 40)), 0600))
	t.Setenv("DAGU_OPS_KEY_FILE", key)
	t.Setenv("DAGU_OPS_DIR", dir)
	admin := &model.User{ID: "u-admin", Username: "alice", Role: model.RoleViewer}
	users := []*model.User{admin,
		&model.User{ID: "u-bob", Username: "bob", Role: model.RoleOperator},
		&model.User{ID: "u-off", Username: "carol", Role: model.RoleOperator, IsDisabled: true}}
	op := &operations{users: feishuUsers{users}, session: &Server{}, public: "https://local.example"}
	router := chi.NewRouter()
	op.routes(router)
	call := func(method, path, body string, status int) string {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer test")
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		require.Equal(t, status, w.Code, w.Body.String())
		require.NotContains(t, w.Body.String(), "topsecret")
		return w.Body.String()
	}
	const status = "/ops-settings/feishu/status"
	const projects = "/ops-settings/feishu/projects"
	statusOf := func() map[string]any {
		t.Helper()
		var m map[string]any
		require.NoError(t, json.Unmarshal([]byte(call("GET", status, "", 200)), &m))
		return m
	}
	yes, no := true, false
	fields := func(edit func(map[string]string)) map[string]string {
		f := map[string]string{"app_id": "cli_app", "tenant_key": "tenant_1", "chat_id": "oc_chat",
			"allowlist": `[{"dag":"payments","step":"pay"}]`, "bindings": `{"ou_bob":"u-bob"}`}
		if edit != nil {
			edit(f)
		}
		return f
	}
	put := func(method string, rev int64, enabled *bool, f map[string]string, secrets map[string]string, want int) string {
		t.Helper()
		item := map[string]any{"kind": opssettings.FeishuKind, "fields": f}
		if enabled != nil {
			item["enabled"] = *enabled
		}
		if secrets != nil {
			item["secrets"] = secrets
		}
		b, err := json.Marshal(map[string]any{"revision": rev, "item": item})
		require.NoError(t, err)
		path := "/ops-settings"
		if method == "POST" {
			path += "/test"
		}
		return call(method, path, string(b), want)
	}

	// Status is for active administrators only.
	require.Contains(t, call("GET", status, "", 403), "Administrator access required")
	call("GET", projects, "", 403)
	admin.Role = model.RoleAdmin
	admin.IsDisabled = true
	call("GET", status, "", 403)
	admin.IsDisabled = false
	require.JSONEq(t, `{"projects":[]}`, call("GET", projects, "", 200))
	st := statusOf()
	require.Equal(t, false, st["enabled"])
	require.Equal(t, false, st["configured"])
	require.Equal(t, map[string]any{"state": "disabled"}, st["connection"])

	// The secret is required the first time.
	put("PUT", 0, &yes, fields(nil), nil, 400)
	// Saving without enabled keeps the integration off; the secret is
	// write-only and the read-back only says that it is stored.
	linkForSetup := &fakeFeishuLink{err: errors.New("topsecret")}
	op.feishu = linkForSetup
	auto := fields(func(f map[string]string) { delete(f, "tenant_key") })
	put("PUT", 0, nil, auto, map[string]string{"app_secret": "topsecret"}, 400)
	linkForSetup.err = nil
	body := put("PUT", 0, nil, auto, map[string]string{"app_secret": "topsecret"}, 200)
	op.feishu = nil
	require.Contains(t, body, `"tenant_key":"tenant_1"`)
	require.Contains(t, body, `"kind":"feishu","enabled":false`)
	require.Contains(t, body, `"configured":["app_secret"]`)
	require.Contains(t, call("GET", "/ops-settings", "", 200), `"configured":["app_secret"]`)
	stored, err := opssettings.Read()
	require.NoError(t, err)
	require.False(t, stored.Items[opssettings.FeishuKind].Enabled)
	require.Equal(t, "topsecret", stored.Items[opssettings.FeishuKind].Secrets["app_secret"])
	raw, err := os.ReadFile(filepath.Join(dir, "settings.enc"))
	require.NoError(t, err)
	require.NotContains(t, string(raw), "topsecret")
	_, err = opssettings.LoadFeishu()
	require.Error(t, err)

	// Enabling without the secret keeps the stored one.
	put("PUT", 1, &yes, fields(nil), nil, 200)
	stored, err = opssettings.Read()
	require.NoError(t, err)
	require.True(t, stored.Items[opssettings.FeishuKind].Enabled)
	require.Equal(t, "topsecret", stored.Items[opssettings.FeishuKind].Secrets["app_secret"])
	s, err := opssettings.LoadFeishu()
	require.NoError(t, err)
	require.Equal(t, "topsecret", s.AppSecret)
	require.True(t, s.Allows("payments", "pay"))
	require.False(t, s.Allows("payments", "refund"))
	st = statusOf()
	require.Equal(t, true, st["enabled"])
	require.Equal(t, true, st["configured"])
	require.Equal(t, float64(1), st["bindings"])
	require.Equal(t, float64(1), st["routes"])
	require.Equal(t, "cli_app", st["appID"])
	require.Equal(t, "tenant_1", st["tenantKey"])
	require.Equal(t, "oc_chat", st["chatID"])
	require.Equal(t, map[string]any{"state": "unavailable", "detail": "The Feishu connection is not running on this server"}, st["connection"])

	// A replacement app never inherits the stored secret.
	put("PUT", 2, &yes, fields(func(f map[string]string) { f["app_id"] = "cli_other" }), nil, 400)
	put("PUT", 2, &yes, fields(func(f map[string]string) { f["app_id"] = "cli_other" }), map[string]string{"app_secret": "topsecret"}, 200)
	put("PUT", 3, &yes, fields(nil), map[string]string{"app_secret": "topsecret"}, 200)

	// A binding names the immutable ID of an active Dagu user, and each
	// Dagu user is bound through one Feishu identity. A username, an
	// address, or an unknown or disabled user names nobody.
	for _, bindings := range []string{`{"ou_bob":"u-missing"}`, `{"ou_bob":"u-off"}`, `{"ou_bob":"bob"}`, `{"ou_bob":"bob@example.com"}`,
		`{"ou_bob":"u-bob","ou_carol":"u-bob"}`, `["u-bob"]`, `{"ou_bob":""}`} {
		put("PUT", 4, &yes, fields(func(f map[string]string) { f["bindings"] = bindings }), nil, 400)
	}
	// A disabled draft is held to the same rule.
	put("PUT", 4, &no, fields(func(f map[string]string) { f["bindings"] = `{"ou_bob":"u-off"}` }), nil, 400)

	// Allowlist entries name a workflow and a step.
	for _, allowlist := range []string{`[{"dag":"payments"}]`, `[{"dag":"payments","step":"pay","input":true}]`, `{"dag":"payments","step":"pay"}`, `[{"dag":"payments","step":"pay"}][]`} {
		put("PUT", 4, &yes, fields(func(f map[string]string) { f["allowlist"] = allowlist }), nil, 400)
	}

	// Identifiers, fields, and secret names are strict.
	put("PUT", 4, &yes, fields(func(f map[string]string) { f["app_id"] = "cli app" }), nil, 400)
	put("PUT", 4, &yes, fields(func(f map[string]string) { f["tenant_key"] = "" }), nil, 400)
	put("PUT", 4, &yes, fields(func(f map[string]string) { f["extra"] = "x" }), nil, 400)
	put("PUT", 4, &yes, fields(nil), map[string]string{"app_secret": "", "token": "x"}, 400)

	// The connection test validates the draft and sends nothing. Once the
	// transport is installed it checks the connection with the stored secret.
	require.Contains(t, put("POST", 4, &yes, fields(nil), nil, 200), "No message was sent")
	link := &fakeFeishuLink{status: opssettings.FeishuStatus{State: "connected", Detail: "Long connection established"}}
	op.feishu = link
	put("POST", 4, &yes, fields(nil), nil, 200)
	require.Len(t, link.probes, 1)
	require.Equal(t, "topsecret", link.probes[0].AppSecret)
	require.Equal(t, "cli_app", link.probes[0].AppID)
	require.Equal(t, "tenant_1", link.probes[0].TenantKey)
	require.Equal(t, "oc_chat", link.probes[0].ChatID)
	require.Equal(t, []opssettings.FeishuRoute{{DAG: "payments", Step: "pay"}}, link.probes[0].Routes)
	require.Equal(t, map[string]string{"ou_bob": "u-bob"}, link.probes[0].Bindings)
	require.Equal(t, map[string]any{"state": "connected", "detail": "Long connection established"}, statusOf()["connection"])
	link.err = errors.New("dial: refused by the fake transport")
	require.Contains(t, put("POST", 4, &yes, fields(nil), nil, 422), "Test failed")
	require.Len(t, link.probes, 2)
	link.err = nil

	// The audit trail records actions on the integration, never values.
	stored, err = opssettings.Read()
	require.NoError(t, err)
	var actions []string
	for _, e := range stored.Audit {
		if e.Kind == opssettings.FeishuKind {
			actions = append(actions, e.Action)
		}
	}
	require.Equal(t, []string{"test_failed", "test", "test", "save", "save", "save", "save"}, actions)
	b, err := json.Marshal(stored.Audit)
	require.NoError(t, err)
	require.NotContains(t, string(b), "topsecret")
	require.NotContains(t, string(b), "cli_app")

	// Disabling turns the integration off whatever the connection reports,
	// and keeps the stored settings and secret for a later re-enable.
	put("PUT", 4, &no, fields(nil), nil, 200)
	_, err = opssettings.LoadFeishu()
	require.Error(t, err)
	st = statusOf()
	require.Equal(t, false, st["enabled"])
	require.Equal(t, true, st["configured"])
	require.Equal(t, map[string]any{"state": "disabled"}, st["connection"])
	// A connection test still runs from the disabled settings, so an
	// administrator can check them before enabling the integration.
	put("POST", 5, &yes, fields(nil), nil, 200)
	require.Len(t, link.probes, 3)

	// Deleting turns the integration off and forgets the secret.
	require.Contains(t, call("DELETE", "/ops-settings", `{"revision":5,"kind":"feishu"}`, 200), `"items":[]`)
	stored, err = opssettings.Read()
	require.NoError(t, err)
	require.NotContains(t, stored.Items, opssettings.FeishuKind)
	_, err = opssettings.LoadFeishu()
	require.Error(t, err)
	require.Equal(t, map[string]any{"state": "disabled"}, statusOf()["connection"])

	// A route must point to the exact active registry entry. A deleted
	// entry can be retained unchanged while editing other settings.
	reg := projectregistry.New(t.TempDir())
	_, err = reg.EnsureDefault(t.Context())
	require.NoError(t, err)
	p, err := reg.Create(t.Context(), project.CreateInput{Name: "payments"})
	require.NoError(t, err)
	forProject := func(id, chat string) map[string]string {
		return fields(func(f map[string]string) {
			f["allowlist"] = `[{"project":"payments","projectId":"` + id + `","chatId":"` + chat + `","dag":"payments","step":"pay"}]`
		})
	}
	keyFields := map[string]string{"app_secret": "topsecret"}
	put("PUT", 6, &yes, forProject(p.ID, "oc_new"), keyFields, 400)
	op.session.approvalProjects = reg
	body = call("GET", projects, "", 200)
	require.Contains(t, body, p.ID)
	require.NotContains(t, body, "default")
	put("PUT", 6, &yes, forProject("wrong", "oc_new"), keyFields, 400)
	put("PUT", 6, &yes, forProject(p.ID, "oc_new"), keyFields, 200)
	_, err = reg.SetDeleting(t.Context(), p.ID, true)
	require.NoError(t, err)
	require.JSONEq(t, `{"projects":[]}`, call("GET", projects, "", 200))
	put("PUT", 7, &no, forProject(p.ID, "oc_other"), nil, 400)
	put("PUT", 7, &no, forProject(p.ID, "oc_new"), nil, 200)

	// The scoped editor never exposes other accounts or accepts a stale save.
	const access = "/ops-settings/feishu/access"
	admin.Role = model.RoleViewer
	call("GET", access+"?userId=u-bob", "", 403)
	call("PUT", access+"?dag=payments", `{"revision":8,"steps":[]}`, 403)
	admin.Role = model.RoleAdmin
	require.JSONEq(t, `{"revision":8,"openId":"ou_bob","steps":[],"projectId":""}`, call("GET", access+"?userId=u-bob", "", 200))
	call("PUT", access+"?userId=u-admin", `{"revision":8,"openId":"ou_bob"}`, 400)
	call("PUT", access+"?userId=u-admin", `{"revision":8,"openId":"ou_admin"}`, 200)
	call("PUT", access+"?userId=u-bob", `{"revision":8,"openId":""}`, 409)
	call("PUT", access+"?userId=u-bob", `{"revision":9,"openId":""}`, 200)
	_, err = reg.SetDeleting(t.Context(), p.ID, false)
	require.NoError(t, err)
	const scope = access + "?dag=payments&project=payments"
	require.JSONEq(t, `{"revision":10,"projectId":"`+p.ID+`","steps":["pay"],"openId":""}`, call("GET", scope, "", 200))
	call("PUT", scope, `{"revision":10,"projectId":"old","steps":[]}`, 409)
	call("PUT", scope, `{"revision":10,"projectId":"`+p.ID+`","steps":["pay","review"]}`, 200)
	call("PUT", access+"?dag=payments", `{"revision":11,"steps":["pay"]}`, 200)
	stored, err = opssettings.Read()
	require.NoError(t, err)
	savedItem := stored.Items[opssettings.FeishuKind]
	require.False(t, savedItem.Enabled)
	saved, err := opssettings.Feishu(savedItem)
	require.NoError(t, err)
	require.Equal(t, "topsecret", saved.AppSecret)
	require.Equal(t, map[string]string{"ou_admin": "u-admin"}, saved.Bindings)
	require.Len(t, saved.Routes, 3)
	chat, ok := saved.ApprovalChat("payments", p.ID, "payments", "pay")
	require.True(t, ok)
	require.Equal(t, "oc_new", chat)

	// Without the key file the status cannot be read.
	require.NoError(t, os.WriteFile(key, []byte(strings.Repeat("Y", 40)), 0600))
	call("GET", status, "", 503)
}
