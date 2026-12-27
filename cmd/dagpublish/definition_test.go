// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/dagucloud/dagu/v2/internal/gitsync"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/stretchr/testify/require"
)

// Exercise staging directly even on systems without atomic symlink swaps.
func TestPublishedDefinitionCommit(t *testing.T) {
	t.Parallel()
	repoPath, out := t.TempDir(), t.TempDir()
	repo := initPublishTestRepo(t, repoPath)
	const content = "steps: []\n"
	const name = "nested/flow.yml"
	sha := commitPublishTestFile(t, repo, repoPath, "dags/"+name, content, "publish").String()
	commitPublishTestFile(t, repo, repoPath, "dags/"+name, content+"# changed\n", "next")
	tree, err := commitTree(repoPath, sha)
	require.NoError(t, err)
	dags, err := tree.Tree(sourceDagsDir)
	require.NoError(t, err)
	files, err := collectYAMLFiles(dags)
	require.NoError(t, err)
	require.NoError(t, prepareOutputDirs(out))
	created, err := stageRelease(out, sha, dags, files)
	require.NoError(t, err)
	require.True(t, created)
	release := filepath.Join(out, releasesDirName, sha)
	dir := filepath.Join(release, sourceDagsDir)
	source := filepath.Join(dir, name)
	hash := gitsync.ComputeContentHash([]byte(content))
	lookup := gitsync.PublishedDefinitionCommit
	require.Equal(t, sha, lookup(dir, source, hash))
	runHash, commit := gitsync.NewDefinitionLookup(dir, "")(&ir.DAG{SourceFile: source, YamlData: []byte(content)})
	require.Equal(t, hash, runHash)
	require.Equal(t, sha, commit)
	require.Equal(t, sha, lookup(dir, name, hash))
	require.Empty(t, lookup(dir, source, gitsync.ComputeContentHash([]byte(content+"# changed\n"))))
	require.Empty(t, lookup(dir, filepath.Join(out, name), hash))
	require.Empty(t, lookup(dir, "../dags/"+name, hash))
	require.Empty(t, lookup(dir, "nested/../"+name, hash))
	require.Empty(t, lookup(dir, source, ""))
	require.Empty(t, lookup(dir, source, strings.Repeat("0", 71)))
	require.NoError(t, os.WriteFile(source, []byte(content+"# edit\n"), filePerm))
	require.Empty(t, lookup(dir, source, hash))
	require.Empty(t, lookup(dir, source, gitsync.ComputeContentHash([]byte(content+"# edit\n"))))
	require.NoError(t, os.WriteFile(source, []byte(content), filePerm))
	record, expected := gitsync.PublishedDefinitionRecord(sha, name, hash)
	record = filepath.Join(release, record)
	require.NoError(t, os.Remove(record))
	require.Empty(t, lookup(dir, source, hash))
	require.NoError(t, os.WriteFile(record, append(expected, 'x'), filePerm))
	require.Empty(t, lookup(dir, source, hash))
	require.NoError(t, os.WriteFile(record, expected, filePerm))
	require.Equal(t, sha, lookup(dir, source, hash))
	// Copying identical bytes and the same record cannot certify another path.
	alias := filepath.Join(dir, "alias.yml")
	require.NoError(t, os.WriteFile(alias, []byte(content), filePerm))
	moved, _ := gitsync.PublishedDefinitionRecord(sha, "alias.yml", hash)
	require.NoError(t, os.WriteFile(filepath.Join(release, moved), expected, filePerm))
	require.Empty(t, lookup(dir, alias, hash))
	require.NoError(t, os.WriteFile(filepath.Join(release, shaFileName), []byte(strings.Repeat("1", 40)+"\n"), filePerm))
	require.Empty(t, lookup(dir, source, hash))
}

func TestPublishedDefinitionSwitch(t *testing.T) {
	requirePublishTestPOSIX(t)
	t.Parallel()
	repoPath, out := t.TempDir(), t.TempDir()
	repo := initPublishTestRepo(t, repoPath)
	const content = "steps: []\n"
	first := commitPublishTestFile(t, repo, repoPath, "dags/a.yaml", content, "publish").String()
	second := commitPublishTestFile(t, repo, repoPath, "dags/a.yaml", content+"# changed\n", "next").String()
	dir := filepath.Join(out, currentLinkName, sourceDagsDir)
	source := filepath.Join(dir, "a.yaml")
	hash := gitsync.ComputeContentHash([]byte(content))
	lookup := gitsync.PublishedDefinitionCommit
	publish := func(sha string) {
		t.Helper()
		_, err := Publish(&Options{Repo: repoPath, SHA: sha, Out: out})
		require.NoError(t, err)
	}
	publish(first)
	require.Equal(t, first, lookup(dir, source, hash))
	publish(second)
	require.Empty(t, lookup(dir, source, hash))
	require.Empty(t, lookup(dir, filepath.Join(out, releasesDirName, first, "dags", "a.yaml"), hash))
	require.Equal(t, second, lookup(dir, source, gitsync.ComputeContentHash([]byte(content+"# changed\n"))))
	publish(first)
	require.Equal(t, first, lookup(dir, source, hash))
	external := filepath.Join(t.TempDir(), "other.yaml")
	require.NoError(t, os.WriteFile(external, []byte(content), filePerm))
	require.NoError(t, os.Remove(source))
	require.NoError(t, os.Symlink(external, source))
	require.Empty(t, lookup(dir, source, hash))
}
