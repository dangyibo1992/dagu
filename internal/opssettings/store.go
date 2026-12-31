// SPDX-License-Identifier: GPL-3.0-or-later

// Package opssettings stores a single-instance server's integration settings.
package opssettings

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/dagucloud/dagu/v2/internal/cmn/crypto"
)

type Item struct {
	Kind       string            `json:"kind"`
	Enabled    bool              `json:"enabled"`
	Fields     map[string]string `json:"fields"`
	Secrets    map[string]string `json:"secrets,omitempty"`
	Configured []string          `json:"configured"`
}
type Event struct {
	Source        string    `json:"source,omitempty"`
	CorrelationID string    `json:"correlationId,omitempty"`
	Changes       string    `json:"changes,omitempty"`
	At            time.Time `json:"at"`
	Actor         string    `json:"actor"`
	Action        string    `json:"action"`
	Kind          string    `json:"kind"`
}
type State struct {
	AccessRevision int64           `json:"access_revision"`
	Revision       int64           `json:"revision"`
	Items          map[string]Item `json:"items"`
	Audit          []Event         `json:"audit"`
}

var ErrConflict = errors.New("settings changed, reload")
var ErrUnavailable = errors.New("settings storage unavailable")
var lock sync.Mutex

// Change is one saved or deleted item, delivered to watchers after the
// encrypted file has been replaced. Item carries the stored secrets, so a
// watcher must never log, serialize, or return it.
type Change struct {
	Kind string
	Item Item
	// Removed reports a deletion; Item then carries the kind only.
	Removed bool
}

var watchers = map[int]func(Change){}
var nextWatcher int

// Watch registers fn for every committed save or delete, so a running
// integration learns at once that an administrator disabled or rotated it.
// The runtime that starts later reads the new values from the store. fn runs
// in the committing goroutine after the write, so it must return quickly.
// The returned function unregisters fn.
func Watch(fn func(Change)) (stop func()) {
	lock.Lock()
	defer lock.Unlock()
	id := nextWatcher
	nextWatcher++
	watchers[id] = fn
	return func() {
		lock.Lock()
		defer lock.Unlock()
		delete(watchers, id)
	}
}

func notify(c Change) {
	lock.Lock()
	fns := make([]func(Change), 0, len(watchers))
	for _, fn := range watchers {
		fns = append(fns, fn)
	}
	lock.Unlock()
	for _, fn := range fns {
		fn(c)
	}
}

func Configured() bool { return os.Getenv("DAGU_OPS_DIR") != "" }
func open() (string, *crypto.Encryptor, error) {
	dir := os.Getenv("DAGU_OPS_DIR")
	key, err := os.ReadFile(os.Getenv("DAGU_OPS_KEY_FILE"))
	if !filepath.IsAbs(dir) || err != nil || len(key) < 32 {
		return "", nil, ErrUnavailable
	}
	enc, err := crypto.NewEncryptor(string(key))
	return filepath.Join(dir, "settings.enc"), enc, err
}

func Read() (State, error) {
	path, enc, err := open()
	if err != nil {
		return State{}, err
	}
	buf, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return State{Items: map[string]Item{}, Audit: []Event{}}, nil
	}
	if err != nil {
		return State{}, ErrUnavailable
	}
	data, err := enc.Decrypt(string(buf))
	var st State
	if err != nil || json.Unmarshal([]byte(data), &st) != nil || st.Items == nil {
		return State{}, ErrUnavailable
	}
	// Retire the legacy OIDC filter on read so forms never resubmit it.
	delete(st.Items["oidc"].Fields, "allowedGroups")
	return st, nil
}

// Lookup falls back to deployment settings only when no UI entry exists.
func Lookup(kind string) (Item, bool, error) {
	if !Configured() {
		return Item{}, false, nil
	}
	state, err := Read()
	item, ok := state.Items[kind]
	if err != nil {
		return Item{}, false, err
	}
	if ok && !item.Enabled {
		return Item{}, true, errors.New("integration disabled")
	}
	return item, ok, nil
}

// Commit writes the change and its audit event together. A single server writes
// this file. Workers and other processes only ever read full snapshots.
func Commit(rev int64, actor, action string, item Item) (State, error) {
	return commitEvent(rev, Event{Actor: actor, Action: action}, item)
}

// CommitFromAPI links a settings snapshot to the corresponding local audit record.
func CommitFromAPI(rev int64, actor, action string, item Item, correlationID string) (State, error) {
	return commitEvent(rev, Event{Actor: actor, Action: action, Source: "rest", CorrelationID: correlationID}, item)
}

func commitEvent(rev int64, event Event, item Item) (State, error) {
	state, saved, err := commit(rev, event, item)
	if saved {
		notify(Change{Kind: item.Kind, Item: item, Removed: event.Action == "delete"})
	}
	return state, err
}

func commit(rev int64, event Event, item Item) (State, bool, error) {
	lock.Lock()
	defer lock.Unlock()
	state, err := Read()
	if err != nil {
		return State{}, false, err
	}
	if rev != state.Revision {
		return State{}, false, ErrConflict
	}
	switch event.Action {
	case "delete":
		delete(state.Items, item.Kind)
	case "save":
		state.Items[item.Kind] = item
	case "test", "test_failed", "enable", "disable": // No configuration changes.
	default:
		return State{}, false, errors.New("invalid operation")
	}
	saved := event.Action == "save" || event.Action == "delete"
	if saved {
		state.Revision++
		if item.Kind == "oidc" || item.Kind == "roles" {
			state.AccessRevision = state.Revision
		}
	}
	event.At, event.Kind = time.Now().UTC(), item.Kind
	err = appendEventLocked(&state, event)
	if err != nil {
		return State{}, false, err
	}
	return state, saved, nil
}

// RecordCalendar appends an audit entry without changing settings revisions.
func RecordCalendar(actor, action, name, changes string) error {
	lock.Lock()
	defer lock.Unlock()
	state, err := Read()
	if err != nil {
		return err
	}
	return appendEventLocked(&state, Event{At: time.Now().UTC(), Actor: actor, Action: action, Kind: name, Changes: changes})
}

func appendEventLocked(state *State, event Event) error {
	state.Audit = append([]Event{event}, state.Audit...)
	if len(state.Audit) > 200 {
		state.Audit = state.Audit[:200]
	}
	path, enc, err := open()
	if err != nil {
		return err
	}
	buf, err := json.Marshal(state)
	if err != nil {
		return err
	}
	cipher, err := enc.Encrypt(string(buf))
	if err != nil {
		return err
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, ".settings-")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.WriteString(cipher)
	if err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	if err = os.Rename(f.Name(), path); err != nil {
		return err
	}
	return nil
}
