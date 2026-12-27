// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package gitsync

import (
	"cmp"
	"path"
	"path/filepath"
	"strings"

	"github.com/dagucloud/dagu/v2/internal/cmn/fileutil"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/go-git/go-git/v5/plumbing"
	"github.com/go-git/go-git/v5/plumbing/filemode"
)

// NewDefinitionLookup returns a project-local lookup for the YAML frozen at
// attempt creation. Missing or unreadable Git metadata never prevents a run.
func NewDefinitionLookup(dagsDir, dataDir string) func(*ir.DAG) (definitionHash, gitCommit string) {
	manager := NewStateManager(dataDir)
	// Long-lived coordinators and schedulers share one read-only state per
	// project. Always verify the blob, even when state metadata is unchanged.
	cache := fileutil.NewCache[*State]("run-git-state", 1, 0)
	return func(dag *ir.DAG) (string, string) {
		if len(dag.YamlData) == 0 {
			return "", ""
		}
		hash := ComputeContentHash(dag.YamlData)
		source := cmp.Or(dag.SourceFile, dag.Location)
		if dagsDir == "" || !filepath.IsAbs(source) {
			return hash, ""
		}
		if commit := PublishedDefinitionCommit(dagsDir, source, hash); commit != "" {
			return hash, commit
		}
		rel, err := relativePathWithinBase(dagsDir, source)
		if err != nil {
			return hash, ""
		}
		if dataDir != "" {
			state, err := cache.LoadLatest(manager.statePath, manager.Load)
			if err == nil {
				return hash, state.definitionCommit(dataDir, dagsDir, source, filepath.ToSlash(rel), hash, dag.YamlData)
			}
		}
		return hash, ""
	}
}

func (s *State) definitionCommit(dataDir, dagsDir, source, rel, hash string, yaml []byte) string {
	ext := path.Ext(rel)
	item := s.Items[strings.TrimSuffix(rel, ext)]
	if item == nil || item.Kind != SyncItemKindDAG || item.Status != StatusSynced ||
		item.LastSyncedHash != hash || ext != normalizeDAGFileExtension(item.FileExtension) ||
		!plumbing.IsHash(s.LastSyncCommit) || s.Repository == "" {
		return ""
	}
	if diskHash, err := safeHashFileWithinBase(dagsDir, source); err != nil || diskHash != hash {
		return ""
	}
	client := NewGitClient(&Config{Repository: s.Repository}, filepath.Join(dataDir, "gitsync", "repo"))
	if client.Open() != nil || client.checkOrigin() != nil {
		return ""
	}
	// The working tree and HEAD can already belong to a later pull. Check
	// the actual file object at the last completed sync instead.
	file, err := client.fileAtCommit(path.Join(filepath.ToSlash(s.Path), rel), s.LastSyncCommit)
	if err != nil || (file.Mode != filemode.Regular && file.Mode != filemode.Executable) ||
		file.Hash != plumbing.ComputeHash(plumbing.BlobObject, yaml) {
		return ""
	}
	return s.LastSyncCommit
}
