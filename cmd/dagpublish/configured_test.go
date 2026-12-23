// SPDX-License-Identifier: GPL-3.0-or-later
package main

import (
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/dagucloud/dagu/v2/internal/opssettings"
	"github.com/stretchr/testify/require"
)

func TestConfiguredPublish(t *testing.T) {
	requirePublishTestPOSIX(t)
	dir := t.TempDir()
	key := filepath.Join(dir, "key")
	require.NoError(t, os.WriteFile(key, []byte(strings.Repeat("k", 48)), 0600))
	t.Setenv("DAGU_OPS_REPOS", dir)
	t.Setenv("DAGU_OPS_DIR", dir)
	t.Setenv("DAGU_OPS_KEY_FILE", key)
	repoPath := filepath.Join(dir, "team")
	repo := initPublishTestRepo(t, repoPath)
	sha := commitPublishTestFile(t, repo, repoPath, "dags/sample.yaml", "steps:\n  - command: echo hello\n", "sample")
	pin := opssettings.Item{Kind: "git", Enabled: true, Fields: map[string]string{"repo": "team", "sha": sha.String()}}
	_, err := opssettings.Commit(0, "admin", "save", pin)
	require.NoError(t, err)
	args := []string{"--configured", "--out", filepath.Join(dir, "out")}
	require.NoError(t, run(args, io.Discard))
	require.Error(t, run(append(args, "--repo", repoPath), io.Discard))
	pin.Enabled = false
	_, err = opssettings.Commit(1, "admin", "save", pin)
	require.NoError(t, err)
	require.Error(t, run(args, io.Discard))
}
