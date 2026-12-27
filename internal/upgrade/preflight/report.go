// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

// Package preflight inspects an existing installation without opening any
// service, queue, migration or credential writer.
package preflight

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/Masterminds/semver/v3"
	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/cmn/crypto"
)

// Only selected identifiers, counts and fixed messages are reportable. Never
// serialize errors, paths, configuration, heartbeat labels or status records.
type Report struct {
	Result     string      `json:"result"`
	Config     string      `json:"config"`
	Key        string      `json:"key"`
	Components []Component `json:"components"`
	Runs       int         `json:"runs"`
	Waiting    int         `json:"waiting"`
	Findings   []Finding   `json:"findings"`
}

type Component struct {
	Role    string `json:"role"`
	ID      string `json:"id,omitempty"`
	Version string `json:"version,omitempty"`
	State   string `json:"state"`
}

type Finding struct {
	Code      string `json:"code"`
	Action    string `json:"action"`
	Project   string `json:"project,omitempty"`
	DAG       string `json:"dag,omitempty"`
	RunID     string `json:"runId,omitempty"`
	AttemptID string `json:"attemptId,omitempty"`
}

func (r *Report) block(code, action string) {
	r.Findings = append(r.Findings, Finding{Code: code, Action: action})
}

// Check takes nil when configuration loading failed, so the CLI can return
// the same report shape without passing through the parser's diagnostic.
func Check(ctx context.Context, cfg *config.Config) Report {
	r := Report{Config: "unreadable", Key: "unchecked", Findings: []Finding{}}
	r.component("cli", "", config.Version, "local")
	if cfg == nil {
		r.block("config_unreadable", "Check configuration syntax, permissions and referenced secret files.")
	} else {
		r.Config = "loaded"
		if len(cfg.Paths.ConfigFilesUsed) == 0 {
			r.Config = "defaults_or_env"
		}
		if info, err := os.Stat(cfg.Paths.DataDir); err != nil || !info.IsDir() {
			r.block("data_unreadable", "Confirm the data directory and run as its service account.")
		} else {
			r.keys(cfg)
			r.versions(cfg.Paths)
			r.projects(ctx, cfg)
		}
	}
	r.Result = "ready"
	for _, role := range []string{"server", "scheduler", "coordinator", "worker"} {
		if !slices.ContainsFunc(r.Components, func(c Component) bool { return c.Role == role }) {
			r.component(role, "", "", "unknown")
		}
	}
	if slices.ContainsFunc(r.Components, func(c Component) bool { return c.State == "unknown" }) {
		r.Result = "review"
	}
	if len(r.Findings) > 0 {
		r.Result = "blocked"
	}
	return r
}

func (r *Report) keys(cfg *config.Config) {
	key, err := crypto.LookupKey(cfg.Paths.DataDir)
	switch {
	case err != nil || strings.TrimSpace(key) == "":
		r.Key = "unavailable"
		r.block("key_unavailable", "Restore the original store key or supply it in the service environment.")
	case cfg.Desktop != nil && cfg.Desktop.StoreKeyFingerprint != "" && cfg.Desktop.StoreKeyFingerprint != crypto.Fingerprint(key):
		r.Key = "mismatch"
		r.block("key_mismatch", "Restore the key recorded by Dagu Desktop.")
	case os.Getenv("DAGU_ENCRYPTION_KEY") != "":
		r.Key = "environment"
	default:
		r.Key = "file"
	}
	peer := cfg.Core.Peer
	files := []string{peer.CertFile, peer.KeyFile, peer.ClientCaFile, peer.CACertFile, peer.CAKeyFile}
	if tls := cfg.Server.TLS; tls != nil {
		files = append(files, tls.CertFile, tls.KeyFile, tls.CAFile)
	}
	for _, path := range files {
		if path != "" && !readable(path) {
			r.block("tls_unreadable", "Check permissions and contents of configured server and peer TLS files.")
			break
		}
	}
}

func readable(path string) bool {
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
		return false
	}
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	return f.Close() == nil
}

func (r *Report) component(role, id, version, state string) {
	// Reject free-form build strings from untrusted discovery records.
	v, err := semver.StrictNewVersion(strings.TrimPrefix(version, "v"))
	if err != nil || v.String() == "0.0.0" {
		version, state = "", "unknown"
	}
	r.Components = append(r.Components, Component{Role: role, ID: id, Version: version, State: state})
}

// The registry records instance IDs but currently has no version field.
// A server discovery record also identifies its in-process coordinator.
// Heartbeats and discovery are last observations and may outlive a process.
func (r *Report) versions(paths config.PathsConfig) {
	for _, source := range []struct{ role, dir string }{
		{"server", filepath.Join(paths.DataDir, "web-servers")},
		{"worker", filepath.Join(paths.DataDir, "distributed", "workers")},
		{"scheduler", filepath.Join(paths.ServiceRegistryDir, "scheduler")},
		{"coordinator", filepath.Join(paths.ServiceRegistryDir, "coordinator")},
	} {
		entries, err := os.ReadDir(source.dir)
		if err != nil && !os.IsNotExist(err) {
			r.component(source.role, "", "", "unknown")
		}
		for _, entry := range entries {
			if !strings.HasSuffix(entry.Name(), ".json") {
				continue
			}
			var rec struct{ ID, InstanceID, WorkerID, Version, Coordinator string }
			if !entry.Type().IsRegular() {
				r.component(source.role, "", "", "unknown")
				continue
			}
			data, err := os.ReadFile(filepath.Join(source.dir, entry.Name()))
			if err != nil || json.Unmarshal(data, &rec) != nil {
				r.component(source.role, "", "", "unknown")
				continue
			}
			id := rec.ID
			switch source.role {
			case "server":
				id = rec.InstanceID
			case "worker":
				id = rec.WorkerID
			}
			if id == "" {
				rec.Version = ""
			}
			r.component(source.role, id, rec.Version, "recorded")
			if source.role == "server" && rec.Coordinator != "" {
				r.component("coordinator", id, rec.Version, "recorded")
			}
		}
	}
}
