// SPDX-License-Identifier: GPL-3.0-or-later
package opssettings

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"time"

	"github.com/go-git/go-git/v5"
	"github.com/go-git/go-git/v5/plumbing"
)

func HTTPS(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && u.Scheme == "https" && u.Hostname() != "" && u.User == nil && u.Fragment == ""
}

var repoName = regexp.MustCompile("^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$")
var commitID = regexp.MustCompile("^[a-fA-F0-9]{40}$")

func ValidPin(v Item) bool {
	return repoName.MatchString(v.Fields["repo"]) && commitID.MatchString(v.Fields["sha"])
}

// GitPin limits repository selection to local, administrator-mounted checkouts.
func GitPin(v Item) (string, string, error) {
	root := os.Getenv("DAGU_OPS_REPOS")
	if !ValidPin(v) || !filepath.IsAbs(root) {
		return "", "", errors.New("invalid pin or repository root")
	}
	path := filepath.Join(root, v.Fields["repo"])
	info, err := os.Lstat(path)
	if err != nil || !info.IsDir() {
		return "", "", errors.New("repository unavailable")
	}
	repo, err := git.PlainOpen(path)
	if err != nil {
		return "", "", err
	}
	sha := v.Fields["sha"]
	commit, err := repo.CommitObject(plumbing.NewHash(sha))
	if err != nil {
		return "", "", err
	}
	tree, err := commit.Tree()
	if err != nil {
		return "", "", err
	}
	if _, err = tree.Tree("dags"); err != nil {
		return "", "", err
	}
	return path, sha, nil
}

func Notify(ctx context.Context, v Item, text string) error {
	dest := v.Secrets["url"]
	failed := errors.New("webhook delivery failed")
	if !HTTPS(dest) {
		return failed
	}
	payload, err := json.Marshal(map[string]string{"text": text})
	if err != nil {
		return failed
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, dest, bytes.NewReader(payload))
	if err != nil {
		return failed
	}
	req.Header.Set("Content-Type", "application/json")
	client := http.Client{Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, err := client.Do(req)
	if err != nil {
		return failed
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return failed
	}
	return nil
}
