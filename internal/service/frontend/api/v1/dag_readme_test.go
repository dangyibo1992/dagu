// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	apigen "github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/gitsync"
	filedag "github.com/dagucloud/dagu/v2/internal/persis/file/dag"
	"github.com/dagucloud/dagu/v2/internal/project"
	"github.com/dagucloud/dagu/v2/internal/runtime"
	"github.com/dagucloud/dagu/v2/internal/service/projectaccess"
	"github.com/dagucloud/dagu/v2/internal/testutil"
	"github.com/stretchr/testify/require"
)

const readmeDAGSpec = "name: readme-dag\nsteps:\n  - name: main\n    command: echo hi\n"

// readmeSyncStatus returns an overall status marking every given item as
// tracked.
func readmeSyncStatus(items map[string]*gitsync.SyncItemState) *gitsync.OverallStatus {
	return &gitsync.OverallStatus{Enabled: true, Items: items}
}

// readmeTestAPI builds an API over a fresh DAG directory holding a DAG named
// readme-dag, with the directory returned. bindProject gives it the project
// binding the server gives the API of a project other than the default one.
func readmeTestAPI(t *testing.T) (*API, string) {
	t.Helper()
	dagsDir := t.TempDir()
	require.NoError(t, os.WriteFile(
		filepath.Join(dagsDir, "readme-dag.yaml"), []byte(readmeDAGSpec), 0600))
	a := &API{config: &config.Config{}}
	a.config.Paths.DAGsDir = dagsDir
	a.dagRepository = testutil.NewFileDAGRepository(dagsDir, filedag.WithSkipExamples(true))
	return a, dagsDir
}

// bindProject binds a to the runs of the named project, as the server binds
// the API of a project other than the default one.
func bindProject(a *API, name string) {
	a.dagRunMgr = runtime.NewManager(nil, nil, &config.Config{}, runtime.WithManagerProject(name))
}

// readmeRequest builds a request for the readme-dag DAG.
func readmeRequest() apigen.GetDAGReadmeRequestObject {
	return apigen.GetDAGReadmeRequestObject{FileName: "readme-dag"}
}

func TestGetDAGReadmeServesTrackedReadme(t *testing.T) {
	t.Parallel()
	a, dagsDir := readmeTestAPI(t)
	a.syncService = &mockSyncService{
		getStatusFn: func(context.Context) (*gitsync.OverallStatus, error) {
			return readmeSyncStatus(map[string]*gitsync.SyncItemState{
				"readme-dag": {Kind: gitsync.SyncItemKindDAG, Status: gitsync.StatusSynced, FileExtension: ".yaml"},
				"README.md":  {Kind: gitsync.SyncItemKindFile, Status: gitsync.StatusSynced, FileExtension: ""},
			}), nil
		},
		getSyncItemDiff: func(_ context.Context, itemID string) (*gitsync.SyncItemDiff, error) {
			return &gitsync.SyncItemDiff{
				ItemID: itemID, Kind: gitsync.SyncItemKindFile, Status: gitsync.StatusSynced,
				LocalContent: "# Readme DAG\n",
			}, nil
		},
	}

	resp, err := a.GetDAGReadme(context.Background(), readmeRequest())
	require.NoError(t, err)
	out, ok := resp.(apigen.GetDAGReadme200JSONResponse)
	require.True(t, ok)
	require.Equal(t, "README.md", out.Path)
	require.Equal(t, "# Readme DAG\n", out.Content)
	// The path never names a machine path.
	require.NotContains(t, out.Path, dagsDir)
	require.False(t, strings.HasPrefix(out.Path, ".."), "path must stay inside the DAG directory")
}

func TestGetDAGReadmeNestedDirectory(t *testing.T) {
	t.Parallel()
	dagsDir := t.TempDir()
	nestedDir := filepath.Join(dagsDir, "transforms")
	require.NoError(t, os.MkdirAll(nestedDir, 0755))
	require.NoError(t, os.WriteFile(
		filepath.Join(nestedDir, "nested-dag.yaml"), []byte(readmeDAGSpec), 0600))
	require.NoError(t, os.WriteFile(
		filepath.Join(nestedDir, "README.md"), []byte("# Transforms\n"), 0600))
	a := &API{config: &config.Config{}}
	a.config.Paths.DAGsDir = dagsDir
	a.dagRepository = testutil.NewFileDAGRepository(dagsDir, filedag.WithSkipExamples(true))
	a.syncService = &mockSyncService{
		getStatusFn: func(context.Context) (*gitsync.OverallStatus, error) {
			return readmeSyncStatus(map[string]*gitsync.SyncItemState{
				"transforms/nested-dag": {Kind: gitsync.SyncItemKindDAG, Status: gitsync.StatusSynced, FileExtension: ".yaml"},
				"transforms/README.md":  {Kind: gitsync.SyncItemKindFile, Status: gitsync.StatusSynced, FileExtension: ""},
			}), nil
		},
		getSyncItemDiff: func(_ context.Context, itemID string) (*gitsync.SyncItemDiff, error) {
			return &gitsync.SyncItemDiff{
				ItemID: itemID, Kind: gitsync.SyncItemKindFile, Status: gitsync.StatusSynced,
				LocalContent: "# Transforms\n",
			}, nil
		},
	}

	resp, err := a.GetDAGReadme(context.Background(),
		apigen.GetDAGReadmeRequestObject{FileName: "transforms/nested-dag"})
	require.NoError(t, err)
	out, ok := resp.(apigen.GetDAGReadme200JSONResponse)
	require.True(t, ok)
	require.Equal(t, "transforms/README.md", out.Path)
	require.Equal(t, "# Transforms\n", out.Content)
}

// TestGetDAGReadmeNotFound covers every case that must answer 404 instead of
// serving a README: untracked YAML, untracked or misplaced README, unreadable
// content, and a DAG that lives outside the configured DAG directory.
func TestGetDAGReadmeNotFound(t *testing.T) {
	t.Parallel()
	dagItem := func() map[string]*gitsync.SyncItemState {
		return map[string]*gitsync.SyncItemState{
			"readme-dag": {Kind: gitsync.SyncItemKindDAG, Status: gitsync.StatusSynced, FileExtension: ".yaml"},
		}
	}
	readmeItem := func() *gitsync.SyncItemState {
		return &gitsync.SyncItemState{Kind: gitsync.SyncItemKindFile, Status: gitsync.StatusSynced}
	}
	readmeDiff := func(status gitsync.SyncStatus) *gitsync.SyncItemDiff {
		return &gitsync.SyncItemDiff{
			ItemID: "README.md", Kind: gitsync.SyncItemKindFile, Status: status,
			LocalContent: "# Readme DAG\n",
		}
	}
	// dagWithReadme tracks README.md beside the YAML, so the cases using
	// it pass the tracking check and reach the diff lookup; their 404
	// comes from the diff content itself, not from tracking.
	dagWithReadme := func() map[string]*gitsync.SyncItemState {
		items := dagItem()
		items["README.md"] = readmeItem()
		return items
	}

	tests := []struct {
		name   string
		items  map[string]*gitsync.SyncItemState
		diffFn func(ctx context.Context, itemID string) (*gitsync.SyncItemDiff, error)
	}{
		{
			name:  "YAML not tracked",
			items: map[string]*gitsync.SyncItemState{},
		},
		{
			name:  "README not tracked",
			items: dagItem(),
		},
		{
			name: "README tracked in another directory",
			items: func() map[string]*gitsync.SyncItemState {
				items := dagItem()
				items["other/README.md"] = readmeItem()
				return items
			}(),
		},
		{
			name:  "diff not found",
			items: dagWithReadme(),
			diffFn: func(context.Context, string) (*gitsync.SyncItemDiff, error) {
				return nil, &gitsync.DAGNotFoundError{DAGID: "README.md"}
			},
		},
		{
			name:  "binary README",
			items: dagWithReadme(),
			diffFn: func(context.Context, string) (*gitsync.SyncItemDiff, error) {
				return &gitsync.SyncItemDiff{
					ItemID: "README.md", Kind: gitsync.SyncItemKindFile, Status: gitsync.StatusSynced,
					Binary: true,
				}, nil
			},
		},
		{
			name:  "README missing locally",
			items: dagWithReadme(),
			diffFn: func(context.Context, string) (*gitsync.SyncItemDiff, error) {
				return readmeDiff(gitsync.StatusMissing), nil
			},
		},
		{
			name:  "README too large",
			items: dagWithReadme(),
			diffFn: func(context.Context, string) (*gitsync.SyncItemDiff, error) {
				content := strings.Repeat("x", int(maxReadmeBytes)+1)
				size := int64(len(content))
				return &gitsync.SyncItemDiff{
					ItemID: "README.md", Kind: gitsync.SyncItemKindFile, Status: gitsync.StatusSynced,
					LocalContent: content,
					LocalSize:    &size,
				}, nil
			},
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			a, _ := readmeTestAPI(t)
			var diffCalls []string
			a.syncService = &mockSyncService{
				getStatusFn: func(context.Context) (*gitsync.OverallStatus, error) {
					return readmeSyncStatus(tc.items), nil
				},
				getSyncItemDiff: func(ctx context.Context, itemID string) (*gitsync.SyncItemDiff, error) {
					diffCalls = append(diffCalls, itemID)
					if tc.diffFn != nil {
						return tc.diffFn(ctx, itemID)
					}
					return readmeDiff(gitsync.StatusSynced), nil
				},
			}

			resp, err := a.GetDAGReadme(context.Background(), readmeRequest())
			require.Error(t, err)
			var apiErr *Error
			require.True(t, errors.As(err, &apiErr), "expected an API error, got %v", err)
			require.Equal(t, 404, apiErr.HTTPStatus)
			require.Nil(t, resp)
			if tc.diffFn != nil {
				// The diff lookup ran on the tracked README with the
				// path the handler resolves, so the 404 above came from
				// the diff content checks, not from tracking.
				require.Equal(t, []string{"README.md"}, diffCalls)
			} else {
				require.Empty(t, diffCalls)
			}
		})
	}

	t.Run("DAG outside the configured DAG directory", func(t *testing.T) {
		t.Parallel()
		a, dagsDir := readmeTestAPI(t)
		inner := filepath.Join(dagsDir, "sub")
		require.NoError(t, os.MkdirAll(inner, 0755))
		a.config.Paths.DAGsDir = inner
		a.syncService = &mockSyncService{
			getStatusFn: func(context.Context) (*gitsync.OverallStatus, error) {
				return readmeSyncStatus(dagItem()), nil
			},
			getSyncItemDiff: func(context.Context, string) (*gitsync.SyncItemDiff, error) {
				return readmeDiff(gitsync.StatusSynced), nil
			},
		}

		_, err := a.GetDAGReadme(context.Background(), readmeRequest())
		require.Error(t, err)
		var apiErr *Error
		require.True(t, errors.As(err, &apiErr))
		require.Equal(t, 404, apiErr.HTTPStatus)
	})

	t.Run("no sync service", func(t *testing.T) {
		t.Parallel()
		a, _ := readmeTestAPI(t)

		_, err := a.GetDAGReadme(context.Background(), readmeRequest())
		require.ErrorIs(t, err, errReadmeNotFound)
	})
}

// TestGetDAGReadmeRequiresSyncReadPermission checks that the endpoint refuses
// callers who may not read Git sync status, before any DAG is looked up.
func TestGetDAGReadmeRequiresSyncReadPermission(t *testing.T) {
	t.Parallel()
	a, _ := readmeTestAPI(t)
	a.syncService = &mockSyncService{}
	a.authService = syncAuthService{}

	_, err := a.GetDAGReadme(context.Background(), readmeRequest())
	require.ErrorIs(t, err, errAuthRequired)

	scoped := auth.WithUser(context.Background(), &auth.User{
		Username: "restricted",
		Role:     auth.RoleViewer,
		WorkspaceAccess: &auth.WorkspaceAccess{
			Grants: []auth.WorkspaceGrant{{Workspace: "data", Role: auth.RoleViewer}},
		},
	})
	_, err = a.GetDAGReadme(scoped, readmeRequest())
	require.ErrorIs(t, err, errInsufficientPermissions)
	var apiErr *Error
	require.True(t, errors.As(err, &apiErr))
	require.Equal(t, 403, apiErr.HTTPStatus)
}

// TestGetDAGReadmeProjectIsolation checks that each project's API instance
// serves the README of its own DAG directory only, so a request addressed to
// one project can never read another project's README.
func TestGetDAGReadmeProjectIsolation(t *testing.T) {
	t.Parallel()
	readmeItems := func() map[string]*gitsync.SyncItemState {
		return map[string]*gitsync.SyncItemState{
			"readme-dag": {Kind: gitsync.SyncItemKindDAG, Status: gitsync.StatusSynced, FileExtension: ".yaml"},
			"README.md":  {Kind: gitsync.SyncItemKindFile, Status: gitsync.StatusSynced},
		}
	}
	readmeDiff := func(content string) func(context.Context, string) (*gitsync.SyncItemDiff, error) {
		return func(_ context.Context, itemID string) (*gitsync.SyncItemDiff, error) {
			return &gitsync.SyncItemDiff{
				ItemID: itemID, Kind: gitsync.SyncItemKindFile, Status: gitsync.StatusSynced,
				LocalContent: content,
			}, nil
		}
	}

	aA, dirA := readmeTestAPI(t)
	require.NoError(t, os.WriteFile(filepath.Join(dirA, "README.md"), []byte("# A\n"), 0600))
	aA.syncService = &mockSyncService{
		getStatusFn: func(context.Context) (*gitsync.OverallStatus, error) {
			return readmeSyncStatus(readmeItems()), nil
		},
		getSyncItemDiff: readmeDiff("# A\n"),
	}
	bindProject(aA, "a")

	dirB := t.TempDir()
	require.NoError(t, os.WriteFile(
		filepath.Join(dirB, "readme-dag.yaml"), []byte(readmeDAGSpec), 0600))
	require.NoError(t, os.WriteFile(filepath.Join(dirB, "README.md"), []byte("# B\n"), 0600))
	aB := &API{config: &config.Config{}}
	aB.config.Paths.DAGsDir = dirB
	aB.dagRepository = testutil.NewFileDAGRepository(dirB, filedag.WithSkipExamples(true))
	aB.syncService = &mockSyncService{
		getStatusFn: func(context.Context) (*gitsync.OverallStatus, error) {
			return readmeSyncStatus(readmeItems()), nil
		},
		getSyncItemDiff: readmeDiff("# B\n"),
	}
	bindProject(aB, "b")

	scopeA := withProjectScope(context.Background(), projectaccess.Access{
		Project: project.Project{Name: "a"}, Role: auth.RoleViewer,
	})
	scopeB := withProjectScope(context.Background(), projectaccess.Access{
		Project: project.Project{Name: "b"}, Role: auth.RoleViewer,
	})

	respA, err := aA.GetDAGReadme(scopeA, readmeRequest())
	require.NoError(t, err)
	require.Equal(t, "# A\n", respA.(apigen.GetDAGReadme200JSONResponse).Content)

	respB, err := aB.GetDAGReadme(scopeB, readmeRequest())
	require.NoError(t, err)
	require.Equal(t, "# B\n", respB.(apigen.GetDAGReadme200JSONResponse).Content)

	// The two instances never cross over: an API refuses a scope naming
	// another project, in both directions.
	_, err = aB.GetDAGReadme(scopeA, readmeRequest())
	require.ErrorIs(t, err, errReadmeNotFound)
	_, err = aA.GetDAGReadme(scopeB, readmeRequest())
	require.ErrorIs(t, err, errReadmeNotFound)
}
