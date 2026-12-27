// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package distr_test

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/launcher"
	"github.com/dagucloud/dagu/v2/internal/test"
	"github.com/stretchr/testify/require"
)

// A retry dispatches the same child to a separate worker. The stored arguments
// are for display only, so the parent must send the secret again.
func TestSubDAG_WorkerRetryWithMaskedParams(t *testing.T) {
	parallelUnlessWindows(t)

	const secret = "fixture-secret-d3a9"
	dir := t.TempDir()
	key := filepath.Join(dir, "key.txt")
	seen := filepath.Join(dir, "seen.txt")
	require.NoError(t, os.WriteFile(key, []byte(secret), 0o600))
	// Only record a successful comparison, never the value. Fail once to
	// force a retry after both the child status and its outputs are stored.
	check := test.ForOS(
		fmt.Sprintf(`[ "$PW" = "$(cat %s)" ] || exit 2
if [ ! -f %[2]s ]; then echo ok > %[2]s; exit 1; fi
echo ok >> %[2]s`, test.PosixQuote(key), test.PosixQuote(seen)),
		fmt.Sprintf(`if ($env:PW -cne (Get-Content -Raw -LiteralPath %s)) { exit 2 }
if (!(Test-Path -LiteralPath %[2]s)) { Set-Content -LiteralPath %[2]s -Value ok; exit 1 }
Add-Content -LiteralPath %[2]s -Value ok`, test.PowerShellQuote(key), test.PowerShellQuote(seen)),
	)
	publish := test.ForOS(`echo "region=$REGION token=$PW"`, `Write-Output "region=$env:REGION token=$env:PW"`)
	f := newTestFixture(t, fmt.Sprintf(`
worker_selector: {type: parent}
secrets: [{name: DB_PW, provider: file, key: %q}]
steps:
  - id: call
    action: dag.run
    with: {dag: child, params: {PW: "${DB_PW}", REGION: west}}
---
name: child
worker_selector: {type: child}
params: [{name: PW, default: ""}, {name: REGION, default: ""}]
shell: %s
steps:
  - id: publish
    run: |
      %s
    output: RESULT
  - id: verify
    depends: publish
    run: |
%s
`, key, test.ForOS("sh", "powershell"), publish, indentYAMLBlock(check, 6)), withWorkerCount(0), withCoordinatorEnabled())
	defer f.cleanup()
	f.workers = append(f.workers,
		f.setupWorkerMode("parent-worker", map[string]string{"type": "parent"}, "", true, nil),
		f.setupWorkerMode("child-worker", map[string]string{"type": "child"}, "", true, nil),
	)

	checkRecords := func(parent ir.DAGRunStatus) string {
		t.Helper()
		call := requireNodeByID(t, parent, "call")
		require.Len(t, call.SubRuns, 1)
		run := call.SubRuns[0]
		attempt, err := f.coord.DAGRunRepository.FindSubAttempt(f.coord.Context, parent.DAGRun(), run.DAGRunID)
		require.NoError(t, err)
		child, err := attempt.ReadStatus(f.coord.Context)
		require.NoError(t, err)
		require.Equal(t, "child-worker", child.WorkerID)
		require.Equal(t, parent.Status, child.Status)
		require.True(t, child.MaskedParams)
		outputs, err := attempt.ReadOutputs(f.coord.Context)
		require.NoError(t, err)
		require.NotNil(t, outputs)
		for _, record := range []any{parent, child, outputs} {
			data, err := json.Marshal(record)
			require.NoError(t, err)
			require.False(t, strings.Contains(string(data), secret), "secret in stored %T", record)
		}
		require.Contains(t, run.Params, "*******")
		want := []string{"PW=*******", "REGION=west"}
		require.ElementsMatch(t, want, child.ParamsList)
		require.Equal(t, "region=west token=*******", outputs.Outputs["result"])
		var params []string
		require.NoError(t, json.Unmarshal([]byte(outputs.Metadata.Params), &params))
		require.ElementsMatch(t, want, params)
		return run.DAGRunID
	}

	builder := launcher.NewSubCmdBuilder(f.coord.Config)
	require.Error(t, f.runCommand(asUser(builder.Start(f.dagWrapper.DAG, launcher.StartOptions{Quiet: true}))))
	first := f.requireRanOn(ir.Failed, "parent-worker")
	childID := checkRecords(first)
	f.waitForRunReleasedFromWorkers(first.DAGRunID, 10*time.Second)
	require.NoError(t, f.runCommand(asUser(builder.Retry(f.dagWrapper.DAG, launcher.RetryOptions{DAGRunID: first.DAGRunID}))))
	retried := f.requireRanOn(ir.Succeeded, "parent-worker")
	require.Equal(t, first.DAGRunID, retried.DAGRunID)
	require.NotEqual(t, first.AttemptID, retried.AttemptID)
	require.Equal(t, childID, checkRecords(retried))
	contents, err := os.ReadFile(seen)
	require.NoError(t, err)
	require.Equal(t, []string{"ok", "ok"}, strings.Fields(string(contents)))
}
