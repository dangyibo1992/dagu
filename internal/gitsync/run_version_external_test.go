// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package gitsync_test

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/cmn/gitmount"
	"github.com/dagucloud/dagu/v2/internal/gitsync"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/persis"
	persisfile "github.com/dagucloud/dagu/v2/internal/persis/file"
	"github.com/dagucloud/dagu/v2/internal/project"
	"github.com/stretchr/testify/require"
)

func TestRunDefinitionVersion(t *testing.T) {
	t.Parallel()
	const original = "name: display\nsteps: []\n"
	env := newPullExternalPushTestAt(t, "flows", []pullExternalTestFile{{path: "flows/source.yml", content: original}})
	cfg := &config.Config{}
	cfg.Paths.DAGsDir, cfg.Paths.DataDir = env.dagsDir, env.dataDir
	cfg.Paths.DAGRunsDir = filepath.Join(env.dataDir, "dag-runs")
	repo := persisfile.NewDAGRunRepository(cfg)
	source := filepath.Join(env.dagsDir, "source.yml")
	dag := &ir.DAG{Name: "display", SourceFile: source, YamlData: []byte(original)}
	ctx := t.Context()
	save := func(id, want string) {
		t.Helper()
		attempt, err := repo.CreateAttempt(ctx, dag, time.Now(), id, persis.DAGRunCreateAttemptOptions{})
		require.NoError(t, err)
		require.NoError(t, attempt.Open(ctx))
		status := ir.DAGRunStatus{Name: dag.Name, DAGRunID: id, Status: ir.Running, AttemptID: attempt.ID()}
		require.NoError(t, attempt.Write(ctx, status))
		require.NoError(t, attempt.Close(ctx))
		attempt, err = repo.FindAttempt(ctx, ir.NewDAGRunRef(dag.Name, id))
		require.NoError(t, err)
		require.NoError(t, attempt.Open(ctx))
		status.Status = ir.Succeeded
		require.NoError(t, attempt.Write(ctx, status))
		require.NoError(t, attempt.Close(ctx))
		saved, err := attempt.ReadStatus(ctx)
		require.NoError(t, err)
		require.Equal(t, gitsync.ComputeContentHash(dag.YamlData), saved.DefinitionHash)
		require.Equal(t, want, saved.GitCommit)
		require.Equal(t, "source", saved.DAGDefinitionID())
	}
	save("synced", env.baseHead.String())
	// The sync service has not scanned the edit. Even its "synced" state
	// and an unchanged file on disk cannot certify different execution bytes.
	dag.YamlData = []byte(original + "# edited\n")
	save("edited", "")
	dag.YamlData = []byte(original)
	require.NoError(t, os.WriteFile(source, []byte(original+"# unsaved\n"), 0600))
	save("stale-cache", "")
	require.NoError(t, os.WriteFile(source, dag.YamlData, 0600))
	dag.SourceFile = filepath.Join(t.TempDir(), "source.yml")
	require.NoError(t, os.WriteFile(dag.SourceFile, dag.YamlData, 0600))
	save("outside", "")
	dag.SourceFile = source
	env.advanceRemote(t)
	_, err := env.svc.Pull(ctx)
	require.NoError(t, err)
	first, err := repo.FindAttempt(ctx, ir.NewDAGRunRef(dag.Name, "synced"))
	require.NoError(t, err)
	saved, err := first.ReadStatus(ctx)
	require.NoError(t, err)
	require.Equal(t, env.baseHead.String(), saved.GitCommit)

	// Even a state file reporting an edited version as synced cannot
	// associate its contents with a different Git blob.
	manager := gitsync.NewStateManager(env.dataDir)
	state, err := manager.Load()
	require.NoError(t, err)
	dag.YamlData = []byte(original + "# different\n")
	require.NoError(t, os.WriteFile(source, dag.YamlData, 0600))
	state.Items["source"].LastSyncedHash = gitsync.ComputeContentHash(dag.YamlData)
	require.NoError(t, manager.Save(state))
	save("wrong-blob", "")
}

func TestRunVersionProjects(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	root := t.TempDir()
	cfg := &config.Config{ProjectsEnabled: true}
	cfg.Core.SkipExamples = true
	cfg.Paths.DAGsDir = filepath.Join(root, "dags")
	cfg.Paths.DataDir = filepath.Join(root, "data")
	cfg.Paths.ProjectsDir = filepath.Join(root, "projects")
	server := persisfile.NewServerStores(cfg)
	const yaml = "steps: []\n"
	for _, name := range []string{project.DefaultName, "weather"} {
		stores, err := persisfile.NewProjectStores(ctx, cfg, server, project.Project{Name: name}, persisfile.ProjectStoreOptions{})
		require.NoError(t, err)
		dataDir := stores.Paths.StateDir
		if name == project.DefaultName {
			dataDir = cfg.Paths.DataDir
		}
		remote := filepath.Join(root, name+"-repo")
		gitRepo := initPullExternalTestRepo(t, remote)
		head := commitPullExternalTestFile(t, gitRepo, remote, "same.yaml", yaml, name)
		clonePullExternalTestRepo(ctx, t, dataDir, remote)
		svc := gitsync.NewService(&gitsync.Config{Enabled: true, Repository: remote, Branch: "main"}, stores.Paths.DAGsDir, "", "", dataDir)
		_, err = svc.Pull(ctx)
		require.NoError(t, err)
		dag := &ir.DAG{Name: "same", Location: filepath.Join(stores.Paths.DAGsDir, "same.yaml"), YamlData: []byte(yaml)}
		attempt, err := stores.DAGRunRepository.CreateAttempt(ctx, dag, time.Now(), "run", persis.DAGRunCreateAttemptOptions{})
		require.NoError(t, err)
		require.NoError(t, attempt.Open(ctx))
		snapshot, err := attempt.ReadDAG(ctx)
		require.NoError(t, err)
		require.Equal(t, head.String(), snapshot.GitCommit)
		require.Empty(t, dag.GitCommit)
		report := ir.DAGRunStatus{Name: "same", DAGRunID: "run", DefinitionDigest: ir.DefinitionDigest([]byte("other")), GitCommit: "untrusted"}
		require.NoError(t, attempt.Write(ctx, report))
		require.NoError(t, attempt.Close(ctx))
		saved, err := attempt.ReadStatus(ctx)
		require.NoError(t, err)
		require.Empty(t, saved.GitCommit)
		require.Empty(t, saved.DefinitionHash)
	}
}

func TestRunVersionSource(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	root := t.TempDir()
	data := filepath.Join(root, "data")
	dags := filepath.Join(root, "dags")
	lookup := gitsync.NewDefinitionLookup(dags, data)
	const yaml = "steps: []\n"
	pull := func(id, stateDir, localDir, file string, opts ...gitsync.ServiceOption) string {
		t.Helper()
		remote := filepath.Join(root, id+"-repo")
		repo := initPullExternalTestRepo(t, remote)
		head := commitPullExternalTestFile(t, repo, remote, "flows/"+file, yaml, id)
		clonePullExternalTestRepo(ctx, t, stateDir, remote)
		cfg := &gitsync.Config{Enabled: true, Repository: remote, Branch: "main", Path: "flows"}
		_, err := gitsync.NewService(cfg, localDir, "", "", stateDir, opts...).Pull(ctx)
		require.NoError(t, err)
		return head.String()
	}
	// A pre-existing repos/<id> tree still belongs to the primary until a
	// mount is registered. Its cached commit must never certify the mount.
	primary := pull("default", data, dags, "repos/build/tasks/deploy.yaml")
	mount := filepath.Join(dags, "repos", "build")
	dag := &ir.DAG{SourceFile: filepath.Join(mount, "tasks", "deploy.yaml"), YamlData: []byte(yaml)}
	check := func(expected string) {
		t.Helper()
		hash, commit := lookup(dag)
		require.Equal(t, gitsync.ComputeContentHash(dag.YamlData), hash)
		require.Equal(t, expected, commit)
	}
	check(primary)
	require.NoError(t, gitmount.Set(data, "build", true))
	check("")
	require.NoError(t, os.Remove(dag.SourceFile))
	head := pull("build", gitsync.SourceStateDir(data, "build"), mount, "tasks/deploy.yaml", gitsync.WithSourceMount(dags, "build"))
	require.NotEqual(t, primary, head)
	check(head)
	dag.YamlData = []byte(yaml + "# edited\n")
	check("")
	dag.YamlData = []byte(yaml)
	require.NoError(t, gitmount.Set(data, "build", false))
	check("")
}
