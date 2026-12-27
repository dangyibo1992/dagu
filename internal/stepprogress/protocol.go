// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

// Package stepprogress observes phase reports in a single step attempt's output.
package stepprogress

import (
	"bytes"
	"encoding/json"
	"io"
	"strings"
	"sync"
	"unicode"
	"unicode/utf8"
)

const (
	marker       = "::dagu::"
	maxLineBytes = 8 << 10 // marker and JSON, excluding LF or CRLF
	maxName      = 128
	maxMessage   = 512
)

// Stream frames one output stream. Its partial lines never join another stream's.
type Stream struct {
	tracker *Tracker

	mu      sync.Mutex
	pending []byte
	skip    bool
	closed  bool
}

// Write observes complete lines. Malformed input never fails a log write.
func (s *Stream) Write(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return len(p), nil
	}
	for rest := p; len(rest) > 0; {
		end := bytes.IndexByte(rest, '\n')
		if end < 0 {
			s.hold(rest)
			break
		}
		s.endLine(rest[:end])
		rest = rest[end+1:]
	}
	return len(p), nil
}

func (s *Stream) hold(part []byte) {
	if s.skip {
		return
	}
	// Allow one extra byte for a CR separated from its LF by a write.
	if len(part) > maxLineBytes+1-len(s.pending) {
		s.skip = true
		return
	}
	s.pending = append(s.pending, part...)
}

func (s *Stream) endLine(tail []byte) {
	line := tail
	if len(s.pending) > 0 {
		s.hold(tail)
		line = s.pending
	}
	if !s.skip {
		if e, ok := parse(bytes.TrimSuffix(line, []byte{'\r'})); ok {
			s.tracker.observe(e)
		}
	}
	s.pending = s.pending[:0]
	s.skip = false
}

// Finish processes a final unterminated line once. Finish each stream before
// finishing the attempt.
func (s *Stream) Finish() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.closed {
		s.closed = true
		s.endLine(nil)
		s.pending = nil
	}
}

type event struct {
	kind, id, name, status string
	message                *string
	current, total         *int64
}

func parse(line []byte) (event, bool) {
	if len(line) > maxLineBytes || !bytes.HasPrefix(line, []byte(marker)) || !utf8.Valid(line) {
		return event{}, false
	}
	// Read a flat object with exact, unique keys. Decoding straight into a
	// struct would also accept case variants, duplicate keys and nulls.
	dec := json.NewDecoder(bytes.NewReader(line[len(marker):]))
	dec.UseNumber()
	if start, err := dec.Token(); err != nil || start != json.Delim('{') {
		return event{}, false
	}
	var e event
	var v2 bool
	seen := make(map[string]bool)
	for dec.More() {
		key, err := dec.Token()
		k, ok := key.(string)
		if err != nil || !ok || seen[k] {
			return event{}, false
		}
		seen[k] = true
		value, err := dec.Token()
		if err != nil {
			return event{}, false
		}
		switch k {
		case "version":
			v2 = value == json.Number("2")
			ok = v2 || value == json.Number("1")
		case "id":
			e.id, ok = value.(string)
			ok = ok && strings.TrimSpace(e.id) != "" && validText(e.id, maxName)
		case "event":
			e.kind, ok = value.(string)
		case "name":
			e.name, ok = value.(string)
			ok = ok && strings.TrimSpace(e.name) != "" && validText(e.name, maxName)
		case "status":
			e.status, ok = value.(string)
		case "message":
			msg, isString := value.(string)
			ok = isString && validText(msg, maxMessage)
			e.message = &msg
		case "current", "total":
			n, isNumber := value.(json.Number)
			count, err := n.Int64()
			ok = isNumber && err == nil && count >= 0
			if k == "current" {
				e.current = &count
			} else {
				e.total = &count
			}
		default:
			return event{}, false
		}
		if !ok {
			return event{}, false
		}
	}
	if end, err := dec.Token(); err != nil || end != json.Delim('}') {
		return event{}, false
	}
	if _, err := dec.Token(); err != io.EOF {
		return event{}, false
	}
	// Never route an incomplete V2 report to the implicit V1 phase.
	if v2 != seen["id"] || (e.current == nil) != (e.total == nil) ||
		e.current != nil && (*e.total == 0 || *e.current > *e.total) {
		return event{}, false
	}
	switch e.kind {
	case "phase_start":
		return e, e.name != "" && !seen["status"] && e.current == nil
	case "progress":
		return e, !seen["status"] && (e.current != nil || e.message != nil)
	case "phase_end":
		return e, (v2 || e.name != "") && e.current == nil &&
			(e.status == "success" || e.status == "failed" || e.status == "skipped")
	default:
		return event{}, false
	}
}

func validText(s string, limit int) bool {
	if !utf8.ValidString(s) || utf8.RuneCountInString(s) > limit {
		return false
	}
	for _, r := range s {
		if unicode.IsControl(r) || unicode.Is(unicode.Bidi_Control, r) || r == '\u2028' || r == '\u2029' {
			return false
		}
	}
	return true
}
