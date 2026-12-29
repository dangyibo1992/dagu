// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package gitsync_test

import (
	"context"
	"os"
	"path"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/dagucloud/dagu/v2/internal/gitsync"
)

func TestMountedSource(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	root := t.TempDir()
	remotePath := filepath.Join(root, "upstream")
	repo := initPullExternalTestRepo(t, remotePath)
	for _, name := range []string{
		"build.yml", "scripts/test.sh", "wiki.yaml", "a2a/test.yaml", "wiki/page.md",
		"docs/intro.md", "skills/a/SKILL.md", "calendars/us.yaml", "inventory/hosts.json", "base.yaml",
	} {
		commitPullExternalTestFile(t, repo, remotePath, "flows/"+name, "steps: []\n", name)
	}
	data := filepath.Join(root, "clone")
	clonePullExternalTestRepo(ctx, t, data, remotePath)
	dags := filepath.Join(root, "project")
	dir := filepath.Join(dags, "repos", "tools")
	cfg := &gitsync.Config{Enabled: true, Repository: remotePath, Branch: "main", Path: "flows", PushEnabled: true}
	var locked []string
	lock := func(_ context.Context, paths []string, f func() error) error {
		locked = append(locked, paths...)
		return f()
	}
	svc := gitsync.NewService(cfg, dir, filepath.Join(dags, "wiki"), "", data,
		gitsync.WithDAGFileLocks(lock), gitsync.WithSourceMount(dags, "tools"))
	_, err := svc.Pull(ctx)
	require.NoError(t, err)
	assert.ElementsMatch(t, []string{
		filepath.Join(dir, "build.yaml"), filepath.Join(dir, "build.yml"),
		filepath.Join(dir, "wiki.yaml"), filepath.Join(dir, "wiki.yml"),
	}, locked)
	require.FileExists(t, filepath.Join(dir, "scripts", "test.sh"))
	require.FileExists(t, filepath.Join(dir, "build.yml"))
	assert.NoDirExists(t, filepath.Join(dags, "wiki"))
	for _, name := range []string{"a2a", "wiki", "docs", "skills", "calendars", "inventory"} {
		assert.NoDirExists(t, filepath.Join(dir, name))
	}
	require.NoError(t, os.MkdirAll(filepath.Join(dir, "calendars"), 0750))
	require.NoError(t, os.WriteFile(filepath.Join(dir, "calendars", "local.yaml"), []byte("local"), 0600))
	status, err := svc.GetStatus(ctx)
	require.NoError(t, err)
	assert.Len(t, status.Items, 3)
	assert.Contains(t, status.Items, "build")
	assert.Contains(t, status.Items, "scripts/test.sh")
	require.Error(t, svc.Move(ctx, "scripts/test.sh", "wiki/test.sh", "", false))
	inventory := *cfg
	inventory.InventoryPath = "flows/inventory/hosts.json"
	require.ErrorContains(t, svc.UpdateConfig(ctx, &inventory), "only the primary")
	// A local edit must survive an upstream change in this binding.
	file := filepath.Join(dir, "build.yml")
	require.NoError(t, os.WriteFile(file, []byte("name: local\n"), 0600))
	commitPullExternalTestFile(t, repo, remotePath, "flows/build.yml", "name: remote\n", "new")
	result, err := svc.Pull(ctx)
	require.NoError(t, err)
	assert.Contains(t, result.Conflicts, "build")
	got, err := os.ReadFile(file)
	require.NoError(t, err)
	assert.Equal(t, "name: local\n", string(got))
}

func TestReserveMount(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	root := t.TempDir()
	remote := filepath.Join(root, "remote")
	repo := initPullExternalTestRepo(t, remote)
	commitPullExternalTestFile(t, repo, remote, "flows/repos/old/job.yml", "steps: []\n", "existing")
	data := filepath.Join(root, "data")
	clonePullExternalTestRepo(ctx, t, data, remote)
	dags := filepath.Join(root, "dags")
	cfg := &gitsync.Config{Enabled: true, Repository: remote, Branch: "main", Path: "flows", PushEnabled: true}
	var exclusions []string
	svc := gitsync.NewService(cfg, dags, "", "", data, gitsync.WithExcludedPaths(func(*gitsync.Config) ([]string, error) { return exclusions, nil }))
	_, err := svc.Pull(ctx)
	require.NoError(t, err)
	for _, invalid := range []string{"repos/default", "repos/../escape", "repos/", "ops", "repos/old"} {
		require.Error(t, gitsync.ReserveMount(svc, invalid, func() error { t.Fatal("must not register"); return nil }))
	}
	file := filepath.Join(dags, "repos", "old", "job.yml")
	require.FileExists(t, file)
	require.NoError(t, os.Remove(file))
	require.ErrorContains(t, gitsync.ReserveMount(svc, "repos/old", func() error { t.Fatal("tracked but missing"); return nil }), "already tracks")
	require.NoError(t, gitsync.ReserveMount(svc, "repos/ops", func() error {
		exclusions = []string{path.Join(cfg.Path, "repos/ops")}
		return nil
	}))
	commitPullExternalTestFile(t, repo, remote, "flows/repos/ops/job.yaml", "steps: []\n", "collision")
	_, err = svc.Pull(ctx)
	require.NoError(t, err)
	assert.NoFileExists(t, filepath.Join(dags, "repos", "ops", "job.yaml"))
	require.ErrorContains(t, svc.Move(ctx, "repos/old/job", "repos/ops/job", "rename", false), "leaves out")
}

func TestMountSymlink(t *testing.T) {
	t.Parallel()
	for _, name := range []string{"repos", "repos/tools"} {
		t.Run(name, func(t *testing.T) {
			dags := t.TempDir()
			dir := filepath.Join(dags, "repos", "tools")
			link := filepath.Join(dags, name)
			require.NoError(t, os.MkdirAll(filepath.Dir(link), 0750))
			if err := os.Symlink(t.TempDir(), link); err != nil {
				t.Skipf("cannot create test symlink: %v", err)
			}
			require.Error(t, gitsync.CheckMount(dags, "repos/tools"))
			cfg := &gitsync.Config{Enabled: true, Repository: "github.com/acme/tools", Branch: "main"}
			svc := gitsync.NewService(cfg, dir, "", "", t.TempDir(), gitsync.WithSourceMount(dags, "tools"))
			_, err := svc.GetStatus(t.Context())
			require.ErrorContains(t, err, "symlink")
			_, err = svc.Pull(t.Context())
			require.ErrorContains(t, err, "symlink")
		})
	}
}

func TestMountParent(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	root := t.TempDir()
	remote := filepath.Join(root, "remote")
	repo := initPullExternalTestRepo(t, remote)
	commitPullExternalTestFile(t, repo, remote, "repos", "file", "parent shadow")
	data := filepath.Join(root, "data")
	clonePullExternalTestRepo(ctx, t, data, remote)
	dags := filepath.Join(root, "dags")
	cfg := &gitsync.Config{Enabled: true, Repository: remote, Branch: "main"}
	svc := gitsync.NewService(cfg, dags, "", "", data, gitsync.WithExcludedPaths(func(*gitsync.Config) ([]string, error) { return []string{"repos/tools"}, nil }))
	_, err := svc.Pull(ctx)
	require.NoError(t, err)
	assert.NoFileExists(t, filepath.Join(dags, "repos"))
}
