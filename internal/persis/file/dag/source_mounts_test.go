// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package dag

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/cmn/gitmount"
	"github.com/dagucloud/dagu/v2/internal/persis"
	"github.com/stretchr/testify/require"
)

func TestMountedSources(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	root, state := t.TempDir(), t.TempDir()
	add := func(dir, id, name string) {
		path := filepath.Join(root, dir)
		require.NoError(t, os.MkdirAll(path, 0o750))
		writeDAGFile(t, path, id+".yaml", name)
	}
	add(".", "root", "root")
	add("other", "hidden", "hidden")
	add("repos", "unbound", "unbound")
	add("repos/not-added", "foreign", "foreign")
	add("repos/infra/region", "nightly", "nightly")
	add("repos/audit", "check", "check")
	store := newRepository(root, WithSkipExamples(true), WithSourceMounts(state))
	_, err := store.GetMetadata(ctx, "nightly")
	require.Error(t, err)
	// A file in the checkout cannot register a source.
	require.NoError(t, gitmount.Set(root, "not-added", true))
	require.NoError(t, gitmount.Set(state, "infra", true))
	require.NoError(t, gitmount.Set(state, "audit", true))
	dags, err := store.MetadataByIDs(ctx, []string{"root", "hidden", "unbound", "foreign", "nightly", "check"})
	require.NoError(t, err)
	require.Len(t, dags, 3)
	require.Contains(t, dags, "root")
	require.Contains(t, dags, "nightly")
	require.Contains(t, dags, "check")
	require.True(t, store.HasSaved(ctx, "nightly"))
	require.ErrorIs(t, store.Create(ctx, "nightly", []byte("steps: []")), persis.ErrDAGAlreadyExists)
	require.ErrorIs(t, store.Rename(ctx, "root", "check"), persis.ErrDAGAlreadyExists)
	require.NoError(t, store.Rename(ctx, "nightly", "weekly"))
	require.FileExists(t, filepath.Join(root, "repos", "infra", "region", "weekly.yaml"))
	require.NoFileExists(t, filepath.Join(root, "weekly.yaml"))
	add("repos/audit", "weekly", "collision")
	_, err = store.GetMetadata(ctx, "weekly")
	require.Error(t, err)
	add("repos/audit", "other-check", "root")
	_, err = store.GetMetadata(ctx, "root")
	require.Error(t, err)
}

func TestSourceScheduling(t *testing.T) {
	for _, recursive := range []bool{false, true} {
		t.Run(map[bool]string{false: "flat", true: "recursive"}[recursive], func(t *testing.T) {
			t.Parallel()
			ctx := t.Context()
			root, state := t.TempDir(), t.TempDir()
			dir := filepath.Join(root, "repos", "infra", "nested")
			require.NoError(t, os.MkdirAll(dir, 0o750))
			file := writeDAGFile(t, dir, "job.yaml", "job")
			require.NoError(t, gitmount.Set(state, "infra", true))
			repo := newRepository(root, WithSkipExamples(true), WithSourceMounts(state), WithRecursiveDiscovery(recursive))
			reader := NewFileEntryReader(root, repo, recursive, "", "", WatchSourceMounts(state), WithChangeMarker(ChangeMarkerPath(state, root), 20*time.Millisecond), withMarkerRefreshGap(0))
			require.NoError(t, reader.Init(ctx))
			t.Cleanup(reader.Stop)
			require.Len(t, reader.Entries(), 1)
			require.Equal(t, "job", reader.Entries()[0].DefinitionID)
			require.Contains(t, reader.watchedDirs, dir)
			require.True(t, repo.HasSaved(ctx, "job"))
			require.NoError(t, gitmount.Set(state, "infra", false))
			require.False(t, repo.HasSaved(ctx, "job"))
			go reader.Start(ctx)
			require.Eventually(t, func() bool { return len(reader.Entries()) == 0 }, 5*time.Second, 20*time.Millisecond)
			require.FileExists(t, file)
			_, err := repo.GetMetadata(ctx, "job")
			require.Error(t, err)
			require.NoError(t, gitmount.Set(state, "infra", true))
			require.Eventually(t, func() bool { return len(reader.Entries()) == 1 }, 5*time.Second, 20*time.Millisecond)
		})
	}
}

// The checkout can predate registration. No write to the DAG directory
// announces this change to the scheduler.
func TestWatchNewSource(t *testing.T) {
	t.Parallel()
	root, state := t.TempDir(), t.TempDir()
	for _, name := range []string{"infra", "other"} {
		dir := filepath.Join(root, "repos", name)
		require.NoError(t, os.MkdirAll(dir, 0o750))
		writeDAGFile(t, dir, name+".yaml", name)
	}
	ctx := t.Context()
	repo := newRepository(root, WithSkipExamples(true), WithSourceMounts(state))
	reader := NewFileEntryReader(root, repo, false, "", "", WatchSourceMounts(state), WithChangeMarker(ChangeMarkerPath(state, root), 20*time.Millisecond))
	require.NoError(t, reader.Init(ctx))
	t.Cleanup(reader.Stop)
	require.Empty(t, reader.Entries())
	go reader.Start(ctx)
	require.NoError(t, gitmount.Set(state, "infra", true))
	require.Eventually(t, func() bool { return len(reader.Entries()) == 1 }, 5*time.Second, 20*time.Millisecond)
	require.Equal(t, "infra", reader.Entries()[0].DefinitionID)
}
