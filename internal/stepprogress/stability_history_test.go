// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

//go:build stability

package stepprogress

import (
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"testing"
	"testing/synctest"
	"time"

	"github.com/stretchr/testify/require"
)

// A long-running outer phase must survive eviction of completed inner phases.
// Keep only the last worker snapshot while offline and replay older data after
// reconnecting. Time is virtual; stream parsing and disk reads/writes are real.
func TestStabilityWeekOfProgress(t *testing.T) {
	const minutes = 7 * 24 * 60
	path := filepath.Join(t.TempDir(), "step.out")
	synctest.Test(t, func(t *testing.T) {
		var latest History
		recorder := NewRemoteRecorder(1, true, nil, func(h History) { latest = h })
		defer recorder.Finish(false)
		writeOutput(t, recorder.Stdout, `::dagu::{"version":2,"event":"phase_start","id":"root","name":"week"}`+"\n")
		time.Sleep(time.Second)
		synctest.Wait()
		require.Len(t, latest.Phases, 1)
		first, err := json.Marshal(latest)
		require.NoError(t, err)
		require.NoError(t, SaveRemote(path, first, 1, true))
		for i := 1; i <= minutes; i++ {
			writeOutput(t, recorder.Stderr, fmt.Sprintf(`::dagu::{"version":2,"event":"phase_start","id":"tick-%[1]d","name":"poll"}
::dagu::{"version":2,"event":"phase_end","id":"tick-%[1]d","status":"success"}
`, i))
			writeOutput(t, recorder.Stdout, fmt.Sprintf(`::dagu::{"version":2,"event":"progress","id":"root","current":%d,"total":%d}
`, i, minutes))
			time.Sleep(time.Minute)
			synctest.Wait()
			if len(latest.Phases) != min(1+i, MaxPhases) || latest.Truncated != (i+1 > MaxPhases) ||
				latest.Phases[0].ID != "root" || latest.Phases[0].Status != "running" ||
				latest.Phases[0].Current == nil || *latest.Phases[0].Current != int64(i) {
				t.Fatalf("incorrect retained history at minute %d (phases=%d truncated=%v)", i, len(latest.Phases), latest.Truncated)
			}
		}
		writeOutput(t, recorder.Stdout, `::dagu::{"version":2,"event":"phase_end","id":"root","status":"success"}`)
		recorder.Finish(false)
		final, err := json.Marshal(latest)
		require.NoError(t, err)
		require.LessOrEqual(t, len(final), MaxRemoteBytes)
		require.NoError(t, SaveRemote(path, final, 1, true))
		h, err := Read(path, 0)
		require.NoError(t, err)
		require.True(t, h.Gap)
		require.True(t, h.Truncated)
		require.Len(t, h.Phases, 200)
		root := h.Phases[0]
		require.Equal(t, "root", root.ID)
		require.Equal(t, "success", root.Status)
		require.NotNil(t, root.FinishedAt)
		require.GreaterOrEqual(t, root.FinishedAt.Sub(root.StartedAt), 7*24*time.Hour)
		for i, p := range h.Phases[1:] {
			tick := minutes - (MaxPhases - 2) + i
			require.Equal(t, fmt.Sprintf("tick-%d", tick), p.ID)
			require.Equal(t, tick+1, p.Sequence)
			require.Equal(t, "success", p.Status)
		}
		time.Sleep(time.Hour)
		require.NoError(t, SaveRemote(path, first, 1, true))
		require.NoError(t, SaveRemote(path, final, 1, true))
		replayed, err := Read(path, 0)
		require.NoError(t, err)
		require.Equal(t, h, replayed, "late packets must not refresh receipt time or reopen a phase")
		t.Logf("virtual_minutes=%d phases_started=%d retained=%d revision=%d final_bytes=%d", minutes, minutes+1, len(h.Phases), h.Revision, len(final))
	})
}

// A disconnected worker can outlive the whole retention window. Advancing
// the attempt must remove old files, even across a multi-attempt gap.
func TestStabilityContinuousReconnect(t *testing.T) {
	path := filepath.Join(t.TempDir(), "step.out")
	for attempt := 1; attempt <= 150; attempt++ {
		if attempt > 100 && attempt <= 140 {
			continue
		}
		var updates []History
		rec := NewRemoteRecorder(attempt, true, nil, func(h History) { updates = append(updates, h) })
		writeOutput(t, rec.Stdout, fmt.Sprintf(`::dagu::{"event":"phase_start","name":"check-%d"}`, attempt))
		rec.Finish(false)
		// Deliver the reset frame too, so a gap can only come from the outage.
		for _, update := range updates {
			data, err := json.Marshal(update)
			require.NoError(t, err)
			require.NoError(t, SaveRemote(path, data, attempt, true))
		}
		h, err := Read(path, 0)
		require.NoError(t, err)
		require.Equal(t, attempt, h.Attempt)
		require.Equal(t, attempt == 141, h.Gap, "attempt %d", attempt)
		entries, err := os.ReadDir(filepath.Dir(snapshotPath(path, 0)))
		require.NoError(t, err)
		expected := min(10, attempt)
		if attempt > 140 {
			expected = attempt - 140
		}
		require.Len(t, entries, expected, "attempt %d", attempt)
	}
	_, err := Read(path, 140)
	require.ErrorIs(t, err, fs.ErrNotExist)
	for i := 141; i <= 150; i++ {
		h, err := Read(path, i)
		require.NoError(t, err)
		require.Equal(t, 141, h.EarliestAttempt)
		require.Equal(t, 150, h.LatestAttempt)
		require.Len(t, h.Phases, 1)
		require.Equal(t, fmt.Sprintf("check-%d", i), h.Phases[0].Name)
	}
}
