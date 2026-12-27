// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package fileutil

import (
	"io/fs"
	"os"
	"path/filepath"
)

// GlobIn matches a slash-separated relative pattern in a literal directory.
// Directory names such as proj[1] never participate in pattern matching.
func GlobIn(dir, pattern string) ([]string, error) {
	if !fs.ValidPath(pattern) || filepath.ToSlash(pattern) != pattern || filepath.VolumeName(pattern) != "" {
		return nil, &fs.PathError{Op: "glob", Path: pattern, Err: fs.ErrInvalid}
	}
	if dir == "" {
		dir = "."
	}
	matches, err := fs.Glob(os.DirFS(dir), pattern)
	if err != nil {
		return nil, err
	}
	for i, match := range matches {
		matches[i] = filepath.Join(dir, filepath.FromSlash(match))
	}
	return matches, nil
}
