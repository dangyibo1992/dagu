// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package stepprogress

import (
	"slices"
	"strconv"
	"sync"
	"time"
)

// MaxPhases bounds the history kept for one attempt, including all active phases.
const MaxPhases = 200

// Phase records server receipt times and a sequence unique within the attempt.
type Phase struct {
	ID         string     `json:"id,omitempty"`
	Sequence   int        `json:"sequence"`
	Name       string     `json:"name"`
	Status     string     `json:"status"`
	Message    string     `json:"message,omitempty"`
	Current    *int64     `json:"current,omitempty"`
	Total      *int64     `json:"total,omitempty"`
	StartedAt  time.Time  `json:"startedAt"`
	FinishedAt *time.Time `json:"finishedAt,omitempty"`
}

// Only the embedded Phase may leave the tracker. Routing by the unmasked
// values keeps two phases distinct even when masking yields identical labels.
type trackedPhase struct {
	Phase
	rawID, rawName string
}

// Tracker combines independent streams into a single attempt's phase history.
type Tracker struct {
	mask   func(string) string
	notify func(transition bool)

	mu        sync.Mutex
	phases    []*trackedPhase          // start order
	byID      map[string]*trackedPhase // "" is reserved for the current V1 phase
	count     int
	truncated bool
	closed    bool
}

// NewTracker applies mask to decoded values. notify should only signal a
// pending save. It can be called concurrently and must not wait for I/O.
// Transitions and attempt closure with an active phase signal true.
func NewTracker(mask func(string) string, notify func(transition bool)) *Tracker {
	return &Tracker{mask: mask, notify: notify, byID: make(map[string]*trackedPhase)}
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
	p := t.byID[e.id]
	if e.kind == "phase_start" {
		if p != nil && (e.id != "" || p.rawName == e.name) {
			return false
		}
	} else if p == nil || p.Status != "running" || (e.name != "" && e.name != p.rawName) {
		return false
	}
	id, name := e.id, e.name
	if t.mask != nil {
		if e.kind == "phase_start" {
			if id != "" {
				id = t.mask(id)
				if id == "" || !validText(id, maxName) {
					return false
				}
			}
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
		if p != nil {
			// A new V1 phase replaces only the previous V1 phase.
			t.closePhase(p, "interrupted", now)
		}
		if len(t.phases) == MaxPhases {
			changed := !t.truncated
			t.truncated = true
			if !t.evictFinished() {
				// Never lose a running phase to make space for a new ID.
				return changed
			}
		}
		t.count++
		p = &trackedPhase{
			Phase: Phase{Sequence: t.count, ID: id, Name: name, Status: "running", StartedAt: now},
			rawID: e.id, rawName: e.name,
		}
		t.phases = append(t.phases, p)
		t.byID[e.id] = p
	case "progress":
		// Repeated heartbeats should not wake the snapshot writer.
		if e.sameCounts(&p.Phase) && (e.message == nil || p.Message == *e.message) {
			return false
		}
		p.Current, p.Total = e.current, e.total
	case "phase_end":
		t.closePhase(p, e.status, time.Now().UTC())
	}
	if e.message != nil {
		p.Message = *e.message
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

func (t *Tracker) evictFinished() bool {
	for i, p := range t.phases {
		if p.Status == "running" {
			continue
		}
		if p.rawID != "" {
			delete(t.byID, p.rawID)
		}
		t.phases = slices.Delete(t.phases, i, i+1)
		return true
	}
	return false
}

func (t *Tracker) closePhase(p *trackedPhase, status string, at time.Time) {
	p.Status, p.FinishedAt = status, &at
	p.rawName = ""
	// Retain V2 keys until eviction so delayed starts cannot reopen a phase.
	if p.rawID == "" {
		delete(t.byID, "")
	}
}

// Finish stops accepting events and closes every remaining phase. The step's
// exit status does not imply that a phase was successful.
func (t *Tracker) Finish(canceled bool) {
	t.mu.Lock()
	t.closed = true
	changed := false
	status := "interrupted"
	if canceled {
		status = "canceled"
	}
	now := time.Now().UTC()
	for _, p := range t.phases {
		if p.Status == "running" {
			t.closePhase(p, status, now)
			changed = true
		}
	}
	t.byID = nil
	t.mu.Unlock()
	if changed && t.notify != nil {
		t.notify(true)
	}
}

// Snapshot returns the latest phases in start order and whether any
// phases were omitted. Pointer fields are immutable across later updates.
func (t *Tracker) Snapshot() (phases []Phase, truncated bool) {
	t.mu.Lock()
	defer t.mu.Unlock()
	phases = make([]Phase, len(t.phases))
	for i, p := range t.phases {
		phases[i] = p.Phase
	}
	return phases, t.truncated
}
