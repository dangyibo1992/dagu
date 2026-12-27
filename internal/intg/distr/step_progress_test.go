// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package distr_test

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/service/coordinator"
	"github.com/dagucloud/dagu/v2/internal/serviceregistry"
	"github.com/dagucloud/dagu/v2/internal/stepprogress"
	"github.com/dagucloud/dagu/v2/internal/test"
	coordinatorv1 "github.com/dagucloud/dagu/v2/proto/coordinator/v1"
	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/proto"
)

// Drop two progress RPCs, then lose an acknowledgment after a successful
// write. Heartbeats and ordinary reports continue on the real coordinator.
type progressOutage struct {
	coordinator.Client
	sends  atomic.Int32
	lost   atomic.Bool
	leaked atomic.Bool
	last   atomic.Pointer[coordinatorv1.ReportStatusRequest]
}

const progressSecret = "private-progress-3876"

func (c *progressOutage) ReportStatusTo(ctx context.Context, owner serviceregistry.HostInfo, req *coordinatorv1.ReportStatusRequest) (*coordinatorv1.ReportStatusResponse, error) {
	if len(req.StepProgressSnapshots) == 0 {
		return c.Client.ReportStatusTo(ctx, owner, req)
	}
	for _, f := range req.StepProgressSnapshots {
		if strings.Contains(string(f.HistoryJson), progressSecret) {
			c.leaked.Store(true)
		}
	}
	if req.Status != nil {
		return c.Client.ReportStatusTo(ctx, owner, req)
	}
	if c.sends.Add(1) <= 2 {
		return nil, status.Error(codes.Unavailable, "progress unavailable")
	}
	resp, err := c.Client.ReportStatusTo(ctx, owner, req)
	if resp.GetStepProgressAccepted() {
		if !c.lost.Swap(true) {
			return nil, status.Error(codes.Unavailable, "acknowledgment lost")
		}
		c.last.Store(proto.Clone(req).(*coordinatorv1.ReportStatusRequest))
	}
	return resp, err
}

func TestWorkerStepProgressReconnect(t *testing.T) {
	parallelUnlessWindows(t)
	root := t.TempDir()
	release := filepath.Join(root, "release")
	reconnect := filepath.Join(root, "reconnect")
	key := filepath.Join(root, "key")
	require.NoError(t, os.WriteFile(key, []byte(progressSecret), 0600))
	start := `::dagu::{"event":"phase_start","name":"patch"}`
	end := `::dagu::{"event":"phase_end","name":"patch","status":"success"}`
	progress := test.ForOS(
		`echo '::dagu::{"event":"progress","current":26,"total":40,"message":"'"$DB_PW"'"}'`,
		`Write-Output ('::dagu::{"event":"progress","current":26,"total":40,"message":"' + $env:DB_PW + '"}')`,
	)
	script := test.JoinLines("echo '"+start+"'", progress, waitForReleaseFileScript(reconnect),
		`echo '::dagu::{"event":"progress","current":39,"total":40}'`,
		waitForReleaseFileScript(release), "echo '"+end+"'")
	f := newTestFixture(t, fmt.Sprintf(`
worker_selector: {type: test-worker}
secrets: [{name: DB_PW, provider: file, key: %q}]
shell: %s
steps:
  - id: patch
    progress: true
    run: |
%s
`, key, test.ForOS("sh", "powershell"), indentYAMLBlock(script, 6)), withWorkerCount(0), withLogPersistence())
	defer f.cleanup()
	defer func() { _ = os.WriteFile(release, nil, 0600) }()
	defer func() { _ = os.WriteFile(reconnect, nil, 0600) }()
	client := &progressOutage{Client: f.coordinatorClient}
	f.coordinatorClient = client
	f.workers = append(f.workers, f.setupWorkerMode("worker-1", map[string]string{"type": "test-worker"}, "", true, nil))
	require.NoError(t, f.enqueue())
	f.waitForQueued()
	f.startScheduler(30 * time.Second)
	live := f.waitForStatus(ir.Running, 20*time.Second)
	require.True(t, live.StepProgressSupported)
	require.Len(t, live.Nodes, 1)
	log := live.Nodes[0].Stdout
	var history stepprogress.History
	require.Eventually(t, func() bool {
		var err error
		history, err = stepprogress.Read(log, 0)
		return err == nil && len(history.Phases) == 1 && history.Phases[0].Current != nil && client.last.Load() != nil
	}, 12*time.Second, 100*time.Millisecond, "live snapshot did not recover")
	require.GreaterOrEqual(t, client.sends.Load(), int32(4))
	require.NotNil(t, history.ReportedAt)
	require.Equal(t, "running", history.Phases[0].Status)
	require.Equal(t, "*******", history.Phases[0].Message)
	require.Equal(t, int64(26), *history.Phases[0].Current)
	require.Equal(t, int64(40), *history.Phases[0].Total)

	// The acknowledgment retry cannot move the report time. Another
	// worker, attempt, project or step cannot use this run's claim.
	request := client.last.Load()
	revision := stepprogress.Revision(log)
	resp, err := client.Client.ReportStatus(t.Context(), request)
	require.NoError(t, err)
	require.True(t, resp.GetStepProgressAccepted())
	require.Equal(t, revision, stepprogress.Revision(log))
	for _, change := range []func(*coordinatorv1.ReportStatusRequest){
		func(r *coordinatorv1.ReportStatusRequest) { r.WorkerId = "another" },
		func(r *coordinatorv1.ReportStatusRequest) { r.StepProgressSnapshots[0].StepName = "absent" },
		func(r *coordinatorv1.ReportStatusRequest) { r.StepProgressSnapshots[0].AttemptId = "stale" },
		func(r *coordinatorv1.ReportStatusRequest) {
			r.Project = &coordinatorv1.ProjectScope{ProjectId: "another"}
		},
	} {
		wrong := proto.Clone(request).(*coordinatorv1.ReportStatusRequest)
		change(wrong)
		reply, _ := client.Client.ReportStatus(t.Context(), wrong)
		require.False(t, reply.GetStepProgressAccepted())
		require.Equal(t, revision, stepprogress.Revision(log))
	}
	// Disconnect the actual worker from its owner. A peer with the same
	// project stores must retain the first report and accept the next one.
	peer := f.coord.StartPeer(t)
	require.NotEqual(t, f.coord.Address(), peer.Address())
	require.NoError(t, f.coord.Stop())
	require.Equal(t, revision, stepprogress.Revision(log))
	require.NoError(t, os.WriteFile(reconnect, nil, 0600))
	require.Eventually(t, func() bool {
		next, err := stepprogress.Read(log, 0)
		return err == nil && len(next.Phases) == 1 && next.Phases[0].Current != nil &&
			*next.Phases[0].Current == 39 && next.Revision > history.Revision
	}, 15*time.Second, 100*time.Millisecond, "peer did not receive live progress")
	require.NoError(t, os.WriteFile(release, nil, 0600))
	completed := f.waitForStatus(ir.Succeeded, 20*time.Second)
	require.Equal(t, live.AttemptID, completed.AttemptID)
	require.Equal(t, log, completed.Nodes[0].Stdout)
	final, err := stepprogress.Read(log, 0)
	require.NoError(t, err)
	require.Len(t, final.Phases, 1)
	require.Equal(t, "success", final.Phases[0].Status)
	require.False(t, client.leaked.Load())
	resp, _ = client.Client.ReportStatus(t.Context(), request)
	require.False(t, resp.GetStepProgressAccepted())
}

func TestWorkerStepProgressRetry(t *testing.T) {
	parallelUnlessWindows(t)
	marker := filepath.Join(t.TempDir(), "first")
	start := `::dagu::{"event":"phase_start","name":"patch"}`
	fail := `::dagu::{"event":"phase_end","name":"patch","status":"failed","message":"retrying"}`
	end := `::dagu::{"event":"phase_end","name":"patch","status":"success","message":"done"}`
	script := test.JoinLines(
		"echo '"+start+"'",
		test.ForOS(
			fmt.Sprintf("if [ ! -f '%s' ]; then touch '%s'; echo '%s'; exit 1; fi", marker, marker, fail),
			fmt.Sprintf("if (-not (Test-Path '%s')) { New-Item -ItemType File -Path '%s' | Out-Null; Write-Output '%s'; exit 1 }", marker, marker, fail),
		),
		"echo '"+end+"'",
	)
	f := newTestFixture(t, fmt.Sprintf(`
worker_selector: {type: test-worker}
shell: %s
steps:
  - id: patch
    retry_policy: {limit: 1, interval_sec: 0}
    progress: true
    run: |
%s
`, test.ForOS("sh", "powershell"), indentYAMLBlock(script, 6)),
		withLogPersistence(), withIsolatedWorker(), withLabels(map[string]string{"type": "test-worker"}))
	defer f.cleanup()
	require.NoError(t, f.enqueue())
	f.waitForQueued()
	f.startScheduler(30 * time.Second)
	completed := f.waitForStatus(ir.Succeeded, 20*time.Second)
	require.True(t, completed.StepProgressSupported)
	require.Len(t, completed.Nodes, 1)
	log := completed.Nodes[0].Stdout
	for i, want := range []string{"failed", "success"} {
		history, err := stepprogress.Read(log, i+1)
		require.NoError(t, err)
		require.Equal(t, i+1, history.Attempt)
		require.Equal(t, 2, history.LatestAttempt)
		require.Len(t, history.Phases, 1)
		require.NotNil(t, history.ReportedAt)
		require.Equal(t, want, history.Phases[0].Status)
	}
}
