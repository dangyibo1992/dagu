// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package gitsync

import (
	"path/filepath"
	"slices"
	"strings"
)

// SettingsLockFile serializes repository changes with standalone CLI operations.
const SettingsLockFile = "project-git-sync.lock"

// Source binds an additional repository to one project. A nil Config is
// a reservation, kept after removal so the primary never imports its files.
type Source struct {
	ID, Mount string
	Config    *Config
	Managed   bool
}

// SourceStateDir returns the directory for a registered source's private
// clone and sync state. The caller validates the ID before passing it in.
func SourceStateDir(stateDir, id string) string {
	return filepath.Join(stateDir, "git-sources", id)
}

// CheckSource validates an additional repository against the other active
// repositories. The caller excludes the binding being replaced.
func CheckSource(src Source, others map[string]*Config) error {
	if src.Config == nil {
		return &ValidationError{Field: "config", Message: "repository settings are required"}
	}
	c := *src.Config
	if strings.TrimSpace(c.Repository) == "" || strings.TrimSpace(c.Branch) == "" {
		return &ValidationError{Field: "repository", Message: "repository and branch are required"}
	}
	if strings.ContainsAny(c.Repository, "?#") || (strings.Contains(c.Repository, "@") && DisplayURL(c.Repository) != c.Repository) {
		return &ValidationError{Field: "repository", Message: "use a repository URL without credentials, queries or fragments"}
	}
	if c.InventoryPath != "" {
		return &ValidationError{Field: "inventoryPath", Message: "only the primary repository may sync inventories"}
	}
	if slices.Contains(strings.Split(c.Path, "/"), "..") {
		return &ValidationError{Field: "path", Message: "path cannot contain .."}
	}
	// Check paths even for a disabled draft.
	if !c.Enabled {
		others = nil
		c.Enabled = true
	}
	return CheckProjectSync(nil, "@repository/"+src.ID, &c, others)
}
