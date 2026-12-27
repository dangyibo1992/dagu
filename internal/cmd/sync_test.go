// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package cmd

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/cmn/crypto"
	"github.com/dagucloud/dagu/v2/internal/connection"
	"github.com/dagucloud/dagu/v2/internal/gitsync"
	"github.com/dagucloud/dagu/v2/internal/persis/file"
	"github.com/dagucloud/dagu/v2/internal/project"
	"github.com/spf13/cobra"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// The sync commands run the default project's git sync with the settings
// set in the UI, unless config.yaml sets them, with projects on or off.
func TestGitSyncSettings(t *testing.T) {
	t.Parallel()
	for _, projects := range []bool{true, false} {
		t.Run(fmt.Sprintf("projects=%t", projects), func(t *testing.T) {
			t.Parallel()
			checkGitSyncSettings(t, projects)
		})
	}
}

func checkGitSyncSettings(t *testing.T, projects bool) {
	cfg := runtimeStoresConfig(t)
	cfg.ProjectsEnabled = projects
	server := file.NewServerStores(cfg)
	settings, err := file.NewProjectSettings(cfg, server, project.DefaultName)
	require.NoError(t, err)
	store, err := settings.GitSyncStore()
	require.NoError(t, err)
	require.NoError(t, store.Save(t.Context(), &gitsync.Config{
		Enabled: true, Repository: "https://example.com/acme/dags.git", Branch: "main",
		Auth: gitsync.AuthConfig{Type: gitsync.AuthTypeToken, Token: "secret"},
	}))
	ctx := &Context{Context: t.Context(), Config: cfg, serverStores: server}

	stored, err := gitSyncSettings(ctx)
	require.NoError(t, err)
	assert.Equal(t, "https://example.com/acme/dags.git", stored.Repository)
	assert.Equal(t, "secret", stored.Auth.Token)
	assert.False(t, stored.FromConfigFile)

	cfg.GitSync = config.GitSyncConfig{Enabled: true, Repository: "https://example.com/acme/other.git", Branch: "main"}
	fromConfig, err := gitSyncSettings(ctx)
	require.NoError(t, err)
	assert.Equal(t, "https://example.com/acme/other.git", fromConfig.Repository)
	assert.True(t, fromConfig.FromConfigFile)
}

// Settings whose credentials do not decrypt with the server's key, as after
// the key changed, still read without them, as on the server.
func TestGitSyncSettingsUndecryptable(t *testing.T) {
	t.Parallel()
	cfg := runtimeStoresConfig(t)
	settings, err := file.NewProjectSettings(cfg, file.NewServerStores(cfg), project.DefaultName)
	require.NoError(t, err)
	store, err := settings.GitSyncStore()
	require.NoError(t, err)
	require.NoError(t, store.Save(t.Context(), &gitsync.Config{
		Enabled: true, Repository: "https://example.com/acme/dags.git", Branch: "main",
		Auth: gitsync.AuthConfig{Type: gitsync.AuthTypeToken, Token: "secret"},
	}))
	otherKey := base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32))
	require.NoError(t, os.WriteFile(crypto.KeyFile(cfg.Paths.DataDir), []byte(otherKey), 0o600))

	ctx := &Context{Context: t.Context(), Config: cfg, serverStores: file.NewServerStores(cfg)}
	stored, err := gitSyncSettings(ctx)
	require.NoError(t, err)
	assert.True(t, stored.Enabled)
	assert.Empty(t, stored.Auth.Token)
}

// A sync through a GitHub connection is refused while connections are off,
// as the server refuses it.
func TestSyncConnectionsOff(t *testing.T) {
	t.Parallel()
	cfg := runtimeStoresConfig(t)
	settings, err := file.NewProjectSettings(cfg, file.NewServerStores(cfg), project.DefaultName)
	require.NoError(t, err)
	store, err := settings.GitSyncStore()
	require.NoError(t, err)
	require.NoError(t, store.Save(t.Context(), &gitsync.Config{
		Enabled: true, Repository: "https://github.com/acme/dags.git", Branch: "main",
		Auth: gitsync.AuthConfig{Type: gitsync.AuthTypeConnection, Connection: "github-acme"},
	}))

	ctx := &Context{Context: t.Context(), Config: cfg, serverStores: file.NewServerStores(cfg), project: defaultProject()}
	_, err = newSyncService(ctx)
	require.ErrorIs(t, err, connection.ErrDisabled)
}

func TestSyncProjectSelection(t *testing.T) {
	t.Parallel()
	h := newProjectsHome(t, true)
	for _, args := range [][]string{
		{"status"}, {"pull"}, {"publish", "--all"}, {"discard", "daily", "--yes"},
		{"forget", "daily", "--yes"}, {"cleanup", "--yes"}, {"delete", "daily", "--yes"},
		{"mv", "daily", "nightly", "--yes"},
	} {
		command := append([]string{"sync"}, args...)
		_, _, err := h.runDagu(t, []*cobra.Command{Sync()}, append(command, "--project=weather")...)
		assert.ErrorContains(t, err, `project "weather"`, args[0])
	}
	// The default project still reaches its own settings.
	_, _, err := h.runDagu(t, []*cobra.Command{Sync()}, "sync", "status", "--project=default")
	assert.ErrorContains(t, err, "git sync is off for the default project")
}

func TestSyncUnreadableStatus(t *testing.T) {
	t.Parallel()
	h := newProjectsHome(t, true)
	settings, err := os.ReadFile(h.config)
	require.NoError(t, err)
	settings = append(settings, "git_sync:\n  enabled: true\n  repository: https://example.com/unused.git\n  branch: main\n  auth:\n    token: unused\n"...)
	require.NoError(t, os.WriteFile(h.config, settings, 0o600))
	dir := filepath.Join(h.home, "data", "gitsync")
	require.NoError(t, os.MkdirAll(dir, 0o750))
	require.NoError(t, os.WriteFile(filepath.Join(dir, "state.json"), []byte("{"), 0o600))
	for _, args := range [][]string{
		{"status"}, {"publish", "--all"}, {"cleanup", "--dry-run"},
		{"delete", "--all-missing", "--dry-run"}, {"mv", "pending", "moved", "--dry-run"},
	} {
		_, _, err := h.runDagu(t, []*cobra.Command{Sync()}, append([]string{"sync", "--project=default"}, args...)...)
		assert.ErrorContains(t, err, "failed to parse state file", args[0])
	}
}
