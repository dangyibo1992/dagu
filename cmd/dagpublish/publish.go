// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package main

import (
	"bytes"
	crand "crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/dagucloud/dagu/v2/internal/gitsync"
	"github.com/go-git/go-git/v5"
	"github.com/go-git/go-git/v5/plumbing"
	"github.com/go-git/go-git/v5/plumbing/filemode"
	"github.com/go-git/go-git/v5/plumbing/object"
	"gopkg.in/yaml.v3"
)

const (
	// sourceDagsDir is the repository subtree published to the output
	// directory.
	sourceDagsDir = "dags"

	// releasesDirName holds one complete release per published commit,
	// keyed by its full SHA.
	releasesDirName = "releases"

	// stagingDirName holds a release until it is fully written and
	// renamed into releases.
	stagingDirName = ".staging"

	// currentLinkName is the symlink consumers read. It is swapped
	// atomically after staging succeeds.
	currentLinkName = "current"

	// shaFileName records the published commit outside the DAG
	// directory.
	shaFileName = "current.sha"

	// filePerm and dirPerm follow the repository convention of keeping
	// published content private to the publishing user.
	filePerm = 0o600
	dirPerm  = 0o750

	// tmpLinkAttempts bounds the retries for finding a free temporary
	// link name before the atomic swap.
	tmpLinkAttempts = 100
)

// Options configures one publish run.
type Options struct {
	// Repo is the path of the local Git repository, opened read-only.
	Repo string
	// SHA is the full pinned commit SHA to publish.
	SHA string
	// Out is the dedicated publish output directory.
	Out string
}

// Result describes a completed publish.
type Result struct {
	// SHA is the published commit.
	SHA string
	// Files is the number of YAML files published.
	Files int
	// Current is the output path of the current symlink.
	Current string
	// Previous is the SHA recorded by the last publish, or "".
	Previous string
}

// stagedFile is a regular YAML blob under dags/ in the pinned tree.
type stagedFile struct {
	// relPath is the slash-separated path under dags/.
	relPath string
}

// Publish copies the YAML files of dags/ at the pinned commit into a new
// release under Out, validates them, and swaps the current symlink
// atomically. Failures before the swap leave the previous layout
// untouched. A failed swap removes a newly created release but preserves
// a reused one. The release and its SHA become visible together.
func Publish(opts *Options) (*Result, error) {
	if opts == nil {
		return nil, errors.New("publish options are required")
	}
	sha, err := parseSHA(opts.SHA)
	if err != nil {
		return nil, err
	}
	if opts.Repo == "" {
		return nil, errors.New("repo path is required")
	}
	if opts.Out == "" {
		return nil, errors.New("out path is required")
	}

	tree, err := commitTree(opts.Repo, sha)
	if err != nil {
		return nil, err
	}
	dagsTree, err := tree.Tree(sourceDagsDir)
	if err != nil {
		return nil, fmt.Errorf("no %s/ directory at commit %s: %w", sourceDagsDir, sha, err)
	}

	files, err := collectYAMLFiles(dagsTree)
	if err != nil {
		return nil, err
	}
	if len(files) == 0 {
		return nil, fmt.Errorf("empty tree: no YAML files under %s/ at commit %s", sourceDagsDir, sha)
	}
	if err := validateYAML(dagsTree, files); err != nil {
		return nil, err
	}

	out, err := filepath.Abs(opts.Out)
	if err != nil {
		return nil, fmt.Errorf("resolve out path: %w", err)
	}
	previous := readSHAFile(out)
	if err := prepareOutputDirs(out); err != nil {
		return nil, err
	}

	// Both the SHA and DAGs follow the same atomic symlink swap.
	target := filepath.Join(currentLinkName, shaFileName)
	record := filepath.Join(out, shaFileName)
	if existing, _ := os.Readlink(record); existing != target {
		if err := os.Symlink(target, record); err != nil {
			return nil, fmt.Errorf("prepare release record: %w", err)
		}
	}
	created, err := stageRelease(out, sha, dagsTree, files)
	if err != nil {
		return nil, err
	}

	linkPath := filepath.Join(out, currentLinkName)
	if err := swapCurrentLink(out, sha); err != nil {
		if created {
			// Roll back the freshly staged release so that the
			// output keeps only what was published before. A
			// release reused from an earlier publish stays.
			if cleanupErr := os.RemoveAll(filepath.Join(out, releasesDirName, sha)); cleanupErr != nil {
				return nil, fmt.Errorf("publish: %w; roll back release: %w", err, cleanupErr)
			}
		}
		return nil, err
	}

	return &Result{
		SHA:      sha,
		Files:    len(files),
		Current:  linkPath,
		Previous: previous,
	}, nil
}

// commitTree opens the repository read-only and returns the tree of the
// pinned commit, which must already exist in the local object store.
func commitTree(repoPath, sha string) (*object.Tree, error) {
	repo, err := git.PlainOpenWithOptions(repoPath, &git.PlainOpenOptions{DetectDotGit: true})
	if err != nil {
		return nil, fmt.Errorf("open repository %s: %w", repoPath, err)
	}
	commit, err := repo.CommitObject(plumbing.NewHash(sha))
	if err != nil {
		return nil, fmt.Errorf("resolve commit %s in %s: %w", sha, repoPath, err)
	}
	tree, err := commit.Tree()
	if err != nil {
		return nil, fmt.Errorf("read tree of commit %s: %w", sha, err)
	}
	return tree, nil
}

// parseSHA requires a full 40-hex commit SHA so that the release
// directory name and the recorded SHA are unambiguous.
func parseSHA(s string) (string, error) {
	sha := strings.ToLower(strings.TrimSpace(s))
	if len(sha) != 40 || !isHex(sha) {
		return "", fmt.Errorf("sha must be a full 40-character commit SHA, got %q", s)
	}
	return sha, nil
}

func isHex(s string) bool {
	for _, c := range s {
		if (c < '0' || c > '9') && (c < 'a' || c > 'f') {
			return false
		}
	}
	return true
}

// collectYAMLFiles lists the regular YAML blobs of the dags tree.
// Symlinks and submodules reject the whole publish: nothing under dags/
// may point outside the pinned tree. Files without a .yaml or .yml
// suffix are not published.
func collectYAMLFiles(tree *object.Tree) ([]stagedFile, error) {
	var files []stagedFile
	walker := object.NewTreeWalker(tree, true, nil)
	defer walker.Close()
	for {
		name, entry, err := walker.Next()
		if errors.Is(err, io.EOF) {
			if name != "" {
				return nil, fmt.Errorf("incomplete tree walk at %s/%s: %w", sourceDagsDir, name, err)
			}
			return files, nil
		}
		if err != nil {
			return nil, fmt.Errorf("walk %s/ tree: %w", sourceDagsDir, err)
		}
		if !filepath.IsLocal(filepath.FromSlash(name)) {
			return nil, fmt.Errorf("invalid DAG path %q", name)
		}
		switch entry.Mode {
		case filemode.Symlink:
			return nil, fmt.Errorf("rejecting symlink %s/%s: symlinks are not published", sourceDagsDir, name)
		case filemode.Submodule:
			return nil, fmt.Errorf("rejecting submodule %s/%s: submodules are not published", sourceDagsDir, name)
		case filemode.Regular, filemode.Deprecated, filemode.Executable:
			if !strings.HasSuffix(name, ".yaml") && !strings.HasSuffix(name, ".yml") {
				continue
			}
			files = append(files, stagedFile{relPath: name})
		case filemode.Dir:
			// The walker recurses into directories.
		case filemode.Empty:
			fallthrough
		default:
			return nil, fmt.Errorf("unsupported mode %s at %s/%s", entry.Mode, sourceDagsDir, name)
		}
	}
}

// validateYAML parses every published file. A DAG file must be a YAML
// mapping, and one invalid file rejects the whole publish before
// anything is written.
func validateYAML(tree *object.Tree, files []stagedFile) error {
	for _, f := range files {
		data, err := readBlob(tree, f)
		if err != nil {
			return err
		}
		decoder := yaml.NewDecoder(bytes.NewReader(data))
		first := true
		for {
			var doc map[string]any
			err := decoder.Decode(&doc)
			if errors.Is(err, io.EOF) && !first {
				break
			}
			if err != nil || len(doc) == 0 {
				return fmt.Errorf("invalid YAML %s/%s: expected nonempty mapping (%v)", sourceDagsDir, f.relPath, err)
			}
			first = false
		}
	}
	return nil
}

func readBlob(tree *object.Tree, f stagedFile) ([]byte, error) {
	file, err := tree.File(f.relPath)
	if err != nil {
		return nil, fmt.Errorf("read %s/%s: %w", sourceDagsDir, f.relPath, err)
	}
	r, err := file.Reader()
	if err != nil {
		return nil, fmt.Errorf("read %s/%s: %w", sourceDagsDir, f.relPath, err)
	}
	defer func() { _ = r.Close() }()

	data, err := io.ReadAll(r)
	if err != nil {
		return nil, fmt.Errorf("read %s/%s: %w", sourceDagsDir, f.relPath, err)
	}
	return data, nil
}

func prepareOutputDirs(out string) error {
	for _, dir := range []string{releasesDirName, stagingDirName} {
		if err := os.MkdirAll(filepath.Join(out, dir), dirPerm); err != nil {
			return fmt.Errorf("prepare output dir: %w", err)
		}
	}
	return nil
}

// stageRelease writes the files of the pinned tree into a staging
// directory and renames it into releases. It reports whether this run
// created the release directory, so a later failure can remove it. A
// release directory left by a previous publish of the same commit is
// reused as is.
func stageRelease(out, sha string, tree *object.Tree, files []stagedFile) (bool, error) {
	releaseDir := filepath.Join(out, releasesDirName, sha)
	if info, err := os.Lstat(releaseDir); err == nil {
		if !info.IsDir() || readSHAFile(releaseDir) != sha {
			return false, fmt.Errorf("invalid existing release %s", sha)
		}
		return false, nil
	} else if !errors.Is(err, fs.ErrNotExist) {
		return false, fmt.Errorf("check release directory: %w", err)
	}

	stagingDir, err := os.MkdirTemp(filepath.Join(out, stagingDirName), sha+"-")
	if err != nil {
		return false, fmt.Errorf("create staging directory: %w", err)
	}
	if err := os.Chmod(stagingDir, dirPerm); err != nil {
		_ = os.RemoveAll(stagingDir)
		return false, fmt.Errorf("set staging directory permissions: %w", err)
	}

	if err := os.WriteFile(filepath.Join(stagingDir, shaFileName), []byte(sha+"\n"), filePerm); err != nil {
		_ = os.RemoveAll(stagingDir)
		return false, err
	}
	if err := writeReleaseFiles(stagingDir, sha, tree, files); err != nil {
		_ = os.RemoveAll(stagingDir)
		return false, err
	}
	if err := os.Rename(stagingDir, releaseDir); err != nil {
		_ = os.RemoveAll(stagingDir)
		return false, fmt.Errorf("stage release: %w", err)
	}
	return true, nil
}

func writeReleaseFiles(stagingDir, sha string, tree *object.Tree, files []stagedFile) error {
	for _, f := range files {
		data, err := readBlob(tree, f)
		if err != nil {
			return err
		}
		dst := filepath.Join(stagingDir, sourceDagsDir, filepath.FromSlash(f.relPath))
		if err := os.MkdirAll(filepath.Dir(dst), dirPerm); err != nil {
			return fmt.Errorf("create directory for %s: %w", f.relPath, err)
		}
		if err := os.WriteFile(dst, data, filePerm); err != nil {
			return fmt.Errorf("write %s: %w", f.relPath, err)
		}
		// Use the pinned blob, never a mutable checkout or active release.
		name, record := gitsync.PublishedDefinitionRecord(sha, f.relPath, gitsync.ComputeContentHash(data))
		path := filepath.Join(stagingDir, name)
		if err := os.MkdirAll(filepath.Dir(path), dirPerm); err != nil {
			return fmt.Errorf("create definition manifest: %w", err)
		}
		if err := os.WriteFile(path, record, filePerm); err != nil {
			return fmt.Errorf("record definition %s: %w", f.relPath, err)
		}
	}
	return nil
}

// swapCurrentLink points current at the new release with a single
// rename, so consumers never observe a missing or partially written
// link. The link is relative, which keeps the output directory
// relocatable.
func swapCurrentLink(out, sha string) error {
	target := filepath.Join(releasesDirName, sha)
	currentPath := filepath.Join(out, currentLinkName)

	tmpLink, err := createTempLink(out, target, sha)
	if err != nil {
		return err
	}
	if err := os.Rename(tmpLink, currentPath); err != nil {
		_ = os.Remove(tmpLink)
		return fmt.Errorf("swap %s: %w", currentPath, err)
	}
	return nil
}

func createTempLink(out, target, sha string) (string, error) {
	for range tmpLinkAttempts {
		tmp := filepath.Join(out, fmt.Sprintf(".current-%s-%s.tmp", sha[:7], randomHex()))
		if err := os.Symlink(target, tmp); err == nil {
			return tmp, nil
		} else if !errors.Is(err, fs.ErrExist) {
			return "", fmt.Errorf("create temporary link: %w", err)
		}
	}
	return "", errors.New("could not find a free temporary link name")
}

func randomHex() string {
	var b [8]byte
	if _, err := crand.Read(b[:]); err != nil {
		return "0"
	}
	return hex.EncodeToString(b[:])
}

// readSHAFile returns the SHA recorded by the last publish, or "" when
// the record is missing or unreadable.
func readSHAFile(out string) string {
	data, err := os.ReadFile(filepath.Join(out, shaFileName)) //nolint:gosec // the record is a fixed file name under the configured output directory
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(data))
}
