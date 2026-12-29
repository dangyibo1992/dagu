// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

// Package gitmount records the Git sources discovered in each project.
package gitmount

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/cmn/fileutil"
)

// Path is the source registry in the state directory, empty if stateDir is empty.
func Path(stateDir string) string {
	if stateDir == "" {
		return ""
	}
	return filepath.Join(stateDir, "git-source-mounts.json")
}

// Set records whether repos/<id> is a project's active Git
// source. The caller holds the project's Git settings lock.
func Set(stateDir, id string, active bool) error {
	if stateDir == "" || !config.ValidGitSourceID(id) {
		return errors.New("invalid Git source mount")
	}
	mounts, err := Read(stateDir)
	if err != nil {
		return err
	}
	if value, ok := mounts[id]; ok && value == active {
		return nil
	}
	if mounts == nil {
		mounts = make(map[string]bool)
	}
	mounts[id] = active
	data, err := json.Marshal(mounts)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(stateDir, 0o750); err != nil {
		return err
	}
	return fileutil.WriteFileAtomic(Path(stateDir), data, 0o600)
}

// Read returns the active (true) and detached (false) Git sources of
// this project. The registry belongs outside the checkout so a repository
// cannot opt unrelated directories into scheduling.
func Read(stateDir string) (map[string]bool, error) {
	if stateDir == "" {
		return nil, nil
	}
	data, err := fileutil.ReadFile(Path(stateDir))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var mounts map[string]bool
	if err := json.Unmarshal(data, &mounts); err != nil {
		return nil, fmt.Errorf("read Git source mounts: %w", err)
	}
	if mounts == nil {
		return nil, errors.New("missing Git source mounts")
	}
	for id := range mounts {
		if !config.ValidGitSourceID(id) {
			return nil, errors.New("invalid Git source mount")
		}
	}
	return mounts, nil
}
