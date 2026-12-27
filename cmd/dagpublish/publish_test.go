// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package main

import (
	"bytes"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/go-git/go-git/v5"
	"github.com/go-git/go-git/v5/plumbing"
	"github.com/go-git/go-git/v5/plumbing/filemode"
	"github.com/go-git/go-git/v5/plumbing/object"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func requirePublishTestPOSIX(t *testing.T) {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("publishing requires POSIX symlink and rename semantics")
	}
}

// initPublishTestRepo creates a temporary Git repository whose HEAD
// points at main, mirroring a freshly cloned checkout.
func initPublishTestRepo(t *testing.T, repoPath string) *git.Repository {
	t.Helper()

	repo, err := git.PlainInit(repoPath, false)
	require.NoError(t, err)
	require.NoError(t, repo.Storer.SetReference(plumbing.NewSymbolicReference(
		plumbing.HEAD,
		plumbing.NewBranchReferenceName("main"),
	)))
	return repo
}

func commitPublishTestFile(t *testing.T, repo *git.Repository, repoPath, relPath, content, message string) plumbing.Hash {
	t.Helper()

	fullPath := filepath.Join(repoPath, filepath.FromSlash(relPath))
	require.NoError(t, os.MkdirAll(filepath.Dir(fullPath), 0750))
	require.NoError(t, os.WriteFile(fullPath, []byte(content), 0600))

	wt, err := repo.Worktree()
	require.NoError(t, err)
	_, err = wt.Add(relPath)
	require.NoError(t, err)
	return commitWorktree(t, wt, message)
}

func commitPublishTestSymlink(t *testing.T, repo *git.Repository, repoPath, relPath, target, message string) plumbing.Hash {
	t.Helper()

	if runtime.GOOS == "windows" {
		t.Skip("creating symlinks requires elevated privileges on Windows")
	}
	fullPath := filepath.Join(repoPath, filepath.FromSlash(relPath))
	require.NoError(t, os.MkdirAll(filepath.Dir(fullPath), 0750))
	require.NoError(t, os.Symlink(target, fullPath))

	wt, err := repo.Worktree()
	require.NoError(t, err)
	_, err = wt.Add(relPath)
	require.NoError(t, err)
	return commitWorktree(t, wt, message)
}

func commitWorktree(t *testing.T, wt *git.Worktree, message string) plumbing.Hash {
	t.Helper()

	hash, err := wt.Commit(message, &git.CommitOptions{
		Author: &object.Signature{
			Name:  "Test User",
			Email: "test@example.com",
			When:  time.Now(),
		},
	})
	require.NoError(t, err)
	return hash
}

func headCommit(t *testing.T, repo *git.Repository) plumbing.Hash {
	t.Helper()

	ref, err := repo.Head()
	require.NoError(t, err)
	return ref.Hash()
}

// stagingLeftovers lists staging directories left behind by a failed or
// interrupted publish.
func stagingLeftovers(t *testing.T, out string) []string {
	t.Helper()

	entries, err := os.ReadDir(filepath.Join(out, stagingDirName))
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	require.NoError(t, err)
	names := make([]string, 0, len(entries))
	for _, e := range entries {
		names = append(names, e.Name())
	}
	return names
}

func TestPublishWritesReleaseAndRecordsSHA(t *testing.T) {
	requirePublishTestPOSIX(t)
	t.Parallel()

	repoPath := filepath.Join(t.TempDir(), "repo")
	repo := initPublishTestRepo(t, repoPath)
	commitPublishTestFile(t, repo, repoPath, "dags/a.yaml", "steps: []\n", "initial")
	commitPublishTestFile(t, repo, repoPath, "dags/sub/b.yml", "steps: []\n", "nested")
	commitPublishTestFile(t, repo, repoPath, "dags/README.md", "notes\n", "docs")

	sha := headCommit(t, repo)
	out := filepath.Join(t.TempDir(), "publish")
	result, err := Publish(&Options{Repo: repoPath, SHA: sha.String(), Out: out})
	require.NoError(t, err)
	assert.Equal(t, sha.String(), result.SHA)
	assert.Equal(t, 2, result.Files)

	// The release holds the full dags tree, including nested
	// directories, and skips non-YAML files.
	releaseDags := filepath.Join(out, releasesDirName, sha.String(), "dags")
	releaseInfo, err := os.Stat(filepath.Join(out, releasesDirName, sha.String()))
	require.NoError(t, err)
	assert.Equal(t, os.FileMode(dirPerm), releaseInfo.Mode().Perm())
	for _, rel := range []string{"a.yaml", filepath.Join("sub", "b.yml")} {
		content, err := os.ReadFile(filepath.Join(releaseDags, rel))
		require.NoError(t, err)
		assert.Equal(t, "steps: []\n", string(content), rel)
	}
	_, err = os.Lstat(filepath.Join(releaseDags, "README.md"))
	assert.True(t, errors.Is(err, fs.ErrNotExist), "non-YAML files are not published")

	// current points at the release and exposes the same content.
	link, err := os.Readlink(filepath.Join(out, currentLinkName))
	require.NoError(t, err)
	assert.Equal(t, filepath.Join(releasesDirName, sha.String()), link)

	published, err := os.ReadFile(filepath.Join(out, currentLinkName, "dags", "a.yaml"))
	require.NoError(t, err)
	assert.Equal(t, "steps: []\n", string(published))

	// The SHA record sits outside the DAG directory.
	record, err := os.ReadFile(filepath.Join(out, shaFileName))
	require.NoError(t, err)
	assert.Equal(t, sha.String()+"\n", string(record))

	assert.Empty(t, stagingLeftovers(t, out))
}

func TestPublishRejectsSymlinkUnderDags(t *testing.T) {
	t.Parallel()

	repoPath := filepath.Join(t.TempDir(), "repo")
	repo := initPublishTestRepo(t, repoPath)
	commitPublishTestFile(t, repo, repoPath, "dags/real.yaml", "steps: []\n", "initial")
	sha := commitPublishTestSymlink(t, repo, repoPath, "dags/link.yaml", "real.yaml", "link")

	out := filepath.Join(t.TempDir(), "publish")
	_, err := Publish(&Options{Repo: repoPath, SHA: sha.String(), Out: out})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "symlink")

	_, statErr := os.Lstat(filepath.Join(out, releasesDirName))
	assert.True(t, errors.Is(statErr, fs.ErrNotExist), "nothing is staged for a rejected publish")
}

func TestPublishRejectsInvalidYAML(t *testing.T) {
	t.Parallel()

	for _, tc := range []struct {
		name    string
		content string
	}{
		{"unclosed flow", "steps: [unclosed\n"},
		{"not a mapping", "just a scalar\n"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			repoPath := filepath.Join(t.TempDir(), "repo")
			repo := initPublishTestRepo(t, repoPath)
			sha := commitPublishTestFile(t, repo, repoPath, "dags/bad.yaml", tc.content, "bad")

			out := filepath.Join(t.TempDir(), "publish")
			_, err := Publish(&Options{Repo: repoPath, SHA: sha.String(), Out: out})
			require.Error(t, err)
			assert.Contains(t, err.Error(), "invalid YAML")

			_, statErr := os.Lstat(filepath.Join(out, releasesDirName))
			assert.True(t, errors.Is(statErr, fs.ErrNotExist))
		})
	}
}

func TestPublishRejectsEmptyTree(t *testing.T) {
	t.Parallel()

	t.Run("missing dags dir", func(t *testing.T) {
		t.Parallel()

		repoPath := filepath.Join(t.TempDir(), "repo")
		repo := initPublishTestRepo(t, repoPath)
		sha := commitPublishTestFile(t, repo, repoPath, "README.md", "notes\n", "initial")

		out := filepath.Join(t.TempDir(), "publish")
		_, err := Publish(&Options{Repo: repoPath, SHA: sha.String(), Out: out})
		require.Error(t, err)
		assert.Contains(t, err.Error(), "no dags/ directory")
	})

	t.Run("no yaml under dags", func(t *testing.T) {
		t.Parallel()

		repoPath := filepath.Join(t.TempDir(), "repo")
		repo := initPublishTestRepo(t, repoPath)
		sha := commitPublishTestFile(t, repo, repoPath, "dags/README.md", "notes\n", "initial")

		out := filepath.Join(t.TempDir(), "publish")
		_, err := Publish(&Options{Repo: repoPath, SHA: sha.String(), Out: out})
		require.Error(t, err)
		assert.Contains(t, err.Error(), "empty tree")
	})
}

func TestPublishRejectsMissingSubtree(t *testing.T) {
	requirePublishTestPOSIX(t)
	t.Parallel()

	repoPath := filepath.Join(t.TempDir(), "repo")
	repo := initPublishTestRepo(t, repoPath)
	commitPublishTestFile(t, repo, repoPath, "dags/a.yaml", "steps: []\n", "top-level DAG")
	commitPublishTestFile(t, repo, repoPath, "dags/missing/b.yaml", "steps: []\n", "nested DAG")

	sha := headCommit(t, repo)
	commit, err := repo.CommitObject(sha)
	require.NoError(t, err)
	tree, err := commit.Tree()
	require.NoError(t, err)
	dagsTree, err := tree.Tree(sourceDagsDir)
	require.NoError(t, err)
	var missingHash plumbing.Hash
	for _, entry := range dagsTree.Entries {
		if entry.Name == "missing" {
			missingHash = entry.Hash
		}
	}
	require.False(t, missingHash.IsZero())
	objectName := missingHash.String()
	require.NoError(t, os.Remove(filepath.Join(
		repoPath, ".git", "objects", objectName[:2], objectName[2:],
	)))

	out := filepath.Join(t.TempDir(), "publish")
	_, err = Publish(&Options{Repo: repoPath, SHA: sha.String(), Out: out})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "incomplete tree")
	assert.Contains(t, err.Error(), "dags/missing")
	assert.NoDirExists(t, out)
}

func TestCollectYAMLFilesRejectsUnexpectedMode(t *testing.T) {
	t.Parallel()

	repoPath := filepath.Join(t.TempDir(), "repo")
	repo := initPublishTestRepo(t, repoPath)
	commitPublishTestFile(t, repo, repoPath, "dags/a.yaml", "steps: []\n", "DAG")
	commit, err := repo.CommitObject(headCommit(t, repo))
	require.NoError(t, err)
	tree, err := commit.Tree()
	require.NoError(t, err)
	dagsTree, err := tree.Tree(sourceDagsDir)
	require.NoError(t, err)
	dagsTree.Entries[0].Mode = filemode.Empty

	_, err = collectYAMLFiles(dagsTree)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "unsupported mode")
	assert.Contains(t, err.Error(), "dags/a.yaml")
}

func TestPublishFailureRetainsPreviousRelease(t *testing.T) {
	requirePublishTestPOSIX(t)
	t.Parallel()

	repoPath := filepath.Join(t.TempDir(), "repo")
	repo := initPublishTestRepo(t, repoPath)
	good := commitPublishTestFile(t, repo, repoPath, "dags/ok.yaml", "steps: []\n", "good")
	broken := commitPublishTestFile(t, repo, repoPath, "dags/broken.yaml", "steps: [unclosed\n", "broken")

	out := filepath.Join(t.TempDir(), "publish")
	first, err := Publish(&Options{Repo: repoPath, SHA: good.String(), Out: out})
	require.NoError(t, err)
	assert.Equal(t, good.String(), first.SHA)

	_, err = Publish(&Options{Repo: repoPath, SHA: broken.String(), Out: out})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "invalid YAML")

	// The current link and the SHA record still describe the previous
	// release.
	link, err := os.Readlink(filepath.Join(out, currentLinkName))
	require.NoError(t, err)
	assert.Equal(t, filepath.Join(releasesDirName, good.String()), link)

	record, err := os.ReadFile(filepath.Join(out, shaFileName))
	require.NoError(t, err)
	assert.Equal(t, good.String()+"\n", string(record))

	published, err := os.ReadFile(filepath.Join(out, currentLinkName, "dags", "ok.yaml"))
	require.NoError(t, err)
	assert.Equal(t, "steps: []\n", string(published))

	// The rejected release was rolled back and nothing is left in
	// staging.
	_, statErr := os.Lstat(filepath.Join(out, releasesDirName, broken.String()))
	assert.True(t, errors.Is(statErr, fs.ErrNotExist))
	assert.Empty(t, stagingLeftovers(t, out))
}

func TestPublishSwitchesReleaseAndRetainsOldOnes(t *testing.T) {
	requirePublishTestPOSIX(t)
	t.Parallel()

	repoPath := filepath.Join(t.TempDir(), "repo")
	repo := initPublishTestRepo(t, repoPath)
	first := commitPublishTestFile(t, repo, repoPath, "dags/a.yaml", "steps: []\n", "first")
	second := commitPublishTestFile(t, repo, repoPath, "dags/a.yaml", "steps:\n- name: x\n  command: echo hi\n", "second")

	out := filepath.Join(t.TempDir(), "publish")
	_, err := Publish(&Options{Repo: repoPath, SHA: first.String(), Out: out})
	require.NoError(t, err)

	result, err := Publish(&Options{Repo: repoPath, SHA: second.String(), Out: out})
	require.NoError(t, err)
	assert.Equal(t, first.String(), result.Previous)

	link, err := os.Readlink(filepath.Join(out, currentLinkName))
	require.NoError(t, err)
	assert.Equal(t, filepath.Join(releasesDirName, second.String()), link)

	for _, sha := range []plumbing.Hash{first, second} {
		_, statErr := os.Lstat(filepath.Join(out, releasesDirName, sha.String()))
		require.NoError(t, statErr, "releases are retained for rollback and auditing")
	}

	content, err := os.ReadFile(filepath.Join(out, currentLinkName, "dags", "a.yaml"))
	require.NoError(t, err)
	assert.Contains(t, string(content), "echo hi")
}

func TestPublishRollbackAfterSwapFailure(t *testing.T) {
	requirePublishTestPOSIX(t)

	for _, test := range []struct {
		name  string
		reuse bool
	}{
		{name: "new release"},
		{name: "reused release", reuse: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			repoPath := filepath.Join(t.TempDir(), "repo")
			repo := initPublishTestRepo(t, repoPath)
			commitPublishTestFile(t, repo, repoPath, "dags/a.yaml", "steps: []\n", "DAG")
			sha := headCommit(t, repo).String()

			out := filepath.Join(t.TempDir(), "publish")
			previous := strings.Repeat("a", 40)
			previousDAGs := filepath.Join(out, releasesDirName, previous, "dags")
			require.NoError(t, os.MkdirAll(previousDAGs, dirPerm))
			previousFile := filepath.Join(previousDAGs, "previous.yaml")
			require.NoError(t, os.WriteFile(previousFile, []byte("previous\n"), filePerm))
			// A directory at current makes the symlink rename fail after staging.
			currentPath := filepath.Join(out, currentLinkName)
			require.NoError(t, os.MkdirAll(currentPath, dirPerm))
			require.NoError(t, os.WriteFile(filepath.Join(currentPath, shaFileName), []byte(previous+"\n"), filePerm))
			require.NoError(t, os.Symlink(filepath.Join(currentLinkName, shaFileName), filepath.Join(out, shaFileName)))
			currentBlocker := filepath.Join(currentPath, "keep")
			require.NoError(t, os.WriteFile(currentBlocker, []byte("keep\n"), filePerm))

			releaseDir := filepath.Join(out, releasesDirName, sha)
			var reusedFile string
			if test.reuse {
				reusedFile = filepath.Join(releaseDir, "dags", "keep.txt")
				require.NoError(t, os.MkdirAll(filepath.Dir(reusedFile), dirPerm))
				require.NoError(t, os.WriteFile(filepath.Join(releaseDir, shaFileName), []byte(sha+"\n"), filePerm))
				require.NoError(t, os.WriteFile(reusedFile, []byte("reused\n"), filePerm))
			}

			_, err := Publish(&Options{Repo: repoPath, SHA: sha, Out: out})
			require.Error(t, err)
			assert.Contains(t, err.Error(), "swap ")
			if test.reuse {
				assert.FileExists(t, reusedFile)
			} else {
				assert.NoDirExists(t, releaseDir)
			}
			assert.FileExists(t, previousFile)
			assert.FileExists(t, currentBlocker)
			shaData, readErr := os.ReadFile(filepath.Join(out, shaFileName))
			require.NoError(t, readErr)
			assert.Equal(t, previous+"\n", string(shaData))
			assert.Empty(t, stagingLeftovers(t, out))
		})
	}
}

func TestPublishReusesExistingRelease(t *testing.T) {
	requirePublishTestPOSIX(t)
	t.Parallel()

	repoPath := filepath.Join(t.TempDir(), "repo")
	repo := initPublishTestRepo(t, repoPath)
	sha := commitPublishTestFile(t, repo, repoPath, "dags/a.yaml", "steps: []\n", "initial")

	out := filepath.Join(t.TempDir(), "publish")
	_, err := Publish(&Options{Repo: repoPath, SHA: sha.String(), Out: out})
	require.NoError(t, err)

	result, err := Publish(&Options{Repo: repoPath, SHA: sha.String(), Out: out})
	require.NoError(t, err)
	assert.Equal(t, sha.String(), result.SHA)

	releases, err := os.ReadDir(filepath.Join(out, releasesDirName))
	require.NoError(t, err)
	assert.Len(t, releases, 1)
}

func TestPublishRejectsInvalidSHA(t *testing.T) {
	t.Parallel()

	repoPath := filepath.Join(t.TempDir(), "repo")
	repo := initPublishTestRepo(t, repoPath)
	commitPublishTestFile(t, repo, repoPath, "dags/a.yaml", "steps: []\n", "initial")

	out := filepath.Join(t.TempDir(), "publish")
	for _, tc := range []struct {
		name string
		sha  string
		want string
	}{
		{"short", "abc123", "full 40-character commit SHA"},
		{"not hex", strings.Repeat("z", 40), "full 40-character commit SHA"},
		{"unknown", strings.Repeat("a", 40), "resolve commit"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			_, err := Publish(&Options{Repo: repoPath, SHA: tc.sha, Out: out})
			require.Error(t, err)
			assert.Contains(t, err.Error(), tc.want)
		})
	}
}

func TestRunPublishesAndPrintsSummary(t *testing.T) {
	requirePublishTestPOSIX(t)
	t.Parallel()

	repoPath := filepath.Join(t.TempDir(), "repo")
	repo := initPublishTestRepo(t, repoPath)
	sha := commitPublishTestFile(t, repo, repoPath, "dags/a.yaml", "steps: []\n", "initial")

	out := filepath.Join(t.TempDir(), "publish")
	var stdout bytes.Buffer
	err := run([]string{"--repo", repoPath, "--sha", sha.String(), "--out", out}, &stdout)
	require.NoError(t, err)
	assert.Contains(t, stdout.String(), sha.String())
	assert.Contains(t, stdout.String(), filepath.Join(out, currentLinkName))
}

func TestRunHelp(t *testing.T) {
	t.Parallel()

	var stdout bytes.Buffer
	err := run([]string{"-h"}, &stdout)
	require.NoError(t, err)
	assert.Contains(t, stdout.String(), "Usage: dagpublish")
}

func TestParseArgsRequiresFlags(t *testing.T) {
	t.Parallel()

	_, err := parseArgs(nil)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "--repo is required")

	_, err = parseArgs([]string{"--repo", "repo", "--sha", strings.Repeat("a", 40)})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "--out is required")

	_, err = parseArgs([]string{
		"--repo", "repo",
		"--sha", strings.Repeat("a", 40),
		"--out", "out",
		"extra",
	})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "unexpected argument")
}

func TestInvalidDocumentsKeepRelease(t *testing.T) {
	requirePublishTestPOSIX(t)
	repoPath, out := t.TempDir(), t.TempDir()
	repo := initPublishTestRepo(t, repoPath)
	publish := func(content string) error {
		sha := commitPublishTestFile(t, repo, repoPath, "dags/a.yaml", content, "update")
		_, err := Publish(&Options{Repo: repoPath, Out: out, SHA: sha.String()})
		return err
	}
	require.NoError(t, publish("steps: []\n"))
	original := readSHAFile(out)
	for _, bad := range []string{"", "steps: []\n---\nbad: ["} {
		require.Error(t, publish(bad))
		require.Equal(t, original, readSHAFile(out))
	}
	require.NoError(t, os.Remove(filepath.Join(out, shaFileName)))
	require.NoError(t, os.Mkdir(filepath.Join(out, shaFileName), 0700))
	require.Error(t, publish("steps: [echo]"))
	require.Equal(t, original, readSHAFile(filepath.Join(out, currentLinkName)))
}
