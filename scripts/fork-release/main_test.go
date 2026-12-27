// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package main

import (
	"debug/buildinfo"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime/debug"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestSourceVersion(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("..", "..", "cmd", "VERSION"))
	require.NoError(t, err)
	require.Regexp(t, forkID, strings.TrimSpace(string(data)))
}

func TestReleaseIDs(t *testing.T) {
	for _, id := range []string{"2.32.0-fork.1", "2.32.0-fork.10", "2.32.0-fork.1-next", "0.0.0-fork.ci.first-next"} {
		require.Regexp(t, forkID, id)
	}
	for _, id := range []string{"2.32.0", "2.32.0-fork.0", "2.32.0-fork.01", "2.32.0-fork.local", "2.32.0-fork.1-rc"} {
		require.NotRegexp(t, forkID, id)
	}
}

func TestBuildStamp(t *testing.T) {
	stamp := func() *buildinfo.BuildInfo {
		return &buildinfo.BuildInfo{Path: command, Settings: []debug.BuildSetting{
			{Key: "vcs", Value: "git"}, {Key: "vcs.revision", Value: strings.Repeat("a", 40)},
			{Key: "vcs.modified", Value: "false"}, {Key: "GOOS", Value: "linux"}, {Key: "GOARCH", Value: "amd64"},
			{Key: "-ldflags", Value: "-s -w -X 'main.version=0.0.0-fork.local.1-next'"},
		}}
	}
	got, err := describe(stamp())
	require.NoError(t, err)
	require.Equal(t, "0.0.0-fork.local.1-next", got.Release)
	require.Equal(t, "dagu", got.filename())
	for key, value := range map[string]string{"vcs": "", "vcs.modified": "true", "vcs.revision": "", "GOOS": "", "GOARCH": "", "-ldflags": "-X main.version=2.44.1"} {
		t.Run(key, func(t *testing.T) {
			info := stamp()
			for i, s := range info.Settings {
				if s.Key == key {
					info.Settings[i].Value = value
				}
			}
			_, err := describe(info)
			require.Error(t, err)
		})
	}
	_, err = describe(&buildinfo.BuildInfo{})
	require.Error(t, err)
}

func TestDirtyCheckout(t *testing.T) {
	t.Chdir(t.TempDir())
	_, err := git("init", "-q")
	require.NoError(t, err)
	require.NoError(t, os.WriteFile("unexpected", []byte("new"), 0600))
	_, err = cleanRevision()
	require.ErrorContains(t, err, "dirty")
	_, err = git("add", "unexpected")
	require.NoError(t, err)
	_, err = cleanRevision()
	require.ErrorContains(t, err, "dirty")
}

func TestImagePolicy(t *testing.T) {
	repo := "ghcr.io/" + fork
	pin := "@sha256:" + strings.Repeat("1", 64)
	image := repo + pin
	require.NoError(t, checkImage(image))
	for _, bad := range []string{"", repo, repo + ":latest", repo + ":1.2.3", "ghcr.io/dagucloud/dagu" + pin, repo + "-other" + pin, repo + pin + "0"} {
		require.Error(t, checkImage(bad))
	}
	compose := "services:\n  server:\n    image: " + image + "\n"
	k8s := "spec:\n  template:\n    spec:\n      containers:\n      - image: " + image + "\n"
	n, err := inspectYAML(strings.NewReader(compose+"---\n"+k8s), image)
	require.NoError(t, err)
	require.Equal(t, 2, n)
	require.Error(t, checkImages(image, nil))
	file := filepath.Join(t.TempDir(), "rendered.yaml")
	for _, bad := range []string{
		"", "image: " + image, "invalid: [", compose + "    build: .", compose + "  worker: {}",
		compose + "  worker:\n    image: ghcr.io/dagucloud/dagu:latest",
		k8s + "      initContainers:\n      - image: " + repo + ":stable",
		k8s + "      - image: " + repo + "@sha256:" + strings.Repeat("2", 64),
		k8s + "---\n" + strings.Replace(k8s, image, "dagu:latest", 1),
	} {
		require.NoError(t, os.WriteFile(file, []byte(bad), 0600))
		require.Error(t, checkImages(image, []string{file}), bad)
	}
}

func TestPackageIntegrity(t *testing.T) {
	dir := t.TempDir()
	app := artifact{Release: "1.0.0-fork.test.1-next", Revision: strings.Repeat("a", 40), SHA256: sum([]byte("app")), OS: "windows", Arch: "amd64"}
	m := manifest{Format: 1, Fork: fork, Binary: app, Rollback: app, UITree: app.Revision, BundleSHA256: sum([]byte("entry")), Compatibility: "restore backup", Files: map[string]string{}}
	for _, name := range append(notices, "EVIDENCE.md") {
		m.Files[name] = sum([]byte(name))
	}
	require.Error(t, m.validate())
	m.Rollback.Release = "1.0.0-fork.test.0-next"
	m.Rollback.SHA256 = sum([]byte("previous"))
	m.Rollback.OS = "linux"
	require.Error(t, m.validate())
	m.Rollback.OS = app.OS
	require.NoError(t, m.validate())
	raw, err := json.Marshal(m)
	require.NoError(t, err)
	require.NoError(t, os.WriteFile(filepath.Join(dir, manifestName), raw, 0600))
	verifyDir := func() error { return verify(dir, "previous", sum(raw), "") }
	require.ErrorContains(t, verify(dir, "previous", sum(nil), ""), "manifest digest")
	require.ErrorContains(t, verifyDir(), "missing package files")
	filename := filepath.Join(dir, app.filename())
	require.NoError(t, os.WriteFile(filename, []byte("changed"), 0600))
	require.ErrorContains(t, verifyDir(), "digest mismatch")
	require.NoError(t, os.WriteFile(filename, []byte("app"), 0600))
	require.NoError(t, os.WriteFile(filepath.Join(dir, "extra"), nil, 0600))
	require.ErrorContains(t, verifyDir(), "unexpected package entry")
}
