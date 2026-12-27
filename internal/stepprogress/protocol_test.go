// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package stepprogress

import (
	"bytes"
	"io"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestProtocol(t *testing.T) {
	t.Parallel()

	longName := strings.Repeat("步", maxName)
	longMessage := strings.Repeat("🌐", maxMessage)
	for _, payload := range []string{
		`{"event":"phase_start","name":"` + longName + `","message":"` + longMessage + `"}`,
		`{"version":1,"event":"progress","current":0,"total":1}`,
		`{"event":"progress","current":40,"total":40}`,
		`{"event":"progress","name":"verify","message":"checking"}`,
		`{"event":"phase_end","name":"verify","status":"skipped"}`,
	} {
		_, ok := parse([]byte(marker + payload))
		require.True(t, ok, payload)
	}
	for _, payload := range []string{
		``, `not JSON`, `null`, `[]`, `{}`, `{"event":`, `{"event":"phase_start","name":"x"`,
		`{"event":"phase_start","name":"x"]`,
		`{"event":"phase_start","name":"x"}{}`,
		`{"event":"phase_start","name":"x",}`,
		`{"event":"phase_start","name":"x","version":2}`,
		`{"event":"phase_start","name":"x","version":"1"}`,
		`{"event":"phase_start","name":"x","v":1}`,
		`{"event":"phase_start","name":"x","\u006eame":"y"}`,
		`{"Event":"phase_start","name":"x"}`,
		`{"event":"phase_start","name":"x","url":"https://example.com"}`,
		`{"event":"phase_start","name":"x","command":"whoami"}`,
		`{"event":"phase_start","name":"x","startedAt":"2020-01-01"}`,
		`{"event":"phase_start","name":"x","message":null}`,
		`{"event":"phase_start","name":"x","message":{"action":"x"}}`,
		`{"event":"phase_start","name":"x","status":""}`,
		`{"event":"phase_start","name":"x","message":"bad\u001b[31m"}`,
		`{"event":"phase_start","name":"x","message":"a\nb"}`,
		`{"event":"phase_start","name":"x","message":"\u2028"}`,
		`{"event":"phase_start","name":"x","message":"\u202e"}`,
		`{"event":"phase_start","name":"` + "\xff" + `"}`,
		`{"event":"phase_start","name":"` + longName + `x"}`,
		`{"event":"phase_start","name":"\u0000"}`,
		`{"event":"phase_start","name":" "}`,
		`{"event":"phase_start","name":false}`,
		`{"event":"phase_start"}`,
		`{"event":"progress","message":"` + longMessage + `x"}`,
		`{"event":"progress","current":0}`,
		`{"event":"progress","total":1}`,
		`{"event":"progress","current":0,"total":0}`,
		`{"event":"progress","current":-1,"total":3}`,
		`{"event":"progress","current":10,"total":9}`,
		`{"event":"progress","current":null,"total":null}`,
		`{"event":"progress","current":0.5,"total":2}`,
		`{"event":"progress","current":0,"total":9223372036854775808}`,
		`{"event":"progress","current":0,"total":"2"}`,
		`{"event":"phase_end","name":"x","status":"canceled"}`,
		`{"event":"phase_end","name":"x"}`,
		`{"event":"phase_end","status":"success"}`,
		`{"event":"run","name":"x"}`,
	} {
		_, ok := parse([]byte(marker + payload))
		require.False(t, ok, payload)
	}
}

func writeOutput(t *testing.T, s *Stream, text string) {
	t.Helper()
	n, err := io.WriteString(s, text)
	require.NoError(t, err)
	require.Equal(t, len(text), n)
}

func TestStream(t *testing.T) {
	t.Parallel()

	tracker := NewTracker(nil, nil)
	out, stderr := tracker.Stream(), tracker.Stream()
	writeOutput(t, out, " ::dagu::{\"event\":\"phase_start\",\"name\":\"hidden\"}\n")
	writeOutput(t, out, "::dag")
	writeOutput(t, stderr, "u::{\"event\":\"phase_start\",\"name\":\"hidden\"}\n")
	writeOutput(t, out, "u::{\"event\":\"phase_start\",\"name\":\"first\"}\r")
	writeOutput(t, out, "\nordinary output\n")
	p := []byte("::dagu::{\"event\":\"phase_start\",\"name\":\"更新\"}\r\n")
	for _, b := range p {
		writeOutput(t, stderr, string([]byte{b}))
	}
	writeOutput(t, stderr, `::dagu::{"event":"phase_end","name":"更新","status":"success"}`)
	phases, _ := tracker.Snapshot()
	require.Len(t, phases, 2)
	require.Equal(t, "first", phases[0].Name)
	require.Equal(t, "更新", phases[1].Name)
	require.Equal(t, "running", phases[1].Status)
	stderr.Finish()
	stderr.Finish()
	writeOutput(t, stderr, "::dagu::{\"event\":\"phase_start\",\"name\":\"late\"}\n")
	phases, _ = tracker.Snapshot()
	require.Len(t, phases, 2)
	require.Equal(t, "success", phases[1].Status)
}

func TestLineLimit(t *testing.T) {
	t.Parallel()

	tracker := NewTracker(nil, nil)
	out := tracker.Stream()
	line := `::dagu::{"event":"phase_start","name":"exact"}`
	exact := line + strings.Repeat(" ", maxLineBytes-len(line))
	writeOutput(t, out, exact+" \n")
	writeOutput(t, out, exact)
	writeOutput(t, out, " \r\n")
	writeOutput(t, out, marker)
	large := bytes.Repeat([]byte("x"), 1<<20)
	n, err := out.Write(large)
	require.NoError(t, err)
	require.Equal(t, len(large), n)
	require.LessOrEqual(t, len(out.pending), maxLineBytes+1)
	writeOutput(t, out, line+"\n")
	phases, _ := tracker.Snapshot()
	require.Empty(t, phases)
	writeOutput(t, out, exact+"\r")
	writeOutput(t, out, "\n")
	phases, _ = tracker.Snapshot()
	require.Len(t, phases, 1)
	require.Equal(t, "exact", phases[0].Name)
}
