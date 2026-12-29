// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"context"
	"path/filepath"
	"strings"
	"sync"

	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/persis"
)

// gitFileAccess captures one project's Git write policy for one request.
// A list or SSE refresh shares one snapshot across all its rows.
type gitFileAccess struct {
	root        string
	realRoot    func() (string, error)
	primary     bool
	mounts      map[string]bool
	unavailable bool
}

func (a *API) gitFileAccess(ctx context.Context) gitFileAccess {
	access := gitFileAccess{primary: a.dagWritesDisabled.Load()}
	if a.syncSources == nil {
		return access
	}
	sources, err := a.syncSources.ListSources(ctx)
	if err == nil && len(sources) == 0 {
		return access
	}
	access.unavailable = err != nil
	access.root = a.config.Paths.DAGsDir
	access.realRoot = sync.OnceValues(func() (string, error) { return filepath.EvalSymlinks(a.config.Paths.DAGsDir) })
	access.mounts = make(map[string]bool, len(sources))
	for _, src := range sources {
		if cfg := src.Config; cfg != nil {
			access.mounts[src.ID] = cfg.Enabled && !cfg.PushEnabled
		}
	}
	return access
}

func (access gitFileAccess) readOnly(location string) bool {
	if access.mounts == nil || location == "" {
		return access.primary
	}
	rel, err := filepath.Rel(access.root, location)
	if err != nil || !filepath.IsLocal(rel) {
		// File-backed lookups follow links, including a symlinked DAG root.
		if root, e := access.realRoot(); e == nil {
			rel, err = filepath.Rel(root, location)
		}
		if err != nil || !filepath.IsLocal(rel) {
			return access.primary
		}
	}
	dir, tail, _ := strings.Cut(filepath.ToSlash(rel), "/")
	if strings.EqualFold(dir, "repos") {
		if access.unavailable {
			return true
		}
		id, _, _ := strings.Cut(tail, "/")
		if readOnly, ok := access.mounts[strings.ToLower(id)]; ok {
			// An alias on a case-insensitive volume can never grant a
			// write to a different directory on a case-sensitive one.
			return readOnly || (access.primary && (dir != "repos" || id != strings.ToLower(id)))
		}
	}
	return access.primary
}

func (access gitFileAccess) flag(dag *ir.DAG) *bool {
	if dag != nil && access.readOnly(dag.Location) {
		return ptrOf(true)
	}
	return nil
}

func (a *API) guardDAGWrite(ctx context.Context, dag *ir.DAG) context.Context {
	if a.syncSources == nil || dag == nil {
		return ctx
	}
	return persis.WithDAGWriteCheck(ctx, func(entry, source string) error {
		// The Git mode may have changed while the save waited for its lock.
		access := a.gitFileAccess(ctx)
		if source != dag.Location || access.readOnly(entry) || access.readOnly(source) {
			return errDAGWritesDisabled
		}
		return nil
	})
}
