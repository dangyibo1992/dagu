// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package preflight

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/stretchr/testify/require"
)

func TestComponentRecordsAndKeyReadability(t *testing.T) {
	t.Setenv("DAGU_ENCRYPTION_KEY", "private-canary")
	data := t.TempDir()
	cfg := &config.Config{Paths: config.PathsConfig{
		DataDir: data, DAGRunsDir: filepath.Join(data, "dag-runs"),
		ServiceRegistryDir: filepath.Join(data, "registry"),
	}}
	cfg.Server.TLS = &config.TLSConfig{KeyFile: filepath.Join(data, "private-canary")}
	dir := filepath.Join(cfg.Paths.ServiceRegistryDir, "scheduler")
	require.NoError(t, os.MkdirAll(dir, 0700))
	require.NoError(t, os.WriteFile(filepath.Join(dir, "one.json"), []byte(`{"id":"sched","host":"private-canary","version":"https://private-canary"}`), 0600))
	require.NoError(t, os.WriteFile(filepath.Join(dir, "two.json"), []byte("private-canary"), 0600))
	report := Check(t.Context(), cfg)
	require.Equal(t, "blocked", report.Result)
	require.Equal(t, "environment", report.Key)
	require.Len(t, report.Findings, 1)
	require.Equal(t, "tls_unreadable", report.Findings[0].Code)
	require.Contains(t, report.Components, Component{Role: "scheduler", ID: "sched", State: "unknown"})
	b, err := json.Marshal(report)
	require.NoError(t, err)
	require.NotContains(t, string(b), "private-canary")
	require.NoError(t, os.WriteFile(cfg.Server.TLS.KeyFile, []byte("test"), 0600))
	require.Equal(t, "review", Check(t.Context(), cfg).Result)
}

func TestProjectHistory(t *testing.T) {
	t.Setenv("DAGU_ENCRYPTION_KEY", "test-key")
	dir := t.TempDir()
	cfg := &config.Config{ProjectsEnabled: true, Paths: config.PathsConfig{DataDir: dir, DAGRunsDir: filepath.Join(dir, "external"), ServiceRegistryDir: filepath.Join(dir, "registry")}}
	cfg.Paths.Explicit.DAGRunsDir = true
	require.Equal(t, "projects_unreadable", Check(t.Context(), cfg).Findings[0].Code)
	require.NoError(t, os.WriteFile(filepath.Join(dir, "projects.json"), []byte(`{"schema_version":2,"projects":[{"name":"default"},{"name":"blue"}]}`), 0600))
	blue, err := cfg.ProjectPaths("blue")
	require.NoError(t, err)
	lib, err := cfg.LibraryPaths("default")
	require.NoError(t, err)
	for _, root := range []string{blue.DAGRunsDir, lib.DAGRunsDir, filepath.Join(blue.OtherStateDir, "dag-runs-ephemeral")} {
		att := filepath.Join(root, "patch", "dag-runs", "2026", "01", "02", "dag-run_20260102_060000Z_parent", "sub", "child", "attempt_20260102_060000_000Z_abc")
		require.NoError(t, os.MkdirAll(att, 0700))
		require.NoError(t, os.WriteFile(filepath.Join(att, "status.jsonl"), []byte(`{"name":"patch","dagRunId":"child","status":5,"retried":{"status":2}}`+"\n"), 0600))
	}
	report := Check(t.Context(), cfg)
	require.Equal(t, 3, report.Runs)
	var projects []string
	for _, f := range report.Findings {
		require.Equal(t, "queued_retry", f.Code)
		require.Equal(t, "child", f.RunID)
		projects = append(projects, f.Project)
	}
	require.ElementsMatch(t, []string{"blue", "blue", "default/library"}, projects)
}
