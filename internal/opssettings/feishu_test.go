// SPDX-License-Identifier: GPL-3.0-or-later
package opssettings

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func feishuItem() Item {
	return Item{Kind: FeishuKind, Enabled: true, Fields: map[string]string{
		FeishuFieldAppID:     "cli_app",
		FeishuFieldTenantKey: "tenant_1",
		FeishuFieldChatID:    "oc_chat",
		FeishuFieldAllowlist: `[{"step":"pay","dag":"payments"},{"dag":"payments","step":"pay"},{"dag":"deploy","step":"release"}]`,
		FeishuFieldBindings:  `{"ou_alice":"user-alice","ou_bob":"user-bob"}`,
	}, Secrets: map[string]string{FeishuSecretApp: "app-secret"}}
}

func feishuStore(t *testing.T) {
	t.Helper()
	dir := t.TempDir()
	key := filepath.Join(dir, "key")
	require.NoError(t, os.WriteFile(key, []byte(strings.Repeat("K", 48)), 0600))
	t.Setenv("DAGU_OPS_DIR", dir)
	t.Setenv("DAGU_OPS_KEY_FILE", key)
}

func TestFeishuSettingsParse(t *testing.T) {
	s, err := Feishu(feishuItem())
	require.NoError(t, err)
	require.Equal(t, FeishuSettings{
		Platform:  "feishu",
		AppID:     "cli_app",
		TenantKey: "tenant_1",
		ChatID:    "oc_chat",
		AppSecret: "app-secret",
		Routes:    []FeishuRoute{{DAG: "deploy", Step: "release"}, {DAG: "payments", Step: "pay"}},
		Bindings:  map[string]string{"ou_alice": "user-alice", "ou_bob": "user-bob"},
	}, s)
}

func TestFeishuProjectRoutes(t *testing.T) {
	v := feishuItem()
	v.Fields[FeishuFieldAllowlist] = `[
		{"dag":"payments","step":"pay","chatId":"oc_override"},
		{"dag":"payments","step":"pay","project":"alpha","projectId":"p1","chatId":"oc_alpha"},
		{"dag":"payments","step":"pay","project":"beta","projectId":"p2"}
	]`
	s, err := Feishu(v)
	require.NoError(t, err)
	for _, tc := range []struct {
		project, id, chat string
		allowed           bool
	}{
		{"", "", "oc_override", true}, {"alpha", "p1", "oc_alpha", true}, {"beta", "p2", "", true},
		{"alpha", "p2", "", false}, {"alpha", "", "", false}, {"", "p1", "", false},
	} {
		chat, ok := s.ApprovalChat(tc.project, tc.id, "payments", "pay")
		require.Equal(t, tc.allowed, ok)
		require.Equal(t, tc.chat, chat)
	}
	for _, bad := range []string{
		`[{"dag":"x","step":"y","project":"a"}]`,
		`[{"dag":"x","step":"y","projectId":"p1"}]`,
		`[{"dag":"x","step":"y","project":"default","projectId":"p1"}]`,
		`[{"dag":"x","step":"y","chatId":"ou_person"}]`,
		`[{"dag":"x","step":"y","chatId":"oc_"}]`,
		`[{"dag":"x","step":"y","chatId":"oc_a"},{"dag":"x","step":"y","chatId":"oc_b"}]`,
	} {
		v.Fields[FeishuFieldAllowlist] = bad
		_, err := Feishu(v)
		require.Error(t, err, bad)
	}
}

func TestFeishuDefaultDeny(t *testing.T) {
	s, err := Feishu(feishuItem())
	require.NoError(t, err)
	require.True(t, s.Allows("payments", "pay"))
	// Only an exact workflow and step pair is allowed.
	for _, r := range [][2]string{{"payments", "release"}, {"deploy", "pay"}, {"Payments", "pay"}, {"payments", "pay "}, {"", "pay"}, {"payments", ""}} {
		require.False(t, s.Allows(r[0], r[1]), "%s/%s", r[0], r[1])
	}
	id, ok := s.User("ou_alice")
	require.True(t, ok)
	require.Equal(t, "user-alice", id)
	// An identity without an explicit binding is nobody.
	for _, openID := range []string{"ou_carol", "alice", "user-alice", ""} {
		_, ok = s.User(openID)
		require.False(t, ok, openID)
	}

	// An empty allowlist and empty bindings deny everything.
	bare := feishuItem()
	bare.Fields[FeishuFieldAllowlist], bare.Fields[FeishuFieldBindings] = "", ""
	s, err = Feishu(bare)
	require.NoError(t, err)
	require.Empty(t, s.Routes)
	require.Empty(t, s.Bindings)
	require.False(t, s.Allows("payments", "pay"))
	_, ok = s.User("ou_alice")
	require.False(t, ok)

	// Only an enabled, valid, stored integration loads; every other state
	// is an error a caller must deny on.
	feishuStore(t)
	_, err = LoadFeishu()
	require.Error(t, err)
	v := feishuItem()
	v.Enabled = false
	_, err = Commit(0, "admin", "save", v)
	require.NoError(t, err)
	_, err = LoadFeishu()
	require.Error(t, err)
	v.Enabled = true
	_, err = Commit(1, "admin", "save", v)
	require.NoError(t, err)
	s, err = LoadFeishu()
	require.NoError(t, err)
	require.Equal(t, "app-secret", s.AppSecret)
	require.Equal(t, 2, len(s.Routes))
}

func TestFeishuRejectsInvalid(t *testing.T) {
	cases := map[string]func(*Item){
		"missing secret":     func(v *Item) { delete(v.Secrets, FeishuSecretApp) },
		"blank secret":       func(v *Item) { v.Secrets[FeishuSecretApp] = " \t" },
		"nul in secret":      func(v *Item) { v.Secrets[FeishuSecretApp] = "a\x00b" },
		"missing app":        func(v *Item) { delete(v.Fields, FeishuFieldAppID) },
		"spaced app":         func(v *Item) { v.Fields[FeishuFieldAppID] = "cli app" },
		"missing tenant":     func(v *Item) { v.Fields[FeishuFieldTenantKey] = "" },
		"newline in chat":    func(v *Item) { v.Fields[FeishuFieldChatID] = "oc_chat\n" },
		"long chat":          func(v *Item) { v.Fields[FeishuFieldChatID] = strings.Repeat("a", 129) },
		"allowlist object":   func(v *Item) { v.Fields[FeishuFieldAllowlist] = `{"dag":"payments","step":"pay"}` },
		"allowlist null":     func(v *Item) { v.Fields[FeishuFieldAllowlist] = `null` },
		"allowlist unknown":  func(v *Item) { v.Fields[FeishuFieldAllowlist] = `[{"dag":"payments","step":"pay","input":true}]` },
		"allowlist no step":  func(v *Item) { v.Fields[FeishuFieldAllowlist] = `[{"dag":"payments"}]` },
		"allowlist blank":    func(v *Item) { v.Fields[FeishuFieldAllowlist] = `[{"dag":"payments","step":" "}]` },
		"allowlist trailing": func(v *Item) { v.Fields[FeishuFieldAllowlist] = `[{"dag":"payments","step":"pay"}] []` },
		"bindings array":     func(v *Item) { v.Fields[FeishuFieldBindings] = `["ou_alice"]` },
		"bindings null":      func(v *Item) { v.Fields[FeishuFieldBindings] = `null` },
		"bindings address":   func(v *Item) { v.Fields[FeishuFieldBindings] = `{"alice@example.com":"user-alice"}` },
		"bindings no user":   func(v *Item) { v.Fields[FeishuFieldBindings] = `{"ou_alice":""}` },
		"bindings padded":    func(v *Item) { v.Fields[FeishuFieldBindings] = `{"ou_alice":" user-alice"}` },
		"bindings twice":     func(v *Item) { v.Fields[FeishuFieldBindings] = `{"ou_alice":"user-alice","ou_bob":"user-alice"}` },
		"other kind":         func(v *Item) { v.Kind = "custom" },
	}
	for name, mutate := range cases {
		v := feishuItem()
		mutate(&v)
		_, err := Feishu(v)
		require.Error(t, err, name)
	}
}

func TestFeishuWatchNotifies(t *testing.T) {
	feishuStore(t)
	var secrets []string
	var kinds []string
	var removed []bool
	stop := Watch(func(c Change) {
		secrets = append(secrets, c.Item.Secrets[FeishuSecretApp])
		kinds = append(kinds, c.Kind)
		removed = append(removed, c.Removed)
	})
	defer stop()
	v := feishuItem()
	_, err := Commit(0, "admin", "save", v)
	require.NoError(t, err)
	// A rotation and a disable both reach the running integration at once.
	rotated := feishuItem()
	rotated.Secrets[FeishuSecretApp] = "rotated"
	_, err = Commit(1, "admin", "save", rotated)
	require.NoError(t, err)
	off := feishuItem()
	off.Enabled = false
	_, err = Commit(2, "admin", "save", off)
	require.NoError(t, err)
	// A test or a failed write changes nothing and notifies nobody.
	_, err = Commit(3, "admin", "test", off)
	require.NoError(t, err)
	_, err = Commit(99, "admin", "save", feishuItem())
	require.ErrorIs(t, err, ErrConflict)
	_, err = Commit(3, "admin", "delete", Item{Kind: FeishuKind})
	require.NoError(t, err)
	require.Equal(t, []string{"app-secret", "rotated", "app-secret", ""}, secrets)
	require.Equal(t, []string{FeishuKind, FeishuKind, FeishuKind, FeishuKind}, kinds)
	require.Equal(t, []bool{false, false, false, true}, removed)

	stop()
	_, err = Commit(4, "admin", "save", feishuItem())
	require.NoError(t, err)
	require.Len(t, secrets, 4)
}

func TestFeishuPlatformValidation(t *testing.T) {
	v := feishuItem()
	v.Fields["platform"] = "lark"
	s, err := Feishu(v)
	require.NoError(t, err)
	require.Equal(t, "lark", s.Platform)
	v.Fields["platform"] = "https://example.org"
	_, err = Feishu(v)
	require.Error(t, err)
}
