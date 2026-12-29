// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package gitsync

import (
	"errors"
	"io"
	"os"
	"path"
	"path/filepath"
	"strings"

	"github.com/dagucloud/dagu/v2/internal/cmn/config"
)

type sourceMount struct {
	root string
	rel  string
}

// WithSourceMount limits the service to workflows and supporting files under
// repos/<id>. The caller supplies that directory as NewService's dagsDir.
func WithSourceMount(projectDAGsDir, id string) ServiceOption {
	return func(s *serviceImpl) {
		s.mount = &sourceMount{root: projectDAGsDir, rel: "repos/" + id}
	}
}

// ReserveMount registers a new binding while the primary service cannot
// pull, publish or change its settings. commit must make the exclusion
// visible to the primary service before returning successfully.
func ReserveMount(s Service, mount string, commit func() error) error {
	primary, ok := s.(*serviceImpl)
	if !ok || primary == nil || primary.mount != nil {
		return &ValidationError{Field: "mount", Message: "a primary sync service is required"}
	}
	primary.mu.Lock()
	defer primary.mu.Unlock()
	if err := CheckMount(primary.dagsDir, mount); err != nil {
		return err
	}
	state, err := primary.stateManager.GetState()
	if err != nil {
		return err
	}
	for id, item := range state.Items {
		file := id + normalizeItemExtension(item.Kind, item.FileExtension)
		if repoPathUnder(file, []string{mount}) || strings.EqualFold(file, path.Dir(mount)) {
			return &ValidationError{Field: "mount", Message: "the primary repository already tracks a file in this directory"}
		}
	}
	return commit()
}

// CheckMount rejects occupied directories before a new binding is installed.
// Existing bindings may contain files and use checkDir instead.
func CheckMount(dagsDir, mount string) error {
	m := sourceMount{root: dagsDir, rel: mount}
	return m.checkDir(true)
}

func (m *sourceMount) checkDir(requireEmpty bool) error {
	id, ok := strings.CutPrefix(m.rel, "repos/")
	if !ok || !config.ValidGitSourceID(id) || m.root == "" {
		return &ValidationError{Field: "mount", Message: "invalid source directory"}
	}
	root, err := os.OpenRoot(m.root)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	defer func() { _ = root.Close() }()
	rel := filepath.FromSlash(m.rel)
	if err := ensureSafeRootDirPath(root, rel, m.rel, "sync", false); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	if !requireEmpty {
		return nil
	}
	dir, err := root.Open(rel)
	if err != nil {
		return err
	}
	defer func() { _ = dir.Close() }()
	if _, err := dir.Readdirnames(1); err != nil {
		if errors.Is(err, io.EOF) {
			return nil
		}
		return err
	}
	return &ValidationError{Field: "mount", Message: "the source directory is not empty"}
}

func (s *serviceImpl) validateMount(cfg *Config) error {
	if s.mount == nil {
		return nil
	}
	if cfg.InventoryPath != "" {
		return &ValidationError{Field: "inventoryPath", Message: "only the primary repository may sync inventories"}
	}
	if filepath.Clean(s.dagsDir) != filepath.Join(s.mount.root, filepath.FromSlash(s.mount.rel)) {
		return &ValidationError{Field: "mount", Message: "source directory does not match its ID"}
	}
	return s.mount.checkDir(false)
}

func mountAllows(id string, kind SyncItemKind, extension string) bool {
	return (kind == SyncItemKindDAG || kind == SyncItemKindFile) &&
		!sourceReserved(id+normalizeItemExtension(kind, extension))
}

// Only the primary binding controls project-level resources.
func sourceReserved(rel string) bool {
	first, _, _ := strings.Cut(strings.ToLower(cleanRepoPath(rel)), "/")
	switch first {
	case wikiDir, legacyDocsDir, calendarsDir, skillsDir, a2aDir, "inventory", "inventories", ".git", ".dagu":
		return true
	}
	return false
}

// File names are constructed relative to dagsDir. Root all filesystem
// operations one level of trust higher to reject symlinks in repos or <id>
// even if either was swapped after validation.
func (s *serviceImpl) fileRoot(kind SyncItemKind) string {
	if s.mount != nil {
		return s.mount.root
	}
	return s.itemBaseDir(kind)
}
