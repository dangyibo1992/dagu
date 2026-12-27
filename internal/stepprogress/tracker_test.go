// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package stepprogress

import (
	"encoding/json"
	"fmt"
	"io"
	"strings"
	"sync"
	"testing"

	"github.com/dagucloud/dagu/v2/internal/cmn/masking"
	"github.com/stretchr/testify/require"
)

func TestPhaseLifecycle(t *testing.T) {
	t.Parallel()

	var changes []bool
	tracker := NewTracker(nil, func(transition bool) { changes = append(changes, transition) })
	out := tracker.Stream()
	writeOutput(t, out, `::dagu::{"event":"progress","current":1,"total":1}
::dagu::{"event":"phase_end","name":"install","status":"success"}
::dagu::{"event":"phase_start","name":"install","message":"Preparing"}
::dagu::{"event":"phase_start","name":"install","message":"Duplicate"}
::dagu::{"event":"progress","name":"other","message":"Wrong phase"}
::dagu::{"event":"phase_end","name":"other","status":"failed"}
::dagu::{"event":"progress","current":26,"total":40,"message":"Applying updates"}
::dagu::{"event":"progress","current":26,"total":40}
`)
	before, truncated := tracker.Snapshot()
	require.False(t, truncated)
	require.Len(t, before, 1)
	require.Equal(t, "running", before[0].Status)
	require.Equal(t, "Applying updates", before[0].Message)
	require.Equal(t, int64(26), *before[0].Current)
	require.Equal(t, int64(40), *before[0].Total)
	require.False(t, before[0].StartedAt.IsZero())
	require.Nil(t, before[0].FinishedAt)

	writeOutput(t, out, `::dagu::{"event":"progress","message":"Waiting"}
::dagu::{"event":"phase_start","name":"verify"}
::dagu::{"event":"phase_end","name":"verify","status":"failed","message":"Pending updates"}
::dagu::{"event":"phase_start","name":"install"}
::dagu::{"event":"phase_end","name":"install","status":"skipped"}
`)
	out.Finish()
	tracker.Finish(false)
	phases, truncated := tracker.Snapshot()
	require.False(t, truncated)
	require.Len(t, phases, 3)
	for i, status := range []string{"interrupted", "failed", "skipped"} {
		p := phases[i]
		require.Equal(t, i+1, p.Sequence)
		require.Equal(t, status, p.Status)
		require.NotNil(t, p.FinishedAt)
		require.False(t, p.FinishedAt.Before(p.StartedAt))
	}
	require.Equal(t, "Waiting", phases[0].Message)
	require.Nil(t, phases[0].Current)
	require.Nil(t, phases[0].Total)
	require.Equal(t, phases[1].StartedAt, *phases[0].FinishedAt)
	require.Equal(t, "Pending updates", phases[1].Message)
	require.Equal(t, "install", phases[2].Name)
	require.Empty(t, phases[2].Message)
	require.Equal(t, []bool{true, false, false, true, true, true, true}, changes)
	require.Equal(t, "running", before[0].Status)
	require.Equal(t, int64(26), *before[0].Current)
}

func TestAttemptClosure(t *testing.T) {
	t.Parallel()

	for _, canceled := range []bool{false, true} {
		notifications := 0
		tracker := NewTracker(nil, func(transition bool) {
			require.True(t, transition)
			notifications++
		})
		out := tracker.Stream()
		writeOutput(t, out, `::dagu::{"event":"phase_start","name":"waiting"}`)
		out.Finish()
		tracker.Finish(canceled)
		tracker.Finish(!canceled)
		writeOutput(t, tracker.Stream(), "::dagu::{\"event\":\"phase_start\",\"name\":\"late\"}\n")
		phases, _ := tracker.Snapshot()
		require.Len(t, phases, 1)
		require.Equal(t, 1, phases[0].Sequence)
		require.NotNil(t, phases[0].FinishedAt)
		if canceled {
			require.Equal(t, "canceled", phases[0].Status)
		} else {
			require.Equal(t, "interrupted", phases[0].Status)
		}
		require.Equal(t, 2, notifications)
	}
}

func TestMasking(t *testing.T) {
	t.Parallel()

	m := masking.NewValueMasker([]string{"secret1", "secret2", "12345678"})
	tracker := NewTracker(m.MaskLogString, nil)
	out := tracker.Stream()
	writeOutput(t, out, `::dagu::{"event":"phase_start","name":"secret1","message":"\u0073ecret1"}
::dagu::{"event":"phase_start","name":"secret2"}
::dagu::{"event":"phase_end","name":"secret1","status":"failed"}
::dagu::{"event":"progress","message":"<script>secret1</script>"}
::dagu::{"event":"progress","current":1,"total":12345678}
`)
	phases, _ := tracker.Snapshot()
	require.Len(t, phases, 2)
	require.Equal(t, "interrupted", phases[0].Status)
	require.Equal(t, "running", phases[1].Status)
	require.Equal(t, masking.DefaultMaskString, phases[0].Name)
	require.Equal(t, masking.DefaultMaskString, phases[0].Message)
	require.Equal(t, "<script>*******</script>", phases[1].Message)
	require.Nil(t, phases[1].Current)
	require.Nil(t, phases[1].Total)
	b, err := json.Marshal(phases)
	require.NoError(t, err)
	require.NotContains(t, string(b), "secret")
	require.NotContains(t, string(b), "<script>")
	require.NotContains(t, string(b), "12345678")
}

func TestMaskExpansion(t *testing.T) {
	t.Parallel()

	m := masking.NewValueMasker([]string{"key"})
	tracker := NewTracker(m.MaskLogString, nil)
	out := tracker.Stream()
	writeOutput(t, out, `::dagu::{"event":"phase_start","name":"`+strings.Repeat("key ", 32)+`"}
::dagu::{"event":"phase_start","name":"safe"}
::dagu::{"event":"progress","message":"`+strings.Repeat("key ", 128)+`"}
`)
	phases, _ := tracker.Snapshot()
	require.Len(t, phases, 1)
	require.Equal(t, "safe", phases[0].Name)
	require.Empty(t, phases[0].Message)
}

func TestParallelProtocol(t *testing.T) {
	t.Parallel()
	for _, fields := range []string{
		`"id":"a"`, `"version":1,"id":"a"`, `"version":2`, `"version":3,"id":"a"`,
		`"version":2,"id":null`, `"version":2,"id":1`, `"version":2,"id":" "`,
		`"version":2,"id":"a","id":"b"`, `"version":2,"id":"a\n"`, `"version":2,"id":"\u202e"`,
		`"version":2,"id":"` + strings.Repeat("x", maxName+1) + `"`,
	} {
		for _, body := range []string{
			`"event":"phase_start","name":"same"`,
			`"event":"progress","message":"update"`,
			`"event":"phase_end","name":"same","status":"success"`,
		} {
			_, ok := parse([]byte("::dagu::{" + body + "," + fields + "}"))
			require.False(t, ok, fields)
		}
	}
}

func TestParallelPhasesWithLegacyReports(t *testing.T) {
	t.Parallel()
	mask := masking.NewValueMasker([]string{"secretA", "secretB"})
	tracker := NewTracker(mask.MaskLogString, nil)
	out := tracker.Stream()
	writeOutput(t, out, `::dagu::{"event":"phase_start","name":"same"}
::dagu::{"event":"phase_start","id":"secretA","name":"same","version":2}
::dagu::{"version":2,"event":"phase_start","id":"secretB","name":"same"}
::dagu::{"version":2,"event":"progress","id":"secretA","current":1,"total":3}
::dagu::{"version":2,"event":"progress","id":"secretB","name":"same","current":2,"total":4}
::dagu::{"version":1,"event":"progress","message":"legacy"}
::dagu::{"version":2,"event":"progress","message":"missing id"}
::dagu::{"version":2,"event":"phase_end","id":"absent","status":"success"}
::dagu::{"version":2,"event":"phase_end","id":"secretA","name":"other","status":"failed"}
::dagu::{"version":2,"event":"phase_start","id":"secretB","name":"other"}
::dagu::{"event":"phase_start","name":"next"}
`)
	before, _ := tracker.Snapshot()
	require.Len(t, before, 4)
	require.Equal(t, "interrupted", before[0].Status)
	require.Equal(t, "legacy", before[0].Message)
	require.NotEmpty(t, before[1].ID)
	require.Equal(t, before[1].ID, before[2].ID)
	require.Equal(t, int64(1), *before[1].Current)
	require.Equal(t, int64(2), *before[2].Current)
	writeOutput(t, out, `::dagu::{"version":2,"event":"phase_end","id":"secretB","status":"failed","message":"secretA"}
::dagu::{"version":2,"event":"phase_start","id":"secretB","name":"late"}
::dagu::{"version":2,"event":"progress","id":"secretB","message":"late"}
::dagu::{"version":2,"event":"phase_end","id":"secretB","status":"success"}
`)
	tracker.Finish(true)
	after, _ := tracker.Snapshot()
	require.Len(t, after, 4)
	require.Equal(t, "running", before[2].Status)
	require.Equal(t, "failed", after[2].Status)
	require.Equal(t, "canceled", after[1].Status)
	require.Equal(t, "canceled", after[3].Status)
	require.Equal(t, after[1].FinishedAt, after[3].FinishedAt)
	data, err := json.Marshal(after)
	require.NoError(t, err)
	require.NotContains(t, string(data), "secret")
	require.NotContains(t, string(data), "late")
}

func TestParallelCapacityProtectsActivePhases(t *testing.T) {
	t.Parallel()
	tracker := NewTracker(nil, nil)
	out := tracker.Stream()
	start := func(i int) {
		writeOutput(t, out, fmt.Sprintf(`::dagu::{"version":2,"event":"phase_start","id":"%d","name":"work"}`+"\n", i))
	}
	for i := range MaxPhases + 1 {
		start(i)
	}
	phases, truncated := tracker.Snapshot()
	require.True(t, truncated)
	require.Len(t, phases, MaxPhases)
	require.Equal(t, "0", phases[0].ID)
	writeOutput(t, out, `::dagu::{"version":2,"event":"phase_end","id":"1","status":"success"}
`)
	start(MaxPhases + 1)
	writeOutput(t, out, `::dagu::{"version":2,"event":"progress","id":"0","message":"still active"}
`)
	tracker.Finish(false)
	phases, truncated = tracker.Snapshot()
	require.True(t, truncated)
	require.Len(t, phases, MaxPhases)
	require.Equal(t, "still active", phases[0].Message)
	require.Equal(t, "2", phases[1].ID)
	require.Equal(t, MaxPhases+1, phases[MaxPhases-1].Sequence)
	for _, phase := range phases {
		require.Equal(t, "interrupted", phase.Status)
		require.NotNil(t, phase.FinishedAt)
	}
}

func TestConcurrentPhaseReports(t *testing.T) {
	t.Parallel()
	tracker := NewTracker(nil, nil)
	var wg sync.WaitGroup
	for i := 1; i <= 16; i++ {
		wg.Go(func() {
			out := tracker.Stream()
			defer out.Finish()
			_, _ = fmt.Fprintf(out, `::dagu::{"version":2,"event":"phase_start","name":"same","id":"%d"}`+"\n", i)
			for current := range 100 {
				_, _ = fmt.Fprintf(out, `::dagu::{"version":2,"event":"progress","id":"%d","current":%d,"total":%d}`+"\n", i, current, 100+i)
			}
			_, _ = fmt.Fprintf(out, `::dagu::{"version":2,"event":"phase_end","id":"%d","status":"success"}`, i)
		})
	}
	wg.Wait()
	tracker.Finish(false)
	phases, _ := tracker.Snapshot()
	require.Len(t, phases, 16)
	for _, p := range phases {
		require.Equal(t, "success", p.Status)
		require.Equal(t, int64(99), *p.Current)
		require.Equal(t, fmt.Sprint(*p.Total-100), p.ID)
	}
}

func TestHistoryBound(t *testing.T) {
	t.Parallel()

	tracker := NewTracker(nil, nil)
	out := tracker.Stream()
	const count = 2*MaxPhases + 3
	for i := 1; i <= count; i++ {
		writeOutput(t, out, fmt.Sprintf("::dagu::{\"event\":\"phase_start\",\"name\":\"phase-%d\"}\n", i))
		if i == MaxPhases {
			_, truncated := tracker.Snapshot()
			require.False(t, truncated)
		}
	}
	phases, truncated := tracker.Snapshot()
	require.True(t, truncated)
	require.Len(t, phases, MaxPhases)
	for i, p := range phases {
		sequence := count - MaxPhases + 1 + i
		require.Equal(t, sequence, p.Sequence)
		require.Equal(t, fmt.Sprintf("phase-%d", sequence), p.Name)
	}
	require.Equal(t, "running", phases[MaxPhases-1].Status)
}

func TestConcurrentStreams(t *testing.T) {
	t.Parallel()

	tracker := NewTracker(nil, nil)
	writeOutput(t, tracker.Stream(), "::dagu::{\"event\":\"phase_start\",\"name\":\"run\"}\n")
	var wg sync.WaitGroup
	for range 2 {
		wg.Go(func() {
			out := tracker.Stream()
			defer out.Finish()
			for i := range 5000 {
				_, _ = io.WriteString(out, fmt.Sprintf("::dagu::{\"event\":\"progress\",\"current\":%d,\"total\":5000}\n", i))
			}
		})
	}
	wg.Go(func() {
		for range 1000 {
			phases, _ := tracker.Snapshot()
			if current := phases[0].Current; current != nil && (*current < 0 || *current > *phases[0].Total) {
				t.Error("inconsistent progress snapshot")
				return
			}
		}
	})
	wg.Wait()
	phases, truncated := tracker.Snapshot()
	require.False(t, truncated)
	require.Len(t, phases, 1)
	require.Equal(t, int64(4999), *phases[0].Current)
}
