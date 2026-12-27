// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api_test

import (
	"io"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/persis"
	"github.com/dagucloud/dagu/v2/internal/stepprogress"
	"github.com/dagucloud/dagu/v2/internal/test"
	"github.com/stretchr/testify/require"
)

func TestStepPhaseHistory(t *testing.T) {
	t.Parallel()
	server := test.SetupServer(t)
	ctx := server.Context
	dag := &ir.DAG{Name: "phase-test", Steps: []ir.Step{{Name: "main", Progress: true}, {Name: "legacy"}}}
	root := ir.NewDAGRunRef(dag.Name, "root")
	for _, runID := range []string{root.ID, "child"} {
		opts := persis.DAGRunCreateAttemptOptions{}
		if runID != root.ID {
			opts.RootDAGRun = root
		}
		attempt, err := server.DAGRunRepository.CreateAttempt(ctx, dag, time.Now(), runID, opts)
		require.NoError(t, err)
		log := filepath.Join(t.TempDir(), "main.out")
		require.NoError(t, os.WriteFile(log, []byte("raw log"), 0600))
		status := ir.InitialStatus(dag)
		status.DAGRunID, status.AttemptID, status.Root = runID, attempt.ID(), root
		status.Status = ir.Succeeded
		for _, node := range status.Nodes {
			node.Stdout = log // The disabled step must not read even a present snapshot.
			node.Status = ir.NodeSucceeded
		}
		if runID == root.ID {
			status.Nodes[0].SubRuns = []ir.SubDAGRun{{DAGRunID: "child", DAGName: dag.Name}}
		}
		require.NoError(t, attempt.Open(ctx))
		require.NoError(t, attempt.Write(ctx, status))
		require.NoError(t, attempt.Close(ctx))

		base := "/api/v1/dag-runs/phase-test/root"
		if runID != root.ID {
			base += "/sub-dag-runs/" + runID
		}
		client := server.Client()
		get := func(path string) api.Log {
			t.Helper()
			var body api.Log
			client.Get(base+"/steps/"+path).ExpectStatus(http.StatusOK).Send(t).Unmarshal(t, &body)
			return body
		}
		require.Nil(t, get("main/log?progress=true").Progress)
		first := stepprogress.NewRecorder(log, 1, nil, nil, nil)
		_, err = io.WriteString(first.Stdout, `::dagu::{"event":"phase_start","name":"prepare"}
::dagu::{"version":2,"event":"phase_start","id":"a","name":"parallel"}`)
		first.Finish(false)
		require.NoError(t, err)
		second := stepprogress.NewRecorder(log, 2, nil, nil, nil)
		_, err = io.WriteString(second.Stdout, `::dagu::{"event":"phase_start","name":"install"}
::dagu::{"version":2,"event":"phase_start","id":"a","name":"parallel"}
::dagu::{"event":"progress","current":26,"total":40,"message":"private detail"}
::dagu::{"version":2,"event":"progress","id":"a","current":2,"total":3}
::dagu::{"version":2,"event":"phase_end","id":"a","status":"failed"}
::dagu::{"event":"phase_end","name":"install","status":"success"}`)
		second.Finish(false)
		require.NoError(t, err)

		details := client.Get(base).ExpectStatus(http.StatusOK).Send(t)
		require.Contains(t, details.Body, "progressRevision")
		require.NotContains(t, details.Body, "private detail")
		old := get("main/log")
		require.Equal(t, "raw log", old.Content)
		require.Nil(t, old.Progress)
		require.Nil(t, get("legacy/log?progress=true").Progress)
		latest := get("main/log?progress=true")
		require.Empty(t, latest.Content)
		require.NotNil(t, latest.Progress)
		require.Equal(t, 2, latest.Progress.Attempt)
		require.Len(t, latest.Progress.Phases, 2)
		phase := latest.Progress.Phases[0]
		require.Nil(t, phase.Id)
		parallel := latest.Progress.Phases[1]
		require.Equal(t, "a", *parallel.Id)
		require.Equal(t, int64(2), *parallel.Current)
		require.Equal(t, api.StepPhaseStatusFailed, parallel.Status)
		require.Equal(t, "install", phase.Name)
		require.Equal(t, api.StepPhaseStatusSuccess, phase.Status)
		require.Equal(t, int64(26), *phase.Current)
		require.Equal(t, int64(40), *phase.Total)
		require.Equal(t, "private detail", *phase.Message)
		require.NotNil(t, phase.FinishedAt)

		prior := get("main/log?progress=true&progressAttempt=1").Progress
		require.NotNil(t, prior)
		require.Equal(t, 1, prior.Attempt)
		require.Equal(t, 2, prior.LatestAttempt)
		require.Len(t, prior.Phases, 2)
		require.Equal(t, "a", *prior.Phases[1].Id)
		require.Nil(t, prior.Phases[1].Current)
		require.Equal(t, api.StepPhaseStatusInterrupted, prior.Phases[1].Status)
		require.Equal(t, "prepare", prior.Phases[0].Name)
		require.Equal(t, api.StepPhaseStatusInterrupted, prior.Phases[0].Status)
		require.Nil(t, get("main/log?progress=true&progressAttempt=3").Progress)
		for _, query := range []string{"progressAttempt=1", "progress=true&progressAttempt=0", "progress=true&progressAttempt=-1"} {
			client.Get(base + "/steps/main/log?" + query).ExpectStatus(http.StatusBadRequest).Send(t)
		}
	}
}
