// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package frontend

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/cmn/gitmount"
	"github.com/dagucloud/dagu/v2/internal/gitsync"
	persisfile "github.com/dagucloud/dagu/v2/internal/persis/file"
	"github.com/dagucloud/dagu/v2/internal/project"
)

func TestProjectSourceIsolation(t *testing.T) {
	ctx := t.Context()
	p, projects := startProjectSyncs(t, &config.Config{}, map[string]*gitsync.Config{"source": nil, "other": nil})
	ops := p.sourcesFor(projects["source"])
	other := p.sourcesFor(projects["other"])
	remote := t.TempDir()
	initSyncRemote(t, remote, "workflows/verify.yaml")
	update := func(c *gitsync.Config) error {
		*c = gitsync.Config{Enabled: true, Repository: remote, Branch: "main", Path: "workflows"}
		return nil
	}
	require.Error(t, ops.CreateSource(ctx, "../outside", update))
	require.NoError(t, ops.CreateSource(ctx, "infra", update))
	require.Error(t, ops.CreateSource(ctx, "infra", update))
	require.Error(t, other.CreateSource(ctx, "infra", update))
	_, err := other.OpenSource(ctx, "infra")
	require.Error(t, err)
	svc, err := ops.OpenSource(ctx, "infra")
	require.NoError(t, err)
	_, err = svc.Pull(ctx)
	require.NoError(t, err)
	running, err := p.lookup(projects["source"])
	require.NoError(t, err)
	file := filepath.Join(running.stores.Paths.DAGsDir, "repos", "infra", "verify.yaml")
	require.FileExists(t, file)
	require.NoFileExists(t, filepath.Join(running.stores.Paths.DAGsDir, "verify.yaml"))
	_, err = svc.Publish(ctx, "verify", "publish", true)
	require.Error(t, err)
	before, err := svc.GetConfig(ctx)
	require.NoError(t, err)
	require.NoError(t, ops.DeleteSource(ctx, "infra"))
	require.FileExists(t, file)
	_, err = svc.Pull(ctx)
	require.Error(t, err)
	require.Error(t, ops.CreateSource(ctx, "infra", update))
	require.NoError(t, os.Remove(file))
	require.NoError(t, ops.CreateSource(ctx, "infra", update))
	_, err = svc.Pull(context.Background())
	require.Error(t, err)
	recreated, err := ops.OpenSource(ctx, "infra")
	require.NoError(t, err)
	after, err := recreated.GetConfig(ctx)
	require.NoError(t, err)
	require.NotEqual(t, before.PullTarget(), after.PullTarget())
	_, err = recreated.Pull(gitsync.WithPullTarget(ctx, before.PullTarget()))
	require.EqualError(t, err, "git sync target changed")
}

func TestSourceRestart(t *testing.T) {
	ctx := t.Context()
	cfg := &config.Config{}
	cfg.Paths.DAGsDir = t.TempDir()
	cfg.Paths.DataDir = t.TempDir()
	defaults, err := persisfile.NewProjectSettings(cfg, persisfile.NewServerStores(cfg), project.DefaultName)
	require.NoError(t, err)
	mainRepo, infraRepo, appRepo := t.TempDir(), t.TempDir(), t.TempDir()
	initSyncRemote(t, mainRepo, "platform.yaml", "repos/infra/should-not-appear.yaml")
	initSyncRemote(t, infraRepo, "infra.yaml")
	initSyncRemote(t, appRepo, "apps.yaml")
	primary := &gitsync.Config{Enabled: true, Repository: mainRepo, Branch: "main"}
	managed := []config.GitSyncRepository{{ID: "infra", GitSyncConfig: config.GitSyncConfig{Enabled: true, Branch: "main", Repository: infraRepo}}}
	start := func(items []config.GitSyncRepository) (sourceResolver, gitsync.Service) {
		s := &sourceSet{ctx: ctx, projectName: project.DefaultName, dags: cfg.Paths.DAGsDir, state: cfg.Paths.DataDir, data: cfg.Paths.DataDir, open: defaults.GitSyncStore}
		require.NoError(t, s.load(primary, items))
		svc := gitsync.NewService(primary, s.dags, "", "", s.state, gitsync.WithExcludedPaths(s.excluded))
		s.primary = func() gitsync.Service { return svc }
		t.Cleanup(s.stop)
		return func() (*sourceSet, error) { return s, nil }, svc
	}
	sources, main := start(managed)
	update := func(c *gitsync.Config) error {
		c.Repository = appRepo
		c.Enabled = true
		c.PushEnabled = true
		return nil
	}
	require.NoError(t, sources.CreateSource(ctx, "apps", update))
	created, err := sources.OpenSource(ctx, "apps")
	require.NoError(t, err)
	initial, err := created.GetConfig(ctx)
	require.NoError(t, err)
	require.Error(t, sources.DeleteSource(ctx, "infra"))
	infra, err := sources.OpenSource(ctx, "infra")
	require.NoError(t, err)
	_, _, err = infra.UpdateConfig(ctx, update)
	require.Error(t, err)
	_, err = infra.Pull(ctx)
	require.NoError(t, err)
	_, err = main.Pull(ctx)
	require.NoError(t, err)
	require.FileExists(t, filepath.Join(cfg.Paths.DAGsDir, "platform.yaml"))
	require.NoFileExists(t, filepath.Join(cfg.Paths.DAGsDir, "repos", "infra", "should-not-appear.yaml"))
	set, _ := sources()
	set.stop()
	sources, main = start(managed)
	list, err := sources.ListSources(ctx)
	require.NoError(t, err)
	require.Len(t, list, 2)
	apps, err := sources.OpenSource(ctx, "apps")
	require.NoError(t, err)
	_, err = apps.Pull(gitsync.WithPullTarget(ctx, initial.PullTarget()))
	require.NoError(t, err)
	status, err := main.GetStatus(ctx)
	require.NoError(t, err)
	require.Len(t, status.Items, 1)
	require.FileExists(t, filepath.Join(cfg.Paths.DAGsDir, "repos", "apps", "apps.yaml"))
	set, _ = sources()
	set.stop()
	sources, main = start(nil)
	list, err = sources.ListSources(ctx)
	require.NoError(t, err)
	require.Len(t, list, 1)
	mounts, err := gitmount.Read(cfg.Paths.DataDir)
	require.NoError(t, err)
	require.Equal(t, map[string]bool{"infra": false, "apps": true}, mounts)
	_, err = main.Pull(ctx)
	require.NoError(t, err)
	require.FileExists(t, filepath.Join(cfg.Paths.DAGsDir, "repos", "infra", "infra.yaml"))
	require.NoFileExists(t, filepath.Join(cfg.Paths.DAGsDir, "repos", "infra", "should-not-appear.yaml"))
}
