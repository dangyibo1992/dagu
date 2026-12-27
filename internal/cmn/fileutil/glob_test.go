// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package fileutil

import (
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestGlobIn(t *testing.T) {
	t.Parallel()
	parent := t.TempDir()
	dir := filepath.Join(parent, "proj[1]")
	for _, root := range []string{dir, filepath.Join(parent, "proj1")} {
		require.NoError(t, os.MkdirAll(filepath.Join(root, "2026"), 0o750))
		for _, file := range []string{"b.txt", "a.txt", "b.csv"} {
			require.NoError(t, os.WriteFile(filepath.Join(root, "2026", file), nil, 0o600))
		}
	}
	files, err := GlobIn(dir, "20[12]?/*.txt")
	require.NoError(t, err)
	require.Equal(t, []string{filepath.Join(dir, "2026", "a.txt"), filepath.Join(dir, "2026", "b.txt")}, files)
	for _, pattern := range []string{"../proj1/*", "a/../*", "/absolute/*"} {
		_, err := GlobIn(dir, pattern)
		require.ErrorIs(t, err, fs.ErrInvalid)
	}
	_, err = GlobIn(dir, "[")
	require.ErrorIs(t, err, path.ErrBadPattern)
}
