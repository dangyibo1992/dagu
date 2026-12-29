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
	"time"

	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/cmn/crypto"
	"github.com/dagucloud/dagu/v2/internal/cmn/fileutil"
	"github.com/dagucloud/dagu/v2/internal/cmn/gitmount"
	"github.com/dagucloud/dagu/v2/internal/connection"
	"github.com/dagucloud/dagu/v2/internal/gitsync"
	"github.com/dagucloud/dagu/v2/internal/persis/file"
	"github.com/dagucloud/dagu/v2/internal/project"
	"github.com/go-git/go-git/v5"
	"github.com/go-git/go-git/v5/plumbing"
	"github.com/go-git/go-git/v5/plumbing/object"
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

func TestSyncUnknownSource(t *testing.T) {
	t.Parallel()
	h := newProjectsHome(t, true)
	for _, args := range [][]string{
		{"status"}, {"pull"}, {"publish", "--all"}, {"discard", "daily", "--yes"},
		{"forget", "daily", "--yes"}, {"cleanup", "--yes"}, {"delete", "daily", "--yes"},
		{"mv", "daily", "nightly", "--yes"},
	} {
		command := append([]string{"sync", "--source=absent"}, args...)
		_, _, err := h.runDagu(t, []*cobra.Command{Sync()}, command...)
		assert.ErrorContains(t, err, "unknown Git source", args[0])
	}
	_, _, err := h.runDagu(t, []*cobra.Command{Sync()}, "sync", "status", "--source=../unsafe")
	assert.ErrorContains(t, err, "invalid Git source")
}

func TestSyncSourceLock(t *testing.T) {
	t.Parallel()
	h := newProjectsHome(t, true)
	data := filepath.Join(h.home, "data")
	lock, err := fileutil.TryLockFile(t.Context(), filepath.Join(data, gitsync.SettingsLockFile), 0o600)
	require.NoError(t, err)
	defer func() { require.NoError(t, lock.Unlock()) }()
	_, _, err = h.runDagu(t, []*cobra.Command{Sync()}, "sync", "status")
	assert.ErrorIs(t, err, fileutil.ErrLocked)
}

func TestSyncSourceSelection(t *testing.T) {
	t.Parallel()
	h := newProjectsHome(t, true)
	content, err := os.ReadFile(h.config)
	require.NoError(t, err)
	content = append(content, `
git_sync:
  enabled: true
  repository: https://example.com/primary.git
  branch: main
  path: workflows
  repositories:
    - id: managed
      enabled: true
      repository: https://example.com/managed.git
`...)
	require.NoError(t, os.WriteFile(h.config, content, 0600))
	ctx, err := NewContext(h.command(t, "sync", "default"), nil)
	require.NoError(t, err)
	settings, err := file.NewProjectSettings(ctx.Config, ctx.serverStores, project.DefaultName)
	require.NoError(t, err)
	store, err := settings.GitSyncStore()
	require.NoError(t, err)
	data := ctx.Config.Paths.DataDir
	require.NoError(t, store.SaveSource(ctx, gitsync.Source{ID: "ops", Config: &gitsync.Config{
		Enabled: true, Repository: "https://example.com/ops.git", Branch: "release",
	}}))
	require.NoError(t, store.SaveSource(ctx, gitsync.Source{ID: "old"}))
	require.NoError(t, gitmount.Set(data, "ops", true))
	require.NoError(t, gitmount.Set(data, "detached", false))
	h.file(t, "primary.yaml")
	for _, id := range []string{"ops", "managed", "old", "detached"} {
		h.file(t, "repos/"+id+"/daily.yaml")
	}
	ctx.Command.Flags().String("source", "default", "")
	status := func(id string) *gitsync.OverallStatus {
		t.Helper()
		require.NoError(t, ctx.Command.Flags().Set("source", id))
		svc, err := newSyncService(ctx)
		require.NoError(t, err)
		result, err := readSyncStatus(ctx, svc)
		require.NoError(t, err)
		return result
	}
	_, excluded, err := selectSyncSource(ctx, "default")
	require.NoError(t, err)
	assert.ElementsMatch(t, []string{"workflows/repos/ops", "workflows/repos/managed", "workflows/repos/old", "workflows/repos/detached"}, excluded)
	main := status("default")
	require.Contains(t, main.Items, "primary")
	for _, id := range []string{"ops", "managed", "old", "detached"} {
		assert.NotContains(t, main.Items, "repos/"+id+"/daily")
	}
	ops := status("ops")
	assert.Equal(t, "release", ops.Branch)
	assert.Contains(t, ops.Items, "daily")
	assert.NotContains(t, ops.Items, "primary")
	assert.FileExists(t, filepath.Join(gitsync.SourceStateDir(data, "ops"), "gitsync", "state.json"))
	_, _, err = h.runDagu(t, []*cobra.Command{Sync()}, "sync", "status", "--source", "managed")
	require.ErrorContains(t, err, "start the server")
	require.NoError(t, store.SaveSource(ctx, gitsync.Source{ID: "managed", Managed: true}))
	require.NoError(t, gitmount.Set(data, "managed", true))
	managed := status("managed")
	assert.Equal(t, "https://example.com/managed.git", managed.Repository)
	require.Contains(t, managed.Items, "daily")
	_, _, err = h.runDagu(t, []*cobra.Command{Sync()}, "sync", "status", "--source", "managed")
	require.NoError(t, err)
	// An edit to a deployment file cannot bypass the server's path checks.
	ctx.Config.GitSync.Repositories[0].Repository = ctx.Config.GitSync.Repository
	_, _, err = selectSyncSource(ctx, "managed")
	require.ErrorContains(t, err, "overlap")
	_, _, err = selectSyncSource(ctx, "default")
	require.ErrorContains(t, err, "overlap")
	require.NoError(t, gitmount.Set(data, "ops", false))
	_, _, err = h.runDagu(t, []*cobra.Command{Sync()}, "sync", "status", "--source", "ops")
	assert.ErrorContains(t, err, "start the server")
}

func TestSyncSourcePull(t *testing.T) {
	t.Parallel()
	remote := func(names ...string) string {
		t.Helper()
		root := t.TempDir()
		repo, err := git.PlainInit(root, false)
		require.NoError(t, err)
		require.NoError(t, repo.Storer.SetReference(plumbing.NewSymbolicReference(plumbing.HEAD, plumbing.NewBranchReferenceName("main"))))
		wt, err := repo.Worktree()
		require.NoError(t, err)
		for _, name := range names {
			full := filepath.Join(root, filepath.FromSlash(name))
			require.NoError(t, os.MkdirAll(filepath.Dir(full), 0o750))
			require.NoError(t, os.WriteFile(full, []byte("steps: []\n"), 0o600))
			_, err = wt.Add(name)
			require.NoError(t, err)
		}
		_, err = wt.Commit("add workflows", &git.CommitOptions{
			Author: &object.Signature{Name: "Test", Email: "test@example.com", When: time.Now()},
		})
		require.NoError(t, err)
		return root
	}
	h := newProjectsHome(t, false)
	content, err := os.ReadFile(h.config)
	require.NoError(t, err)
	content = append(content, fmt.Sprintf(`
git_sync:
  repositories:
    - id: infra
      enabled: true
      repository: %q
      path: nested
`, remote("nested/infra.yaml"))...)
	require.NoError(t, os.WriteFile(h.config, content, 0600))
	ctx, err := NewContext(h.command(t, "sync", ""), nil)
	require.NoError(t, err)
	settings, err := file.NewProjectSettings(ctx.Config, ctx.serverStores, project.DefaultName)
	require.NoError(t, err)
	store, err := settings.GitSyncStore()
	require.NoError(t, err)
	require.NoError(t, store.Save(ctx, &gitsync.Config{
		Enabled: true, Repository: remote("workflows/primary.yaml", "workflows/repos/infra/wrong.yaml", "workflows/repos/retired/wrong.yaml"), Branch: "main", Path: "workflows",
	}))
	require.NoError(t, store.SaveSource(ctx, gitsync.Source{ID: "infra", Managed: true}))
	require.NoError(t, gitmount.Set(ctx.Config.Paths.DataDir, "infra", true))
	require.NoError(t, gitmount.Set(ctx.Config.Paths.DataDir, "retired", false))
	_, _, err = h.runDagu(t, []*cobra.Command{Sync()}, "sync", "pull")
	require.NoError(t, err)
	assert.FileExists(t, filepath.Join(h.dags, "primary.yaml"))
	assert.NoFileExists(t, filepath.Join(h.dags, "repos", "infra", "wrong.yaml"))
	assert.NoFileExists(t, filepath.Join(h.dags, "repos", "retired", "wrong.yaml"))
	_, _, err = h.runDagu(t, []*cobra.Command{Sync()}, "sync", "pull", "--source", "infra")
	require.NoError(t, err)
	assert.FileExists(t, filepath.Join(h.dags, "repos", "infra", "infra.yaml"))
	assert.NoFileExists(t, filepath.Join(h.dags, "infra.yaml"))
}
