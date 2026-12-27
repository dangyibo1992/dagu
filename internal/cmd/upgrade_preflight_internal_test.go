// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package cmd

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/runtime/workspacebundle"
	"github.com/spf13/cobra"
	"github.com/stretchr/testify/require"
)

func preflightHome(t *testing.T) string {
	t.Helper()
	for _, kv := range os.Environ() {
		if name, _, _ := strings.Cut(kv, "="); strings.HasPrefix(name, "DAGU_") {
			t.Setenv(name, "")
		}
	}
	home := t.TempDir()
	preflightFile(t, filepath.Join(home, "data", "auth", "encryption_key"), "private-canary")
	return home
}

func preflightFile(t *testing.T, path, data string) {
	t.Helper()
	require.NoError(t, os.MkdirAll(filepath.Dir(path), 0700))
	require.NoError(t, os.WriteFile(path, []byte(data), 0600))
}

func preflightRun(t *testing.T, root, run string, st ir.DAGRunStatus, deps bool) string {
	t.Helper()
	st.Name, st.DAGRunID, st.AttemptID = "patch", run, "abc"
	st.Error = "private-canary"
	dir := filepath.Join(root, "patch", "dag-runs", "2026", "01", "02", "dag-run_20260102_120000Z_"+run, "a_20260102_120000_000Z_abc")
	data, err := json.Marshal(st)
	require.NoError(t, err)
	preflightFile(t, filepath.Join(dir, "status.jsonl"), string(data)+"\n")
	dag := ir.DAG{Name: "patch"}
	if deps {
		dag.Steps = []ir.Step{{Dependencies: []string{"private-canary.sh"}}}
	}
	data, err = json.Marshal(dag)
	require.NoError(t, err)
	preflightFile(t, filepath.Join(dir, "dag.json"), string(data))
	return dir
}

type preflightEntry struct {
	Modified int64
	Digest   [sha256.Size]byte
}

func preflightSnapshot(t *testing.T, home string) map[string]preflightEntry {
	t.Helper()
	files := map[string]preflightEntry{}
	require.NoError(t, filepath.WalkDir(home, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		// A Windows directory listing can return stale metadata after
		// writing children. Stat the path directly for both snapshots.
		info, err := os.Stat(path)
		if err != nil {
			return err
		}
		entry := preflightEntry{Modified: info.ModTime().UnixNano()}
		if !d.IsDir() {
			data, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			entry.Digest = sha256.Sum256(data)
		}
		files[path] = entry
		return nil
	}))
	return files
}

func runPreflight(t *testing.T, home string, exit int, args ...string) string {
	t.Helper()
	root := &cobra.Command{Use: "dagu"}
	root.AddCommand(Upgrade())
	root.SetArgs(append([]string{"upgrade", "preflight", "--dagu-home", home}, args...))
	var out, stderr bytes.Buffer
	root.SetOut(&out)
	root.SetErr(&stderr)
	err := root.ExecuteContext(t.Context())
	if exit == 0 {
		require.NoError(t, err, out.String())
	} else {
		var status *exitStatusError
		require.ErrorAs(t, err, &status, out.String())
		require.Equal(t, exit, status.ExitStatus(), out.String())
		require.NotContains(t, err.Error(), "private-canary")
	}
	require.NotContains(t, out.String()+stderr.String(), "private-canary")
	return out.String()
}

func TestUpgradePreflight(t *testing.T) {
	home := preflightHome(t)
	data := filepath.Join(home, "data")
	preflightFile(t, filepath.Join(data, "web-servers", "instance.json"), `{"instanceId":"ui","version":"1.2.3-fork.1","coordinator":"private-canary","url":"private-canary"}`)
	preflightFile(t, filepath.Join(data, "distributed", "workers", "one.json"), `{"workerId":"one","version":"v1.2.3","labels":{"host":"private-canary"}}`)
	preflightFile(t, filepath.Join(data, "distributed", "workers", "two.json"), `{"workerId":"two"}`)
	runs := filepath.Join(data, "dag-runs")
	waiting := ir.DAGRunStatus{Status: ir.Waiting, WorkerID: "one"}
	preflightRun(t, runs, "needs-review", waiting, true)
	preflightRun(t, runs, "human-task", waiting, false)
	preflightRun(t, runs, "local-wait", ir.DAGRunStatus{Status: ir.Waiting, WorkerID: "local"}, true)
	preflightRun(t, runs, "first-start", ir.DAGRunStatus{Status: ir.Queued}, false)
	preflightRun(t, runs, "retry", ir.DAGRunStatus{Status: ir.Queued, TriggerType: ir.TriggerTypeRetry}, false)
	preflightRun(t, runs, "resuming", ir.DAGRunStatus{Status: ir.Queued, Resume: true, Retried: &ir.RetriedOutcome{WorkerID: "one"}}, true)
	old := preflightRun(t, runs, "completed", waiting, true)
	preflightFile(t, filepath.Join(filepath.Dir(old), "a_20260102_120001_000Z_def", "status.jsonl"), "{\"name\":\"patch\",\"dagRunId\":\"completed\",\"attemptId\":\"def\",\"status\":4}\n")
	preflightFile(t, filepath.Join(filepath.Dir(old), ".a_20260102_120002_000Z_ghi", "status.jsonl"), "private-canary")
	before := preflightSnapshot(t, home)
	out := runPreflight(t, home, 2, "--format", "json")
	var report struct {
		Result     string
		Components []struct{ Role, ID, Version, State string }
		Findings   []struct{ Code, RunID string }
	}
	require.NoError(t, json.Unmarshal([]byte(out), &report))
	require.Equal(t, "blocked", report.Result)
	components := map[string]string{}
	for _, c := range report.Components {
		components[c.Role+"/"+c.ID] = c.Version + " " + c.State
	}
	require.Equal(t, "1.2.3-fork.1 recorded", components["server/ui"])
	require.Equal(t, "1.2.3-fork.1 recorded", components["coordinator/ui"])
	require.Equal(t, "v1.2.3 recorded", components["worker/one"])
	require.Equal(t, " unknown", components["worker/two"])
	require.Equal(t, " unknown", components["scheduler/"])
	var found []string
	for _, f := range report.Findings {
		found = append(found, f.Code+"/"+f.RunID)
	}
	require.ElementsMatch(t, []string{"missing_snapshot/needs-review", "queued_retry/retry", "queued_retry/resuming", "missing_snapshot/resuming"}, found)
	require.Equal(t, before, preflightSnapshot(t, home))
}

func TestUpgradePreflightSnapshotReadOnly(t *testing.T) {
	home := preflightHome(t)
	contents := "reviewed files"
	digest := workspacebundle.Digest([]byte(contents))
	st := ir.DAGRunStatus{Status: ir.Waiting, WorkerID: "one", WaitingBundle: &ir.WaitingBundle{Digest: digest, DAGPath: "patch.yaml"}}
	dir := preflightRun(t, filepath.Join(home, "data", "dag-runs"), "saved", st, true)
	path := filepath.Join(dir, ".waiting-files", digest[:2], digest+".tar.gz")
	require.Contains(t, runPreflight(t, home, 2), "missing_snapshot")
	preflightFile(t, path, "private-canary")
	require.Contains(t, runPreflight(t, home, 2), "invalid_snapshot")
	preflightFile(t, path, contents)
	then := time.Unix(123456, 0)
	require.NoError(t, os.Chtimes(path, then, then))
	before := preflightSnapshot(t, home)
	require.Contains(t, runPreflight(t, home, 0), "review")
	require.Contains(t, runPreflight(t, home, 3, "--strict", "--format", "json"), "unknown")
	require.Equal(t, before, preflightSnapshot(t, home))
}

func TestUpgradePreflightRefusesUnreadableInputs(t *testing.T) {
	home := preflightHome(t)
	empty := filepath.Join(home, "absent")
	require.Contains(t, runPreflight(t, empty, 2), "data_unreadable")
	require.NoDirExists(t, empty)
	key := filepath.Join(home, "data", "auth", "encryption_key")
	require.NoError(t, os.Remove(key))
	require.Contains(t, runPreflight(t, home, 2), "key_unavailable")
	require.NoFileExists(t, key)
	t.Setenv("DAGU_ENCRYPTION_KEY", "private-canary")
	require.Contains(t, runPreflight(t, home, 0), "environment")
	dir := preflightRun(t, filepath.Join(home, "data", "dag-runs"), "broken", ir.DAGRunStatus{Status: ir.Queued}, false)
	preflightFile(t, filepath.Join(dir, "status.jsonl"), "private-canary\n")
	require.Contains(t, runPreflight(t, home, 2), "status_unreadable")
	preflightFile(t, filepath.Join(home, "config.yaml"), "port: private-canary\n  broken: [")
	require.Contains(t, runPreflight(t, home, 2, "--format", "json"), "config_unreadable")
}
