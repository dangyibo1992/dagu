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
	At     time.Time `json:"at"`
	Actor  string    `json:"actor"`
	Action string    `json:"action"`
	Kind   string    `json:"kind"`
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
	lock.Lock()
	defer lock.Unlock()
	state, err := Read()
	if err != nil {
		return State{}, err
	}
	if rev != state.Revision {
		return State{}, ErrConflict
	}
	switch action {
	case "delete":
		delete(state.Items, item.Kind)
	case "save":
		state.Items[item.Kind] = item
	case "test", "test_failed", "enable", "disable": // No configuration changes.
	default:
		return State{}, errors.New("invalid operation")
	}
	if action == "save" || action == "delete" {
		state.Revision++
		if item.Kind == "oidc" || item.Kind == "roles" {
			state.AccessRevision = state.Revision
		}
	}
	state.Audit = append([]Event{{time.Now().UTC(), actor, action, item.Kind}}, state.Audit...)
	if len(state.Audit) > 200 {
		state.Audit = state.Audit[:200]
	}
	path, enc, err := open()
	if err != nil {
		return State{}, err
	}
	buf, err := json.Marshal(state)
	if err != nil {
		return State{}, err
	}
	cipher, err := enc.Encrypt(string(buf))
	if err != nil {
		return State{}, err
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return State{}, err
	}
	f, err := os.CreateTemp(dir, ".settings-")
	if err != nil {
		return State{}, err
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
		return State{}, err
	}
	if err = os.Rename(f.Name(), path); err != nil {
		return State{}, err
	}
	return state, nil
}
