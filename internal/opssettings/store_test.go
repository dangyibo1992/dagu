// SPDX-License-Identifier: GPL-3.0-or-later
package opssettings

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestCalendarAudit(t *testing.T) {
	dir := t.TempDir()
	key := filepath.Join(dir, "key")
	require.NoError(t, os.WriteFile(key, []byte(strings.Repeat("x", 32)), 0600))
	t.Setenv("DAGU_OPS_DIR", dir)
	t.Setenv("DAGU_OPS_KEY_FILE", key)
	saved, err := Commit(0, "admin", "save", Item{Kind: "roles", Enabled: true})
	require.NoError(t, err)
	require.NoError(t, RecordCalendar("editor", "calendar_create", "cn", "test-change"))
	state, err := Read()
	require.NoError(t, err)
	require.Equal(t, saved.Revision, state.Revision)
	require.Equal(t, saved.AccessRevision, state.AccessRevision)
	require.Equal(t, saved.Items, state.Items)
	require.Len(t, state.Audit, 2)
	require.Equal(t, "test-change", state.Audit[0].Changes)
	require.Equal(t, "editor", state.Audit[0].Actor)
	raw, err := os.ReadFile(filepath.Join(dir, "settings.enc"))
	require.NoError(t, err)
	require.NotContains(t, string(raw), "test-change")
}

func TestReadLegacyOIDC(t *testing.T) {
	dir := t.TempDir()
	key := filepath.Join(dir, "key")
	require.NoError(t, os.WriteFile(key, []byte(strings.Repeat("x", 32)), 0600))
	t.Setenv("DAGU_OPS_DIR", dir)
	t.Setenv("DAGU_OPS_KEY_FILE", key)
	_, err := Commit(0, "admin", "save", Item{Kind: "oidc", Enabled: true, Fields: map[string]string{
		"allowedGroups": "legacy", "grants": "preserved",
	}})
	require.NoError(t, err)
	state, err := Read()
	require.NoError(t, err)
	require.Equal(t, map[string]string{"grants": "preserved"}, state.Items["oidc"].Fields)
}
