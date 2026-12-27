// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package feishu

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"github.com/dagucloud/dagu/v2/internal/cmn/fileutil"
)

// fileData is the whole store as it is written to disk.
type fileData struct {
	Bindings  map[string]Binding  `json:"bindings"`
	Decisions map[string]Decision `json:"decisions"`
	// Cursor is where the owner stopped reading the run events, as opaque
	// bytes. It is kept with the cards so a restart resumes where it
	// stopped and misses no wait.
	Cursor         []byte            `json:"cursor,omitempty"`
	ProjectCursors map[string][]byte `json:"projectCursors,omitempty"`
}

// fileStore is the local Store: one JSON file replaced atomically on every
// change, guarded by a mutex. One server process uses it at a time, so the
// mutex makes claims atomic within the process and the file makes bindings
// and claims survive a restart.
type fileStore struct {
	path   string
	mu     sync.Mutex
	data   fileData
	latest map[string]string
}

// NewFileStore opens the local card store at path, reading any bindings and
// decisions a previous process left there. A damaged store file is an
// error, never a silent reset: the decision records are what keep a repeated
// callback from deciding twice. The directory is created when missing.
func NewFileStore(path string) (Store, error) {
	if path == "" {
		return nil, errors.New("card store path must not be empty")
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, fmt.Errorf("create card store directory: %w", err)
	}
	s := &fileStore{
		path: path,
		data: fileData{
			Bindings:  map[string]Binding{},
			Decisions: map[string]Decision{},
		},
	}
	if err := s.load(); err != nil {
		return nil, err
	}
	s.reindex()
	return s, nil
}

func (s *fileStore) load() error {
	buf, err := os.ReadFile(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("read card store: %w", err)
	}
	if err := json.Unmarshal(buf, &s.data); err != nil {
		return fmt.Errorf("decode card store %s: %w", s.path, err)
	}
	if s.data.Bindings == nil {
		s.data.Bindings = map[string]Binding{}
	}
	if s.data.Decisions == nil {
		s.data.Decisions = map[string]Decision{}
	}
	return nil
}

// save replaces the store file with the current state. Callers hold the
// mutex and undo their in-memory change when it fails, so memory and file
// never disagree about a claim.
func (s *fileStore) save() error {
	buf, err := json.MarshalIndent(s.data, "", "  ")
	if err != nil {
		return fmt.Errorf("encode card store: %w", err)
	}
	return fileutil.WriteFileAtomic(s.path, buf, 0o600)
}

func (s *fileStore) SaveBinding(_ context.Context, b Binding) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.data.Bindings[b.Reference]; ok {
		return ErrConflict
	}
	s.data.Bindings[b.Reference] = b
	if err := s.save(); err != nil {
		delete(s.data.Bindings, b.Reference)
		return fmt.Errorf("save card binding: %w", err)
	}
	s.indexBinding(b)
	return nil
}

func (s *fileStore) Binding(_ context.Context, reference string) (Binding, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	b, ok := s.data.Bindings[reference]
	if !ok {
		return Binding{}, ErrNotFound
	}
	return b, nil
}

func (s *fileStore) LatestBinding(_ context.Context, waitingID string) (Binding, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	b, ok := s.data.Bindings[s.latest[waitingID]]
	if !ok {
		return Binding{}, ErrNotFound
	}
	return b, nil
}

func (s *fileStore) reindex() {
	s.latest = make(map[string]string, len(s.data.Bindings))
	for _, b := range s.data.Bindings {
		s.indexBinding(b)
	}
}

func (s *fileStore) indexBinding(b Binding) {
	previous, ok := s.data.Bindings[s.latest[b.Waiting.ID]]
	if !ok || b.CreatedAt.After(previous.CreatedAt) || (b.CreatedAt.Equal(previous.CreatedAt) && b.Reference > previous.Reference) {
		s.latest[b.Waiting.ID] = b.Reference
	}
}

func (s *fileStore) MarkSent(_ context.Context, reference, messageID string) error {
	if messageID == "" {
		return errors.New("mark card sent: message ID must not be empty")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	b, ok := s.data.Bindings[reference]
	if !ok {
		return ErrNotFound
	}
	if b.MessageID != "" {
		if b.MessageID == messageID {
			return nil
		}
		return ErrConflict
	}
	b.MessageID = messageID
	s.data.Bindings[reference] = b
	if err := s.save(); err != nil {
		b.MessageID = ""
		s.data.Bindings[reference] = b
		return fmt.Errorf("mark card sent: %w", err)
	}
	return nil
}

func (s *fileStore) Decision(_ context.Context, reference string) (Decision, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	d, ok := s.data.Decisions[reference]
	if !ok {
		return Decision{}, ErrNotFound
	}
	return d, nil
}

func (s *fileStore) SentMessage(_ context.Context, reference string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	b, ok := s.data.Bindings[reference]
	if !ok || b.MessageID == "" {
		return "", ErrNotFound
	}
	return b.MessageID, nil
}

func (s *fileStore) Claim(_ context.Context, d Decision) (Decision, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if existing, ok := s.data.Decisions[d.Reference]; ok {
		return existing, false, nil
	}
	s.data.Decisions[d.Reference] = d
	if err := s.save(); err != nil {
		delete(s.data.Decisions, d.Reference)
		return Decision{}, false, fmt.Errorf("claim card decision: %w", err)
	}
	return d, true, nil
}

func (s *fileStore) Resolve(_ context.Context, reference string, outcome Outcome, phase Phase, at time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	d, ok := s.data.Decisions[reference]
	if !ok {
		return ErrNotFound
	}
	if d.State == DecisionDecided {
		if d.Outcome == outcome && d.Phase == phase {
			return nil
		}
		return ErrConflict
	}
	if !validResolution(outcome, phase) {
		return fmt.Errorf("resolve card decision: %w", errInvalidResolution)
	}
	previous := d
	d.State, d.Outcome, d.Phase, d.ResolvedAt = DecisionDecided, outcome, phase, at
	s.data.Decisions[reference] = d
	if err := s.save(); err != nil {
		s.data.Decisions[reference] = previous
		return fmt.Errorf("resolve card decision: %w", err)
	}
	return nil
}

func (s *fileStore) Advance(_ context.Context, reference string, phase Phase) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	d, ok := s.data.Decisions[reference]
	if !ok {
		return ErrNotFound
	}
	if d.State != DecisionDecided || d.Outcome == OutcomeUnknown {
		return ErrConflict
	}
	if !phaseAhead(d.Outcome, d.Phase, phase) {
		return nil
	}
	previous := d
	d.Phase = phase
	s.data.Decisions[reference] = d
	if err := s.save(); err != nil {
		s.data.Decisions[reference] = previous
		return fmt.Errorf("advance card decision: %w", err)
	}
	return nil
}

func (s *fileStore) PurgeExpired(_ context.Context, cutoff time.Time) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	removed := 0
	changed := false
	original := s.data
	// Copy only on the first deletion. Failed writes leave claims intact.
	begin := func() {
		if !changed {
			s.data.Bindings = maps.Clone(original.Bindings)
			s.data.Decisions = maps.Clone(original.Decisions)
			changed = true
		}
	}
	for reference, b := range original.Bindings {
		if !b.ExpiresAt.After(cutoff) {
			begin()
			delete(s.data.Bindings, reference)
			delete(s.data.Decisions, reference)
			removed++
		}
	}
	for reference := range s.data.Decisions {
		if _, ok := s.data.Bindings[reference]; !ok {
			begin()
			delete(s.data.Decisions, reference)
		}
	}
	if !changed {
		return removed, nil
	}
	if err := s.save(); err != nil {
		s.data = original
		return 0, fmt.Errorf("purge expired cards: %w", err)
	}
	s.reindex()
	return removed, nil
}

func (s *fileStore) ListBindings(_ context.Context) ([]Binding, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]Binding, 0, len(s.data.Bindings))
	for _, b := range s.data.Bindings {
		out = append(out, b)
	}
	return out, nil
}

func (s *fileStore) Settle(_ context.Context, reference string, at time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.data.Bindings[reference]; !ok {
		return ErrNotFound
	}
	if _, ok := s.data.Decisions[reference]; ok {
		return ErrConflict
	}
	d := Decision{
		Reference:  reference,
		State:      DecisionDecided,
		Outcome:    OutcomeSuperseded,
		Phase:      PhaseUnknown,
		ClaimedAt:  at,
		ResolvedAt: at,
	}
	s.data.Decisions[reference] = d
	if err := s.save(); err != nil {
		delete(s.data.Decisions, reference)
		return fmt.Errorf("settle card decision: %w", err)
	}
	return nil
}

func (s *fileStore) Cursor(_ context.Context) ([]byte, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.data.Cursor), nil
}

func (s *fileStore) SaveCursor(_ context.Context, cursor []byte) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if bytes.Equal(s.data.Cursor, cursor) {
		return nil
	}
	previous := s.data.Cursor
	s.data.Cursor = slices.Clone(cursor)
	if err := s.save(); err != nil {
		s.data.Cursor = previous
		return fmt.Errorf("save card store cursor: %w", err)
	}
	return nil
}

// ProjectStore gives one monitor its own cursor and binding index while
// keeping references and the decision lock global to the application.
func ProjectStore(store Store, name, id string) Store {
	return &projectStore{Store: store, name: name, id: id}
}

type projectStore struct {
	Store
	name, id string
}

func (p *projectStore) ListBindings(ctx context.Context) ([]Binding, error) {
	all, err := p.Store.ListBindings(ctx)
	if err != nil {
		return nil, err
	}
	return slices.DeleteFunc(all, func(b Binding) bool {
		t := b.Waiting.Target
		return t.ProjectID != p.id || t.Project != p.name
	}), nil
}

func (p *projectStore) Cursor(ctx context.Context) ([]byte, error) {
	if p.id == "" {
		return p.Store.Cursor(ctx)
	}
	s, ok := p.Store.(*fileStore)
	if !ok {
		return nil, errors.New("project cursor storage unavailable")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.data.ProjectCursors[p.id]), nil
}

func (p *projectStore) SaveCursor(ctx context.Context, cursor []byte) error {
	if p.id == "" {
		return p.Store.SaveCursor(ctx, cursor)
	}
	s, ok := p.Store.(*fileStore)
	if !ok {
		return errors.New("project cursor storage unavailable")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	old := s.data.ProjectCursors[p.id]
	if bytes.Equal(old, cursor) {
		return nil
	}
	if s.data.ProjectCursors == nil {
		s.data.ProjectCursors = make(map[string][]byte)
	}
	s.data.ProjectCursors[p.id] = slices.Clone(cursor)
	if err := s.save(); err != nil {
		s.data.ProjectCursors[p.id] = old
		return fmt.Errorf("save project cursor: %w", err)
	}
	return nil
}
