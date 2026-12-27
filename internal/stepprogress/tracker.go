// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package stepprogress

import (
	"strconv"
	"sync"
	"time"
)

// MaxPhases bounds the history kept for one attempt, including its active phase.
const MaxPhases = 200

// Phase records server receipt times and a sequence unique within the attempt.
type Phase struct {
	Sequence   int        `json:"sequence"`
	Name       string     `json:"name"`
	Status     string     `json:"status"`
	Message    string     `json:"message,omitempty"`
	Current    *int64     `json:"current,omitempty"`
	Total      *int64     `json:"total,omitempty"`
	StartedAt  time.Time  `json:"startedAt"`
	FinishedAt *time.Time `json:"finishedAt,omitempty"`
}

// Tracker combines independent streams into a single attempt's phase history.
type Tracker struct {
	mask   func(string) string
	notify func(transition bool)

	mu     sync.Mutex
	phases []Phase // ring indexed by (sequence - 1) % MaxPhases
	count  int
	active string // exact name for matching, before masking, never exported
	closed bool
}

// NewTracker applies mask to decoded values. notify should only signal a
// pending save. It can be called concurrently and must not wait for I/O.
// Transitions and attempt closure with an active phase signal true.
func NewTracker(mask func(string) string, notify func(transition bool)) *Tracker {
	return &Tracker{mask: mask, notify: notify}
}

// Stream creates a writer for one independent byte stream.
func (t *Tracker) Stream() *Stream {
	return &Stream{tracker: t}
}

func (t *Tracker) observe(e event) {
	t.mu.Lock()
	changed := !t.closed && t.apply(e)
	t.mu.Unlock()
	if changed && t.notify != nil {
		t.notify(e.kind != "progress")
	}
}

func (t *Tracker) apply(e event) bool {
	if e.kind == "phase_start" {
		if t.active == e.name {
			return false
		}
	} else if t.active == "" || (e.name != "" && e.name != t.active) {
		return false
	}
	name := e.name
	if t.mask != nil {
		if e.kind == "phase_start" {
			name = t.mask(name)
			if name == "" || !validText(name, maxName) {
				return false
			}
		}
		if e.message != nil {
			*e.message = t.mask(*e.message)
			if !validText(*e.message, maxMessage) {
				return false
			}
		}
		// A numeric secret must not bypass the log mask via a counter.
		if e.current != nil && (t.maskedCount(*e.current) || t.maskedCount(*e.total)) {
			return false
		}
	}
	switch e.kind {
	case "phase_start":
		now := time.Now().UTC()
		if t.active != "" {
			t.closePhase("interrupted", now)
		}
		p := Phase{Sequence: t.count + 1, Name: name, Status: "running", StartedAt: now}
		if len(t.phases) < MaxPhases {
			t.phases = append(t.phases, p)
		} else {
			t.phases[t.count%MaxPhases] = p
		}
		t.count++
		t.active = e.name
	case "progress":
		p := t.latest()
		// Repeated heartbeats should not wake the snapshot writer.
		if e.sameCounts(p) && (e.message == nil || p.Message == *e.message) {
			return false
		}
		p.Current, p.Total = e.current, e.total
	case "phase_end":
		t.closePhase(e.status, time.Now().UTC())
	}
	if e.message != nil {
		t.latest().Message = *e.message
	}
	return true
}

func (e event) sameCounts(p *Phase) bool {
	if e.current == nil || p.Current == nil {
		return e.current == p.Current
	}
	return *e.current == *p.Current && *e.total == *p.Total
}

func (t *Tracker) maskedCount(n int64) bool {
	text := strconv.FormatInt(n, 10)
	return t.mask(text) != text
}

func (t *Tracker) latest() *Phase {
	return &t.phases[(t.count-1)%MaxPhases]
}

func (t *Tracker) closePhase(status string, at time.Time) {
	p := t.latest()
	p.Status, p.FinishedAt = status, &at
	t.active = ""
}

// Finish stops accepting events and closes a remaining phase. The step's
// exit status does not imply that a phase was successful.
func (t *Tracker) Finish(canceled bool) {
	t.mu.Lock()
	t.closed = true
	changed := t.active != ""
	if changed {
		status := "interrupted"
		if canceled {
			status = "canceled"
		}
		t.closePhase(status, time.Now().UTC())
	}
	t.mu.Unlock()
	if changed && t.notify != nil {
		t.notify(true)
	}
}

// Snapshot returns the latest phases in start order and whether earlier
// phases were evicted. Pointer fields are immutable across later updates.
func (t *Tracker) Snapshot() (phases []Phase, truncated bool) {
	t.mu.Lock()
	defer t.mu.Unlock()
	start := (t.count - len(t.phases)) % MaxPhases
	phases = make([]Phase, 0, len(t.phases))
	phases = append(phases, t.phases[start:]...)
	phases = append(phases, t.phases[:start]...)
	return phases, t.count > MaxPhases
}
