// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package stepprogress

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"math"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/dagucloud/dagu/v2/internal/cmn/fileutil"
)

// MaxRemoteBytes reserves room in the 1 MiB file for coordinator metadata.
const MaxRemoteBytes = (1 << 20) - 1024

// These limits apply to both the worker queue and a final status report.
const (
	MaxBatchSnapshots = 64
	MaxBatchBytes     = 2 << 20
)

// Bound allocation while decoding, before an array of tiny invalid records
// can expand into hundreds of thousands of Phase structs.
type remotePhases []Phase

func (p *remotePhases) UnmarshalJSON(data []byte) error {
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if start, err := dec.Token(); err != nil || start != json.Delim('[') || *p != nil {
		return fs.ErrInvalid
	}
	*p = remotePhases{}
	for dec.More() {
		var phase Phase
		if len(*p) == MaxPhases || dec.Decode(&phase) != nil {
			return fs.ErrInvalid
		}
		*p = append(*p, phase)
	}
	if end, err := dec.Token(); err != nil || end != json.Delim(']') {
		return fs.ErrInvalid
	}
	return nil
}

// SaveRemote accepts a full worker snapshot for a server-selected step log.
// The caller checks ownership and serializes updates for this run. Replays
// must not refresh the last-report time or reopen a previous execution.
func SaveRemote(stdout string, data []byte, maxAttempt int, continuous bool) error {
	if stdout == "" || len(data) > MaxRemoteBytes || !utf8.Valid(data) {
		return fs.ErrInvalid
	}
	var wire struct {
		History
		Phases remotePhases `json:"phases"`
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if dec.Decode(&wire) != nil || dec.Decode(new(json.RawMessage)) != io.EOF || wire.Phases == nil {
		return fs.ErrInvalid
	}
	next := wire.History
	next.Phases = wire.Phases
	if next.Attempt < 1 || next.Attempt > maxAttempt || next.Attempt > math.MaxInt32 ||
		next.Revision == 0 || next.ReportedAt != nil ||
		(next.EarliestAttempt != 0) != continuous ||
		(continuous && next.EarliestAttempt != max(1, next.Attempt-continuousAttempts+1)) {
		return fs.ErrInvalid
	}
	if len(next.Phases) == 0 && (next.Attempt == 1 || next.Revision != 1) {
		return fs.ErrInvalid
	}
	last := 0
	for _, p := range next.Phases {
		if p.Sequence <= last || !validPhase(p) {
			return fs.ErrInvalid
		}
		last = p.Sequence
	}
	path := snapshotPath(stdout, 0)
	prev, err := readHistory(path)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	if next.Attempt < prev.Attempt || (next.Attempt == prev.Attempt && next.Revision <= prev.Revision) {
		return nil
	}
	if prev.Attempt > 0 && ((prev.EarliestAttempt != 0) != continuous ||
		(continuous && prev.EarliestAttempt != max(1, prev.Attempt-continuousAttempts+1))) {
		return fs.ErrInvalid
	}
	now := time.Now().UTC()
	next.ReportedAt = &now
	if next.Attempt == prev.Attempt {
		if len(prev.Phases) > 0 && (len(next.Phases) == 0 ||
			next.Phases[len(next.Phases)-1].Sequence < prev.Phases[len(prev.Phases)-1].Sequence) {
			return fs.ErrInvalid
		}
		next.Gap = next.Gap || prev.Gap || next.Revision-prev.Revision > 1
	} else {
		next.Gap = next.Gap || next.Revision > 1 || next.Attempt > prev.Attempt+1
	}
	// Ensure normalization, e.g. HTML escaping, cannot exceed the read cap.
	if normalized, err := json.Marshal(next); err != nil || len(normalized) > 1<<20 {
		return fs.ErrInvalid
	}
	if next.Attempt != prev.Attempt && len(prev.Phases) != 0 && prev.Attempt >= next.EarliestAttempt {
		if err := writeHistory(snapshotPath(stdout, prev.Attempt), prev); err != nil {
			return err
		}
	}
	if err := writeHistory(path, next); err != nil {
		return err
	}
	// A reconnect can skip several attempts. Visit only the previous window.
	if prev.EarliestAttempt > 0 {
		for i := prev.EarliestAttempt; i < next.EarliestAttempt && i < prev.Attempt; i++ {
			if err := fileutil.Remove(snapshotPath(stdout, i)); err != nil && !errors.Is(err, fs.ErrNotExist) {
				return err
			}
		}
	}
	return nil
}

func validPhase(p Phase) bool {
	if p.StartedAt.IsZero() || strings.TrimSpace(p.Name) == "" || !validText(p.Name, maxName) ||
		!validText(p.ID, maxName) || !validText(p.Message, maxMessage) ||
		(p.Current == nil) != (p.Total == nil) ||
		(p.Total != nil && (*p.Total <= 0 || *p.Current < 0 || *p.Current > *p.Total)) {
		return false
	}
	switch p.Status {
	case "running":
		return p.FinishedAt == nil
	case "success", "failed", "skipped", "interrupted", "canceled":
		return p.FinishedAt != nil && !p.FinishedAt.Before(p.StartedAt)
	}
	return false
}
