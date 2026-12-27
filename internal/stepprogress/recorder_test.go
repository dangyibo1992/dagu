// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package stepprogress

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestParallelSnapshotSize(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "step.out")
	// JSON escapes each '<' as six bytes. Fill all fields in every row.
	rec := NewRecorder(path, 1, nil, nil, nil)
	for i := range MaxPhases {
		id := fmt.Sprintf("%s%03d", strings.Repeat("<", maxName-3), i)
		writeOutput(t, rec.Stdout, fmt.Sprintf(`::dagu::{"version":2,"id":"%s","event":"phase_start","name":"%s","message":"%s"}
::dagu::{"version":2,"id":"%s","event":"progress","current":9223372036854775807,"total":9223372036854775807}
`, id, strings.Repeat("<", maxName), strings.Repeat("<", maxMessage), id))
	}
	rec.Finish(false)
	history, err := Read(path, 0)
	require.NoError(t, err)
	require.Len(t, history.Phases, MaxPhases)
	require.Equal(t, "interrupted", history.Phases[MaxPhases-1].Status)
}

func TestSavedAttempts(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "step.out")
	require.Empty(t, Revision(path))
	first := NewRecorder(path, 1, nil, nil, nil)
	writeOutput(t, first.Stdout, "ordinary output\n")
	first.Finish(false)
	require.Empty(t, Revision(path))
	_, err := Read(path, 0)
	require.ErrorIs(t, err, fs.ErrNotExist)

	second := NewRecorder(path, 2, nil, nil, nil)
	writeOutput(t, second.Stderr, `::dagu::{"event":"phase_start","name":"install"}`)
	second.Finish(true)
	second.Finish(false)
	rev := Revision(path)
	require.NotEmpty(t, rev)

	invalidated := make(chan struct{}, 1)
	third := NewRecorder(path, 3, nil, nil, func() { invalidated <- struct{}{} })
	third.Finish(false)
	require.Len(t, invalidated, 1)
	require.NotEqual(t, rev, Revision(path))

	// Read through the filesystem alone, with no living recorder or log file.
	for _, attempt := range []int{0, 1, 2, 3} {
		result, err := Read(path, attempt)
		require.NoError(t, err)
		require.Equal(t, 3, result.LatestAttempt)
		if attempt == 0 {
			attempt = 3
		}
		require.Equal(t, attempt, result.Attempt)
		if attempt == 2 {
			require.Len(t, result.Phases, 1)
			require.Equal(t, "canceled", result.Phases[0].Status)
			require.NotNil(t, result.Phases[0].FinishedAt)
		} else {
			require.Equal(t, []Phase{}, result.Phases)
		}
	}
	for _, attempt := range []int{-1, 4} {
		_, err := Read(path, attempt)
		require.ErrorIs(t, err, fs.ErrNotExist)
	}
	_, err = Read("", 0)
	require.ErrorIs(t, err, fs.ErrNotExist)
}

func TestCoalescedProgress(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "step.log")
	changes := make(chan time.Time, 16)
	r := NewRecorder(path, 1, nil, nil, func() { changes <- time.Now() })
	defer r.Finish(false)
	wait := func() time.Time {
		t.Helper()
		select {
		case when := <-changes:
			return when
		case <-time.After(5 * time.Second):
			t.Fatal("no snapshot notification")
			return time.Time{}
		}
	}
	writeOutput(t, r.Stdout, "::dagu::{\"event\":\"phase_start\",\"name\":\"a\"}\n")
	start := wait()
	rev := Revision(path)
	require.NotEmpty(t, rev)
	for i := 0; i <= 40; i++ {
		writeOutput(t, r.Stdout, fmt.Sprintf("::dagu::{\"event\":\"progress\",\"current\":%d,\"total\":40}\n", i))
	}
	update := wait()
	require.GreaterOrEqual(t, update.Sub(start), updateInterval)
	require.NotEqual(t, rev, Revision(path))
	live, err := Read(path, 0)
	require.NoError(t, err)
	require.Len(t, live.Phases, 1)
	require.Equal(t, "running", live.Phases[0].Status)
	require.Equal(t, int64(40), *live.Phases[0].Current)
	writeOutput(t, r.Stdout, `::dagu::{"event":"progress","message":"Checking"}
::dagu::{"event":"phase_end","name":"a","status":"success"}
`)
	wait()
	result, err := Read(path, 1)
	require.NoError(t, err)
	require.Equal(t, "success", result.Phases[0].Status)
	require.Equal(t, "Checking", result.Phases[0].Message)
	require.Nil(t, result.Phases[0].Total)
}

func TestOutputNeverWaitsForReporter(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "step.out")
	release := make(chan struct{})
	entered := make(chan struct{})
	var once sync.Once
	r := NewRecorder(path, 1, nil, nil, func() {
		once.Do(func() { close(entered) })
		<-release
	})
	defer r.Finish(false)
	open := sync.OnceFunc(func() { close(release) })
	defer open()
	writeOutput(t, r.Stdout, "::dagu::{\"event\":\"phase_start\",\"name\":\"first\"}\n")
	select {
	case <-entered:
	case <-time.After(5 * time.Second):
		t.Fatal("no initial write")
	}
	complete := make(chan struct{})
	go func() {
		defer close(complete)
		for i := 0; i < 2000; i++ {
			_, _ = fmt.Fprintf(r.Stdout, "::dagu::{\"event\":\"phase_start\",\"name\":\"phase%d\"}\n", i)
		}
	}()
	select {
	case <-complete:
	case <-time.After(5 * time.Second):
		t.Fatal("blocked log stream")
	}
	open()
	r.Finish(false)
	got, err := Read(path, 0)
	require.NoError(t, err)
	require.True(t, got.Truncated)
	require.Len(t, got.Phases, MaxPhases)
	require.Equal(t, 2001, got.Phases[MaxPhases-1].Sequence)
	require.Equal(t, "interrupted", got.Phases[MaxPhases-1].Status)
}

func TestSnapshotFailure(t *testing.T) {
	t.Parallel()
	file := filepath.Join(t.TempDir(), "not-a-directory")
	require.NoError(t, os.WriteFile(file, nil, 0600))
	path := filepath.Join(file, "step.log")
	warnings, updates := 0, 0
	r := NewRecorder(path, 2, nil, func(error) { warnings++ }, func() { updates++ })
	writeOutput(t, r.Stdout, `::dagu::{"event":"phase_start","name":"work"}
::dagu::{"event":"progress","current":1,"total":2}
`)
	r.Finish(false)
	require.Equal(t, 1, warnings)
	require.Zero(t, updates)
	require.Empty(t, Revision(path))
	require.NoError(t, os.WriteFile(file, []byte(strings.Repeat("x", 1<<20+1)), 0600))
	_, err := readHistory(file)
	require.ErrorIs(t, err, fs.ErrInvalid)
}

func TestSilentRetryOnArchiveFailure(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "step.out")
	first := NewRecorder(path, 1, nil, nil, nil)
	writeOutput(t, first.Stdout, `::dagu::{"event":"phase_start","name":"old"}`)
	first.Finish(false)
	require.NoError(t, os.Mkdir(snapshotPath(path, 1), 0700))
	warnings, resets := 0, 0
	second := NewRecorder(path, 2, nil, func(error) { warnings++ }, func() { resets++ })
	second.Finish(false)
	require.Equal(t, 1, warnings)
	require.Equal(t, 1, resets)
	h, err := Read(path, 0)
	require.NoError(t, err)
	require.Equal(t, 2, h.Attempt)
	require.Empty(t, h.Phases)
}

func TestContinuousRetention(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	path := filepath.Join(dir, "probe.log")
	const executions = continuousAttempts + 4
	for attempt := 1; attempt <= executions; attempt++ {
		r := NewContinuousRecorder(path, attempt, nil, nil, nil)
		writeOutput(t, r.Stdout, `::dagu::{"event":"phase_start","name":"probe"}`)
		r.Finish(false)
	}
	files, err := os.ReadDir(filepath.Dir(snapshotPath(path, 0)))
	require.NoError(t, err)
	require.Len(t, files, continuousAttempts)
	_, err = Read(path, 4)
	require.ErrorIs(t, err, fs.ErrNotExist)
	for _, attempt := range []int{5, executions} {
		h, err := Read(path, attempt)
		require.NoError(t, err)
		require.Equal(t, 5, h.EarliestAttempt)
		require.Equal(t, executions, h.LatestAttempt)
		require.Equal(t, attempt, h.Attempt)
		require.Len(t, h.Phases, 1)
	}
}

func TestContinuousLivePhase(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "probe.out")
	changed := make(chan struct{}, 1)
	r := NewContinuousRecorder(path, 1, nil, nil, func() { changed <- struct{}{} })
	defer r.Finish(false)
	writeOutput(t, r.Stdout, "::dagu::{\"event\":\"phase_start\",\"name\":\"probe\"}\n")
	select {
	case <-changed:
		h, err := Read(path, 0)
		require.NoError(t, err)
		require.Len(t, h.Phases, 1)
		require.Equal(t, "running", h.Phases[0].Status)
	case <-time.After(5 * time.Second):
		t.Fatal("missing live progress for an unbounded repeat")
	}
}
