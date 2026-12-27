// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

// Command fork-release prepares and verifies offline staging bundles.
// It never runs an input binary, starts a service, or contacts a registry.
package main

import (
	"bytes"
	"crypto/sha256"
	"debug/buildinfo"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
)

const (
	fork         = "dangyibo1992/dagu"
	command      = "github.com/dagucloud/dagu/v2/cmd"
	entry        = "internal/service/frontend/assets/bundle.js"
	manifestName = "manifest.json"
)

var (
	digest  = regexp.MustCompile(`^[0-9a-f]{64}$`)
	commit  = regexp.MustCompile(`^[0-9a-f]{40}$`)
	forkID  = regexp.MustCompile(`^[0-9]+\.[0-9]+\.[0-9]+-fork\.([1-9][0-9]*|[0-9a-zA-Z.-]+-next)$`)
	notices = []string{"LICENSE", "ui/LICENSE.md", "specs/012-fork-releases/intake.md"}
)

type artifact struct {
	Release  string `json:"release"`
	Revision string `json:"revision"`
	OS       string `json:"os"`
	Arch     string `json:"arch"`
	SHA256   string `json:"sha256"`
}

type manifest struct {
	Format        int               `json:"format"`
	Fork          string            `json:"fork"`
	Binary        artifact          `json:"binary"`
	Rollback      artifact          `json:"rollback"`
	UITree        string            `json:"uiTree"`
	BundleSHA256  string            `json:"embeddedBundleSHA256"`
	Image         string            `json:"image,omitempty"`
	Compatibility string            `json:"dataCompatibility"`
	Files         map[string]string `json:"files"`
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(args []string) error {
	if len(args) == 0 {
		return errors.New("use prepare, verify or check-images with -h")
	}
	flags := flag.NewFlagSet(args[0], flag.ContinueOnError)
	var binary, previous, out, compatibility, evidence, image, expected string
	switch args[0] {
	case "prepare":
		flags.StringVar(&binary, "binary", "", "candidate Go executable")
		flags.StringVar(&out, "out", "", "new local bundle directory")
		flags.StringVar(&compatibility, "compatibility", "", "migration and restore instructions")
		flags.StringVar(&evidence, "evidence", "", "reviewed test results, included as EVIDENCE.md")
	case "verify":
		flags.StringVar(&out, "package", "", "existing bundle directory")
		flags.StringVar(&expected, "manifest-sha256", "", "independently approved manifest digest")
	case "check-images":
	default:
		return fmt.Errorf("unknown subcommand %q", args[0])
	}
	if args[0] != "check-images" {
		flags.StringVar(&previous, "rollback", "", "previous compatible fork executable")
	}
	flags.StringVar(&image, "image", "", "approved ghcr.io/"+fork+"@sha256:<digest>")
	if err := flags.Parse(args[1:]); err != nil {
		return err
	}
	if image != "" || args[0] == "check-images" {
		if err := checkImage(image); err != nil {
			return err
		}
	}
	if args[0] == "check-images" {
		return checkImages(image, flags.Args())
	}
	if flags.NArg() != 0 || out == "" || previous == "" {
		return errors.New("a local package directory and -rollback are required, with no positional arguments")
	}
	if args[0] == "prepare" {
		if binary == "" || evidence == "" || strings.TrimSpace(compatibility) == "" {
			return errors.New("prepare requires -binary, -evidence and -compatibility")
		}
		return prepare(out, binary, previous, compatibility, evidence, image)
	}
	return verify(out, previous, expected, image)
}

func git(args ...string) (string, error) {
	c := exec.Command("git", args...)
	c.Env = append(os.Environ(), "GIT_NO_LAZY_FETCH=1", "GIT_OPTIONAL_LOCKS=0")
	out, err := c.Output()
	if err != nil {
		return "", fmt.Errorf("git %s failed: %w", args[0], err)
	}
	return strings.TrimSpace(string(out)), nil
}

func cleanRevision() (string, error) {
	state, err := git("status", "--porcelain=v1", "--untracked-files=all", "--ignore-submodules=none")
	if err != nil {
		return "", err
	}
	if state != "" {
		return "", errors.New("release checkout is dirty, including staged or untracked files")
	}
	return git("rev-parse", "--verify", "HEAD")
}

func sum(data []byte) string { return fmt.Sprintf("%x", sha256.Sum256(data)) }

func inspect(path string) (artifact, error) {
	info, err := buildinfo.ReadFile(path)
	if err != nil {
		return artifact{}, err
	}
	a, err := describe(info)
	if err != nil {
		return artifact{}, fmt.Errorf("%s: %w", path, err)
	}
	a.SHA256, err = hashFile(path)
	return a, err
}

func describe(info *buildinfo.BuildInfo) (artifact, error) {
	if info.Path != command {
		return artifact{}, errors.New("not a Dagu command")
	}
	var a artifact
	var vcs, clean bool
	for _, s := range info.Settings {
		switch s.Key {
		case "vcs":
			vcs = s.Value == "git"
		case "vcs.modified":
			clean = s.Value == "false"
		case "vcs.revision":
			a.Revision = s.Value
		case "GOOS":
			a.OS = s.Value
		case "GOARCH":
			a.Arch = s.Value
		case "-ldflags":
			fields := strings.Fields(s.Value)
			for i, v := range fields {
				if i > 0 && fields[i-1] == "-X" {
					v = strings.Trim(v, "'\"")
				} else if strings.HasPrefix(v, "-X=") {
					v = strings.Trim(v[3:], "'\"")
				} else {
					continue
				}
				if id, ok := strings.CutPrefix(v, "main.version="); ok {
					a.Release = id
				}
			}
		}
	}
	if !vcs || !clean || !commit.MatchString(a.Revision) || a.OS == "" || a.Arch == "" || !forkID.MatchString(a.Release) {
		return artifact{}, errors.New("expected a clean Git stamp, target and numbered fork release or -next version")
	}
	return a, nil
}

func hashFile(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err = io.Copy(h, f); err != nil {
		return "", err
	}
	return fmt.Sprintf("%x", h.Sum(nil)), nil
}

func (a artifact) filename() string {
	if a.OS == "windows" {
		return "dagu.exe"
	}
	return "dagu"
}

func (m manifest) validate() error {
	if m.Format != 1 || m.Fork != fork || strings.TrimSpace(m.Compatibility) == "" || !commit.MatchString(m.UITree) || !digest.MatchString(m.BundleSHA256) {
		return errors.New("invalid fork release metadata")
	}
	if m.Image != "" {
		if err := checkImage(m.Image); err != nil {
			return err
		}
	}
	for _, a := range []artifact{m.Binary, m.Rollback} {
		if !commit.MatchString(a.Revision) || !digest.MatchString(a.SHA256) || !forkID.MatchString(a.Release) || a.OS == "" || a.Arch == "" {
			return errors.New("missing or invalid artifact metadata")
		}
	}
	if m.Binary.OS != m.Rollback.OS || m.Binary.Arch != m.Rollback.Arch || m.Binary.Release == m.Rollback.Release || m.Binary.SHA256 == m.Rollback.SHA256 {
		return errors.New("rollback requires a different release with the same target")
	}
	if len(m.Files) != len(notices)+1 {
		return errors.New("unexpected files in manifest")
	}
	for _, file := range append(notices, "EVIDENCE.md") {
		if !digest.MatchString(m.Files[file]) {
			return fmt.Errorf("missing digest for %s", file)
		}
	}
	return nil
}

func prepare(out, binary, previous, compatibility, evidence, image string) error {
	rev, err := cleanRevision()
	if err != nil {
		return err
	}
	m := manifest{Format: 1, Fork: fork, Compatibility: compatibility, Image: image, Files: map[string]string{}}
	if m.Binary, err = inspect(binary); err != nil {
		return err
	}
	if m.Binary.Revision != rev {
		return errors.New("binary revision does not match HEAD")
	}
	if m.Rollback, err = inspect(previous); err != nil {
		return err
	}
	if _, err = git("merge-base", "--is-ancestor", m.Rollback.Revision, rev); err != nil {
		return errors.New("rollback revision is absent from this fork's history")
	}
	if m.UITree, err = git("rev-parse", "HEAD:ui"); err != nil {
		return err
	}
	// The Go linker stores this go:embed entry verbatim. A headless build
	// must never be described as a tested UI bundle.
	js, err := os.ReadFile(entry)
	if err != nil {
		return err
	}
	raw, err := os.ReadFile(binary)
	if err != nil {
		return err
	}
	if len(js) == 0 || !bytes.Contains(raw, js) || sum(raw) != m.Binary.SHA256 {
		return errors.New("candidate does not contain this checkout's UI entry or changed during inspection")
	}
	m.BundleSHA256 = sum(js)
	contents := map[string][]byte{}
	for _, file := range append(notices, "EVIDENCE.md") {
		src := file
		if file == "EVIDENCE.md" {
			src = evidence
		}
		contents[file], err = os.ReadFile(src)
		if err != nil {
			return err
		}
		if len(bytes.TrimSpace(contents[file])) == 0 {
			return fmt.Errorf("%s is empty", file)
		}
		m.Files[file] = sum(contents[file])
	}
	if err = m.validate(); err != nil {
		return err
	}
	final, err := cleanRevision()
	if err != nil || final != rev {
		return errors.New("checkout changed during preparation")
	}
	encoded, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return err
	}
	encoded = append(encoded, '\n')
	if err = os.Mkdir(out, 0750); err != nil {
		return err
	}
	if err = os.WriteFile(filepath.Join(out, m.Binary.filename()), raw, 0750); err != nil {
		return err
	}
	for file, data := range contents {
		name := filepath.Join(out, file)
		if err = os.MkdirAll(filepath.Dir(name), 0750); err != nil {
			return err
		}
		if err = os.WriteFile(name, data, 0640); err != nil {
			return err
		}
	}
	// Write the manifest last. Incomplete directories cannot verify.
	if err = os.WriteFile(filepath.Join(out, manifestName), encoded, 0640); err != nil {
		return err
	}
	fmt.Printf("Prepared %s\nManifest SHA256 %s\n", m.Binary.Release, sum(encoded))
	return nil
}

func verify(dir, previous, expected, image string) error {
	if !digest.MatchString(expected) {
		return errors.New("supply a trusted lowercase -manifest-sha256")
	}
	raw, err := os.ReadFile(filepath.Join(dir, manifestName))
	if err != nil {
		return err
	}
	if sum(raw) != expected {
		return errors.New("manifest digest mismatch")
	}
	var m manifest
	if err = json.Unmarshal(raw, &m); err != nil {
		return err
	}
	if err = m.validate(); err != nil {
		return err
	}
	if m.Image != image {
		return errors.New("approved image differs from the manifest")
	}
	files := m.Files
	files[manifestName] = expected
	files[m.Binary.filename()] = m.Binary.SHA256
	err = filepath.WalkDir(dir, func(file string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		rel, err := filepath.Rel(dir, file)
		if err != nil {
			return err
		}
		name := filepath.ToSlash(rel)
		if !d.Type().IsRegular() || files[name] == "" {
			return fmt.Errorf("unexpected package entry %s", name)
		}
		got, err := hashFile(file)
		if err != nil {
			return err
		}
		if got != files[name] {
			return fmt.Errorf("digest mismatch for %s", name)
		}
		delete(files, name)
		return nil
	})
	if err != nil {
		return err
	}
	if len(files) != 0 {
		return errors.New("missing package files")
	}
	for path, want := range map[string]artifact{filepath.Join(dir, m.Binary.filename()): m.Binary, previous: m.Rollback} {
		got, err := inspect(path)
		if err != nil {
			return err
		}
		if got != want {
			return fmt.Errorf("artifact mismatch for %s", path)
		}
	}
	fmt.Printf("Verified %s, rollback %s, target %s/%s\n", m.Binary.Release, m.Rollback.Release, m.Binary.OS, m.Binary.Arch)
	return nil
}
