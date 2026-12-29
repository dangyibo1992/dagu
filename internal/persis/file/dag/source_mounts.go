// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package dag

import (
	"os"
	"strings"

	"github.com/dagucloud/dagu/v2/internal/cmn/gitmount"
)

type sourceMounts map[string]bool

func (m sourceMounts) anyActive() bool {
	for _, active := range m {
		if active {
			return true
		}
	}
	return false
}

func sourceInfo(stateDir string) os.FileInfo {
	if stateDir == "" {
		return nil
	}
	info, err := os.Stat(gitmount.Path(stateDir))
	if err != nil {
		return nil
	}
	// Windows may defer the identity lookup until the file is replaced.
	_ = os.SameFile(info, info)
	return info
}

func sameSources(a, b os.FileInfo) bool {
	if a == nil || b == nil {
		return a == b
	}
	return sameIndexFile(a, b)
}

// Without global recursion, only the root files, repos itself and the
// registered subtrees below repos are discoverable.
func (m sourceMounts) include(rel string, dir, recursive bool) bool {
	if len(m) == 0 || rel == "." {
		return true
	}
	top, rest, nested := strings.Cut(rel, "/")
	if !nested {
		return !dir || recursive || top == "repos"
	}
	if !strings.EqualFold(top, "repos") {
		return recursive
	}
	id, _, child := strings.Cut(rest, "/")
	enabled, exists := m[strings.ToLower(id)]
	if recursive {
		return !exists || enabled
	}
	return top == "repos" && enabled && id == strings.ToLower(id) && (dir || child)
}

// WithSourceMounts lets the store discover repositories registered in
// this project's state directory.
func WithSourceMounts(stateDir string) Option {
	return func(o *Options) { o.sourceStateDir = stateDir }
}

// WatchSourceMounts makes the scheduler check registration changes at
// the existing DAG change marker interval.
func WatchSourceMounts(stateDir string) EntryReaderOption {
	return func(er *entryReaderImpl) { er.sourceStateDir = stateDir }
}

func (store *Store) usesCatalog() bool {
	return store.recursive || sourceInfo(store.sourceStateDir) != nil
}
