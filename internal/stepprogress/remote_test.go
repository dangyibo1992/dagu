// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package stepprogress

import (
	"encoding/json"
	"io/fs"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestSaveRemoteReplayGapAndArchive(t *testing.T) {
	path := filepath.Join(t.TempDir(), "task.out")
	history := History{Attempt: 1, Revision: 1, Phases: []Phase{{Sequence: 1, Name: "install", Status: "running", StartedAt: time.Now().UTC()}}}
	send := func() {
		t.Helper()
		data, err := json.Marshal(history)
		require.NoError(t, err)
		require.NoError(t, SaveRemote(path, data, 2, false))
	}
	read := func(attempt int) History {
		t.Helper()
		h, err := Read(path, attempt)
		require.NoError(t, err)
		return h
	}
	send()
	initial := read(0)
	require.NotNil(t, initial.ReportedAt)
	require.False(t, initial.Gap)
	send()
	require.Equal(t, initial, read(0))
	history.Revision = 3
	history.Phases[0].Message = "reconnected"
	send()
	recovered := read(0)
	require.True(t, recovered.Gap)
	history.Revision = 2
	history.Phases[0].Message = "late"
	send()
	require.Equal(t, recovered, read(0))
	history = History{Attempt: 2, Revision: 1, Phases: []Phase{}}
	send()
	require.Empty(t, read(0).Phases)
	require.False(t, read(0).Gap)
	require.Equal(t, "reconnected", read(1).Phases[0].Message)
	history = initial
	history.ReportedAt = nil
	history.Revision = 7
	send()
	require.Equal(t, 2, read(0).Attempt)
	require.Equal(t, uint64(3), read(1).Revision)
}

func TestSaveRemoteRejectInvalidSnapshot(t *testing.T) {
	path := filepath.Join(t.TempDir(), "task.out")
	now := time.Now().UTC()
	count := int64(12)
	total := int64(10)
	for _, change := range []func(*History){
		func(h *History) { h.Attempt = 3 },
		func(h *History) { h.Attempt = 0 },
		func(h *History) { h.Revision = 0 },
		func(h *History) { h.ReportedAt = &now },
		func(h *History) { h.Phases = []Phase{} },
		func(h *History) { h.EarliestAttempt = 1 },
		func(h *History) { h.Phases[0].Current = &count; h.Phases[0].Total = &total },
		func(h *History) { h.Phases[0].Sequence = 0 },
		func(h *History) { h.Phases = append(h.Phases, h.Phases[0]) },
		func(h *History) { h.Phases[0].Message = strings.Repeat("x", maxMessage+1) },
		func(h *History) { h.Phases[0].ID = "bad\n" },
		func(h *History) { h.Phases[0].Status = "queued" },
		func(h *History) { h.Phases[0].Status = "success" },
		func(h *History) { h.Phases[0].FinishedAt = &now },
		func(h *History) { h.Phases = make([]Phase, MaxPhases+1) },
	} {
		h := History{Attempt: 1, Revision: 1, Phases: []Phase{{Sequence: 1, Name: "install", Status: "running", StartedAt: now}}}
		change(&h)
		data, err := json.Marshal(h)
		require.NoError(t, err)
		require.ErrorIs(t, SaveRemote(path, data, 2, false), fs.ErrInvalid)
	}
	for _, data := range [][]byte{
		[]byte(`{"attempt":2,"revision":1,"phases":[],"secret":"raw"}`),
		[]byte(`{"attempt":2,"revision":1,"phases":[]} {}`),
		make([]byte, MaxRemoteBytes+1),
		{0xff},
	} {
		require.ErrorIs(t, SaveRemote(path, data, 2, false), fs.ErrInvalid)
	}
	require.Empty(t, Revision(path))
}

func TestRemoteRecorderMaskedParallelPhases(t *testing.T) {
	var latest History
	mask := func(s string) string { return strings.ReplaceAll(s, "hidden", "*******") }
	recorder := NewRemoteRecorder(2, false, mask, func(h History) { latest = h })
	writeOutput(t, recorder.Stdout, `::dagu::{"event":"phase_start","version":2,"id":"hidden-1","name":"hidden"}`+"\n")
	writeOutput(t, recorder.Stderr, `::dagu::{"event":"phase_start","version":2,"id":"hidden-2","name":"hidden"}`+"\n")
	writeOutput(t, recorder.Stdout, `::dagu::{"event":"progress","version":2,"id":"hidden-1","message":"hidden"}`+"\n")
	recorder.Finish(true)
	require.Equal(t, 2, latest.Attempt)
	require.Greater(t, latest.Revision, uint64(1))
	require.Len(t, latest.Phases, 2)
	require.Equal(t, "*******", latest.Phases[0].Message)
	for _, p := range latest.Phases {
		require.Equal(t, "canceled", p.Status)
	}
	data, err := json.Marshal(latest)
	require.NoError(t, err)
	require.NotContains(t, string(data), "hidden")
	require.NoError(t, SaveRemote(filepath.Join(t.TempDir(), "task.out"), data, 2, false))
}
