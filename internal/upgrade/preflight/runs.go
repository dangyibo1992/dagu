// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package preflight

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/dispatch"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/persis/file"
	filedagrun "github.com/dagucloud/dagu/v2/internal/persis/file/dagrun"
	"github.com/dagucloud/dagu/v2/internal/persis/file/projectregistry"
	"github.com/dagucloud/dagu/v2/internal/runtime/workspacebundle"
)

func (r *Report) projects(ctx context.Context, cfg *config.Config) {
	if !cfg.ProjectsEnabled {
		r.scan(ctx, "default", cfg.Paths.DAGRunsDir, cfg.DefaultExecMode)
		r.scan(ctx, "default", file.EphemeralDAGRunsDir(cfg.Paths.DAGRunsDir), cfg.DefaultExecMode)
		return
	}
	projects, err := projectregistry.New(cfg.Paths.DataDir).List(ctx)
	if err != nil || len(projects) == 0 {
		r.block("projects_unreadable", "Check the project registry and migration state.")
		return
	}
	for _, p := range projects {
		paths, err := cfg.ProjectPaths(p.Name)
		lib, libErr := cfg.LibraryPaths(p.Name)
		if err != nil || libErr != nil {
			r.block("projects_unreadable", "Check registered project paths.")
			continue
		}
		for _, scope := range []struct {
			name  string
			paths config.ProjectPaths
		}{{p.Name, paths}, {p.Name + "/library", lib}} {
			r.scan(ctx, scope.name, scope.paths.DAGRunsDir, cfg.DefaultExecMode)
			r.scan(ctx, scope.name, filepath.Join(scope.paths.OtherStateDir, "dag-runs-ephemeral"), cfg.DefaultExecMode)
		}
	}
}

// History indexes and queue readers can rebuild state. Read the actual
// attempts instead, including nested runs, with the normal status decoder.
func (r *Report) scan(ctx context.Context, project, root string, mode config.ExecutionMode) {
	err := filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err != nil {
			if path == root && errors.Is(err, fs.ErrNotExist) {
				return nil
			}
			return err
		}
		if entry.Type()&fs.ModeSymlink != 0 {
			return fs.ErrInvalid
		}
		if !entry.IsDir() {
			if path == root {
				return fs.ErrInvalid
			}
			return nil
		}
		if path == root {
			return nil
		}
		if filedagrun.IsAttemptDirName(entry.Name()) {
			return fs.SkipDir
		}
		if _, err := filedagrun.NewDAGRun(path); err != nil {
			return nil
		}
		latest, err := latestVisible(path)
		if err != nil {
			return err
		}
		if latest != "" {
			r.attempt(ctx, project, latest, mode)
		}
		return nil
	})
	if err != nil {
		r.Findings = append(r.Findings, Finding{Project: project, Code: "history_unreadable", Action: "Check access to run history and scan again."})
	}
}

// os.ReadDir sorts by name. Current attempts rank above legacy attempts.
// A missing or broken latest record must not expose an older success.
func latestVisible(dir string) (string, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return "", err
	}
	var latest string
	for _, entry := range entries {
		name := entry.Name()
		if !entry.IsDir() || strings.HasPrefix(name, ".") || !filedagrun.IsAttemptDirName(name) {
			continue
		}
		if strings.HasPrefix(name, filedagrun.LegacyAttemptDirPrefix) && strings.HasPrefix(latest, filedagrun.AttemptDirPrefix) {
			continue
		}
		latest = name
	}
	if latest == "" {
		return "", nil
	}
	return filepath.Join(dir, latest), nil
}

func (r *Report) attempt(ctx context.Context, project, dir string, mode config.ExecutionMode) {
	f := Finding{Project: project}
	block := func(code, action string) {
		f.Code, f.Action = code, action
		r.Findings = append(r.Findings, f)
	}
	statusPath := filepath.Join(dir, filedagrun.JSONLStatusFile)
	att, err := filedagrun.NewAttempt(statusPath, nil)
	if err != nil || !regular(statusPath) {
		block("status_unreadable", "Check the latest visible attempt in this project.")
		return
	}
	st, err := att.ReadStatusUncached(ctx)
	if err != nil || st == nil || st.Name == "" || st.DAGRunID == "" || st.Status.String() == "unknown" || (st.AttemptID != "" && st.AttemptID != att.ID()) {
		block("status_unreadable", "Check the latest visible attempt in this project.")
		return
	}
	r.Runs++
	f.DAG, f.RunID, f.AttemptID = st.Name, st.DAGRunID, att.ID()
	switch st.Status {
	case ir.Running:
		block("running", "Drain active runs before replacing writers.")
		return
	case ir.Queued:
		if st.TriggerType == ir.TriggerTypeRetry || st.Retried != nil || st.Resume {
			block("queued_retry", "Settle the retry before switching. Never withdraw it with an older CLI.")
		}
		if !workspacebundle.ResumesReview(st) {
			return
		}
	case ir.Waiting:
		r.Waiting++
	default:
		return
	}
	if !regular(filepath.Join(dir, filedagrun.DAGDefinition)) {
		block("definition_unreadable", "Restore the attempt's saved workflow definition.")
		return
	}
	dag, err := att.ReadDAG(ctx)
	if err != nil || dag.Name != st.Name {
		block("definition_unreadable", "Restore the attempt's saved workflow definition.")
		return
	}
	saved := st.WaitingBundle
	if saved == nil {
		worker := st.WorkerID
		if st.Status == ir.Queued && st.Retried != nil {
			worker = st.Retried.WorkerID
		}
		distributed := dispatch.IsRemoteWorkerID(worker) || dispatch.ShouldDispatchToCoordinator(dag, true, mode)
		if distributed && dag.HasFileDependencies() {
			block("missing_snapshot", "Start a new run for fresh review. Do not substitute live files.")
		}
		return
	}
	store := workspacebundle.NewStore(filepath.Join(dir, ".waiting-files"), workspacebundle.DefaultLimits())
	_, pathErr := workspacebundle.NormalizeRelativePath(saved.DAGPath)
	err = store.VerifyReadOnly(ctx, workspacebundle.ReviewDigest(st))
	switch {
	case pathErr != nil || errors.Is(err, workspacebundle.ErrInvalidBundle):
		block("invalid_snapshot", "Restore the reviewed snapshot or start a new run for review.")
	case errors.Is(err, fs.ErrNotExist):
		block("missing_snapshot", "Restore the reviewed snapshot or start a new run for review.")
	case err != nil:
		block("snapshot_unreadable", "Check access to the retained snapshot.")
	}
}

func regular(path string) bool {
	info, err := os.Lstat(path)
	return err == nil && info.Mode().IsRegular()
}
