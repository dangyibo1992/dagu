// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"context"
	"errors"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"

	"github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/gitsync"
	"github.com/dagucloud/dagu/v2/internal/persis"
	"github.com/dagucloud/dagu/v2/internal/project"
)

// readmeFileName is the only file name this endpoint serves beside a DAG.
const readmeFileName = "README.md"

// maxReadmeBytes bounds the README a DAG directory serves, so a large
// tracked file cannot be pulled through a DAG read.
const maxReadmeBytes = int64(1 << 20) // 1 MiB

// errReadmeNotFound reports a DAG without a README that Git sync tracks in
// the DAG YAML's own directory.
var errReadmeNotFound = &Error{
	Code:       api.ErrorCodeNotFound,
	Message:    "README not found beside DAG",
	HTTPStatus: http.StatusNotFound,
}

// GetDAGReadme returns the README.md that Git sync tracks beside the DAG's
// YAML file in the addressed project. Only a tracked file named README.md
// in the YAML's own directory is served, so the endpoint can never read
// another file or one outside the project's DAG directory.
func (a *API) GetDAGReadme(ctx context.Context, request api.GetDAGReadmeRequestObject) (api.GetDAGReadmeResponseObject, error) {
	if err := a.requireSyncRead(ctx); err != nil {
		return nil, err
	}
	if err := a.requireReadmeProjectScope(ctx); err != nil {
		return nil, err
	}
	if a.syncService == nil {
		// Without Git sync no YAML is tracked, so no README beside one
		// exists.
		return nil, errReadmeNotFound
	}

	dag, err := a.dagRepository.GetDetails(ctx, request.FileName, persis.DAGLoadOptions{AllowBuildErrors: true})
	if err != nil {
		if errors.Is(err, os.ErrNotExist) || errors.Is(err, persis.ErrDAGNotFound) {
			return nil, errReadmeNotFound
		}
		return nil, err
	}
	if err := a.requireWorkspaceVisible(ctx, dagWorkspaceName(dag)); err != nil {
		return nil, err
	}

	content, readmePath, err := a.trackedReadmeContent(ctx, dag.Location)
	if err != nil {
		return nil, err
	}
	return api.GetDAGReadme200JSONResponse{Path: readmePath, Content: content}, nil
}

// requireReadmeProjectScope refuses a request whose project scope names a
// project other than the one this API serves. dispatchProjects only routes
// a request to the API of the project it names, so the check can only trip
// on a scope that lost its way, and it answers 404 to keep a project's API
// from serving another project's README.
func (a *API) requireReadmeProjectScope(ctx context.Context) error {
	scope, ok := projectScopeFrom(ctx)
	if !ok {
		// Without a scope the request reaches the default project's API,
		// which serves the whole install while projects are off.
		return nil
	}
	bound := a.dagRunMgr.Project()
	if bound == "" {
		bound = project.DefaultName
	}
	if strings.EqualFold(scope.Project.Name, bound) {
		return nil
	}
	return errReadmeNotFound
}

// trackedReadmeContent returns the content of the README.md that Git sync
// tracks in the directory of the DAG's YAML file, with the path relative to
// the project's DAG directory. It reports errReadmeNotFound when the YAML
// lies outside the DAG directory, is not tracked, has no tracked README in
// its directory, or the README content cannot be served.
func (a *API) trackedReadmeContent(ctx context.Context, dagLocation string) (string, string, error) {
	if a.config == nil || a.config.Paths.DAGsDir == "" || dagLocation == "" {
		return "", "", errReadmeNotFound
	}
	dagsDir, err := filepath.Abs(a.config.Paths.DAGsDir)
	if err != nil {
		return "", "", err
	}
	dagFile, err := filepath.Abs(dagLocation)
	if err != nil {
		return "", "", err
	}
	rel, err := filepath.Rel(dagsDir, dagFile)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", "", errReadmeNotFound
	}
	yamlPath := filepath.ToSlash(rel)
	readmePath := path.Join(path.Dir(yamlPath), readmeFileName)

	status, err := a.syncService.GetStatus(ctx)
	if err != nil {
		return "", "", err
	}
	if status == nil {
		return "", "", errReadmeNotFound
	}
	dagTracked, readmeTracked := false, false
	for itemID, state := range status.Items {
		if state == nil || state.Status == gitsync.StatusUntracked {
			continue
		}
		switch state.Kind {
		case gitsync.SyncItemKindDAG:
			dagTracked = dagTracked || syncItemFilePath(itemID, state.Kind, state.FileExtension) == yamlPath
		case gitsync.SyncItemKindFile:
			readmeTracked = readmeTracked || itemID == readmePath
		}
	}
	if !dagTracked || !readmeTracked {
		return "", "", errReadmeNotFound
	}

	diff, err := a.syncService.GetSyncItemDiff(ctx, readmePath)
	if err != nil {
		if gitsync.IsDAGNotFound(err) {
			return "", "", errReadmeNotFound
		}
		return "", "", err
	}
	if diff == nil || diff.Binary || diff.Status == gitsync.StatusMissing {
		return "", "", errReadmeNotFound
	}
	size := int64(len(diff.LocalContent))
	if diff.LocalSize != nil {
		size = *diff.LocalSize
	}
	if size > maxReadmeBytes {
		return "", "", errReadmeNotFound
	}
	return diff.LocalContent, readmePath, nil
}
