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
