// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package gitsync

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

var publishedSHA = regexp.MustCompile("^[0-9a-f]{40}$")

// PublishedDefinitionRecord returns one entry in dagpublish's per-release
// manifest. A path digest keeps names bounded and makes lookups independent
// of the number of DAGs in the release. rel is relative to the dags tree.
func PublishedDefinitionRecord(commit, rel, definitionHash string) (string, []byte) {
	key := fmt.Sprintf("%x", sha256.Sum256([]byte(filepath.ToSlash(rel))))
	return filepath.Join("definitions", key), []byte(commit + "\n" + key + "\n" + definitionHash + "\n")
}

// PublishedDefinitionCommit returns the pinned Git commit only when the
// executed definition, published blob and on-disk YAML agree. Unpublished
// directories and older releases without a manifest return no attribution.
func PublishedDefinitionCommit(dagsDir, sourceFile, definitionHash string) string {
	if filepath.Base(dagsDir) != "dags" || sourceFile == "" || len(definitionHash) != len("sha256:")+sha256.Size*2 {
		return ""
	}
	dir, err := filepath.Abs(dagsDir)
	if err != nil {
		return ""
	}
	release := filepath.Dir(dir)
	if filepath.Base(release) == "current" {
		// Resolve the pointer once; never mix a release with a later current.sha.
		target, err := os.Readlink(release)
		if err != nil || filepath.Dir(target) != "releases" || target != filepath.Join("releases", filepath.Base(target)) {
			return ""
		}
		release = filepath.Join(filepath.Dir(release), target)
	}
	sha := filepath.Base(release)
	parent := filepath.Dir(release)
	if filepath.Base(parent) != "releases" || !publishedSHA.MatchString(sha) || sha == strings.Repeat("0", 40) {
		return ""
	}
	out := filepath.Dir(parent)
	// Use the publish root rather than the dags directory as the trust boundary.
	// This also rejects symlinks in releases, the SHA directory or dags itself.
	rel := filepath.FromSlash(sourceFile)
	if filepath.Clean(rel) != rel {
		return ""
	}
	if filepath.IsAbs(rel) {
		rel, err = relativePathWithinBase(dir, sourceFile)
		if err != nil {
			rel, err = relativePathWithinBase(filepath.Join(release, "dags"), sourceFile)
			if err != nil {
				return ""
			}
		}
	}
	if !filepath.IsLocal(rel) || (filepath.Ext(rel) != ".yaml" && filepath.Ext(rel) != ".yml") {
		return ""
	}
	record, expected := PublishedDefinitionRecord(sha, rel, definitionHash)
	if !matchesPublishRecord(out, filepath.Join(release, "current.sha"), []byte(sha+"\n")) ||
		!matchesPublishRecord(out, filepath.Join(release, record), expected) {
		return ""
	}
	actual, err := safeHashFileWithinBase(out, filepath.Join(release, "dags", rel))
	if err != nil || actual != definitionHash {
		return ""
	}
	return sha
}

func matchesPublishRecord(out, path string, expected []byte) bool {
	f, err := safeOpenFileWithinBase(out, path)
	if err != nil {
		return false
	}
	defer func() { _ = f.Close() }()
	data, err := io.ReadAll(io.LimitReader(f, int64(len(expected)+1)))
	return err == nil && bytes.Equal(data, expected)
}
