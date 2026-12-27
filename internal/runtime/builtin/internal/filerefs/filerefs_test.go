// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package filerefs

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestPathsUnderLiteralProjectDirectory(t *testing.T) {
	t.Parallel()
	root := t.TempDir()
	for _, project := range []string{"proj[1]", "proj1"} {
		dir := filepath.Join(root, project, "files")
		require.NoError(t, os.MkdirAll(dir, 0o750))
		require.NoError(t, os.WriteFile(filepath.Join(dir, "test.csv"), nil, 0o600))
	}
	work := filepath.Join(root, "proj[1]")
	want := filepath.Join(work, "files", "test.csv")
	for _, pattern := range []string{"files/*.csv", "*/test.[ct]sv", "files/*/../../files/*.csv", filepath.Join(work, "files", "*.csv")} {
		got, err := Paths([]string{pattern}, work)
		require.NoError(t, err)
		require.Equal(t, []string{want}, got)
	}
	got, err := Paths([]string{"../files/*.csv"}, filepath.Join(work, "files"))
	require.NoError(t, err)
	require.Equal(t, []string{want}, got)
	got, err = Paths([]string{filepath.Join(work, "files", "*.csv")}, "")
	require.NoError(t, err)
	require.Equal(t, []string{want}, got)
}

func TestPathsFromLiteralHome(t *testing.T) {
	root := t.TempDir()
	home := filepath.Join(root, "home[1]")
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	require.NoError(t, os.MkdirAll(home, 0o750))
	inside, outside := filepath.Join(home, "inside.csv"), filepath.Join(root, "outside.csv")
	require.NoError(t, os.WriteFile(inside, nil, 0o600))
	require.NoError(t, os.WriteFile(outside, nil, 0o600))
	files, err := Paths([]string{"~/*.csv", "~/*/../../*.csv"}, t.TempDir())
	require.NoError(t, err)
	require.Equal(t, []string{inside, outside}, files)
}

func TestPathsPreservesPatternEscapes(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("backslashes are path separators on Windows")
	}
	t.Parallel()
	work := t.TempDir()
	dir := filepath.Join(work, "dir\\name")
	require.NoError(t, os.MkdirAll(dir, 0o750))
	target := filepath.Join(dir, "inside.csv")
	require.NoError(t, os.WriteFile(target, nil, 0o600))
	files, err := Paths([]string{"dir\\\\name/*.csv"}, work)
	require.NoError(t, err)
	require.Equal(t, []string{target}, files)
}
