// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	apigen "github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/connection"
	"github.com/dagucloud/dagu/v2/internal/connection/connect"
	"github.com/dagucloud/dagu/v2/internal/gitsync"
	persisfile "github.com/dagucloud/dagu/v2/internal/persis/file"
	"github.com/dagucloud/dagu/v2/internal/project"
	"github.com/dagucloud/dagu/v2/internal/runtime"
	"github.com/dagucloud/dagu/v2/internal/secret"
)

func TestSavedGitHubScopes(t *testing.T) {
	t.Parallel()
	_, store := newGitHubSyncAPI(t, false)
	ctx := asSyncUser(auth.RoleAdmin)
	conn, err := store.Create(ctx, &connection.Connection{
		Workspace: secret.GlobalWorkspace, Name: "github-acme", Provider: connection.ProviderGitHub,
		Holder: connection.HolderCloud, CloudAccount: "42",
		Services: []connection.Service{{Name: githubReposService, Access: connection.AccessWrite}},
	})
	require.NoError(t, err)
	// GitHub grants write without read, which the connection does not
	// show as a missing scope, and the connection has no grant of its own.
	_, err = store.UpdateTokenState(ctx, conn, func(st *connection.TokenState) error {
		st.Status, st.GrantedScopes = connection.TokenStatusConnected, []string{"contents:write", "metadata:read"}
		return nil
	})
	require.NoError(t, err)
	tokens, err := store.TokenState(ctx, conn)
	require.NoError(t, err)
	shown, err := json.Marshal(toConnectionResponse(conn, tokens))
	require.NoError(t, err)
	assert.Contains(t, string(shown), `"missingScopes":[]`)
	assert.NotContains(t, string(shown), `"grant"`)

}

// A git sync that authenticates with a connection names a GitHub
// connection of its owner, syncs a GitHub repository, and pushes only with
// a connection that writes.
func TestSyncConfigConnection(t *testing.T) {
	t.Parallel()
	forEachSyncOwner(t, checkSyncConfigConnection)
}

func checkSyncConfigConnection(t *testing.T, projects bool, owner string) {
	a, store := newGitHubSyncAPI(t, projects)
	ctx := asSyncUser(auth.RoleAdmin)
	_, err := store.Create(ctx, &connection.Connection{
		Workspace: owner, Name: "github-acme", Provider: connection.ProviderGitHub,
		Holder: connection.HolderCloud, CloudAccount: "42",
		Services: []connection.Service{{Name: githubReposService, Access: connection.AccessRead}},
	})
	require.NoError(t, err)

	update := func(repository, name string, push bool) error {
		_, err := a.UpdateSyncConfig(ctx, apigen.UpdateSyncConfigRequestObject{Body: &apigen.UpdateSyncConfigJSONRequestBody{
			Enabled: new(true), Repository: &repository, Branch: new("main"), PushEnabled: &push,
			Auth: &apigen.SyncAuthConfig{Type: apigen.SyncAuthConfigTypeConnection, Connection: &name},
		}})
		return err
	}
	const repo = "https://github.com/acme/dags.git"
	// Even a known account cannot be used to set up another repository.
	require.ErrorContains(t, update(repo, "github-acme", false), "HTTPS token")
	svc := &configSyncService{cfg: gitsync.Config{
		Enabled: true, Repository: repo, Branch: "main",
		Auth: gitsync.AuthConfig{Type: gitsync.AuthTypeConnection, Connection: "github-acme"},
	}}
	a.syncService = svc
	require.NoError(t, update(repo, "github-acme", false))
	for _, tt := range []struct {
		repository, connection string
		push                   bool
		want                   string
	}{
		{repo, "", false, "HTTPS token"},
		{"https://gitlab.com/acme/dags.git", "github-acme", false, "HTTPS token"},
		{"https://github.com/acme/other.git", "github-acme", false, "HTTPS token"},
		{"https://github.com/acme/dags.git", "github-other", false, "HTTPS token"},
		{"https://github.com/acme/dags.git", "github-acme", true, "pushing needs write access"},
	} {
		err := update(tt.repository, tt.connection, tt.push)
		require.Error(t, err)
		assert.Contains(t, err.Error(), tt.want)
		var apiErr *Error
		require.ErrorAs(t, err, &apiErr)
		assert.Equal(t, http.StatusBadRequest, apiErr.HTTPStatus)
	}

	svc.cfg.Auth.Connection = "github-gone"
	require.ErrorContains(t, update(repo, "github-gone", false), "no connection")
	// A sync that is off uses no connection, so one whose connection is
	// gone can still be turned off.
	_, err = a.UpdateSyncConfig(ctx, apigen.UpdateSyncConfigRequestObject{Body: &apigen.UpdateSyncConfigJSONRequestBody{
		Enabled: new(false), Repository: new("https://github.com/acme/dags.git"), Branch: new("main"),
		Auth: &apigen.SyncAuthConfig{Type: apigen.SyncAuthConfigTypeConnection, Connection: new("github-gone")},
	}})
	require.NoError(t, err)
}

func TestMigrateSyncConnection(t *testing.T) {
	t.Parallel()
	const repo = "https://github.com/acme/dags.git"
	legacy := gitsync.Config{Repository: repo, Branch: "main",
		Auth: gitsync.AuthConfig{Type: gitsync.AuthTypeConnection, Connection: "github-acme"}}
	a := &API{}
	for _, tt := range []struct {
		name   string
		auth   apigen.SyncAuthConfig
		reject bool
	}{
		{"swap while disabled", apigen.SyncAuthConfig{Type: apigen.SyncAuthConfigTypeConnection, Connection: new("github-other")}, true},
		{"stale request", apigen.SyncAuthConfig{Type: apigen.SyncAuthConfigTypeToken, Token: new("new")}, true},
		{"empty replacement", apigen.SyncAuthConfig{Type: apigen.SyncAuthConfigTypeSsh, Connection: new(""), SshKey: new("")}, true},
		{"token", apigen.SyncAuthConfig{Type: apigen.SyncAuthConfigTypeToken, Connection: new(""), Token: new("new")}, false},
		{"ssh", apigen.SyncAuthConfig{Type: apigen.SyncAuthConfigTypeSsh, Connection: new(""), SshKey: new("new")}, false},
	} {
		t.Run(tt.name, func(t *testing.T) {
			svc := &configSyncService{cfg: legacy}
			_, _, err := svc.UpdateConfig(t.Context(), a.syncSettingsUpdate(t.Context(), &apigen.SyncConfigUpdateRequest{Auth: &tt.auth}))
			if tt.reject {
				require.Error(t, err)
				assert.Equal(t, legacy, svc.cfg)
				return
			}
			require.NoError(t, err)
			assert.Empty(t, svc.cfg.Auth.Connection)
			assert.Equal(t, string(tt.auth.Type), svc.cfg.Auth.Type)
		})
	}
}

// Only an admin changes a GitHub connection's access in its own settings,
// as Dagu Cloud grants it on the server's license.
func TestUpdateGitHubConnectionAccess(t *testing.T) {
	t.Parallel()
	a, store := newGitHubSyncAPI(t, false)
	ctx := asSyncUser(auth.RoleAdmin)
	conn, err := store.Create(ctx, &connection.Connection{
		Workspace: secret.GlobalWorkspace, Name: "github-acme", Provider: connection.ProviderGitHub,
		Holder: connection.HolderCloud, CloudAccount: "42",
		Services: []connection.Service{{Name: githubReposService, Access: connection.AccessRead}},
	})
	require.NoError(t, err)
	write := func(ctx context.Context) error {
		_, err := a.UpdateConnection(ctx, apigen.UpdateConnectionRequestObject{Name: "github-acme", Body: &apigen.UpdateConnectionJSONRequestBody{
			Services: &[]apigen.ConnectionServiceRequest{{Name: githubReposService, Access: apigen.ConnectionAccessWrite}},
		}})
		return err
	}

	require.Error(t, write(asSyncUser(auth.RoleManager)))
	conn, err = store.Get(ctx, conn.Key())
	require.NoError(t, err)
	assert.Equal(t, connection.AccessRead, reposAccess(conn))

	require.NoError(t, write(ctx))
	conn, err = store.Get(ctx, conn.Key())
	require.NoError(t, err)
	assert.Equal(t, connection.AccessWrite, reposAccess(conn))
}

// forEachSyncOwner runs check with projects on and off, and the owner of
// the connections of the default project's git sync.
func forEachSyncOwner(t *testing.T, check func(t *testing.T, projects bool, owner string)) {
	for _, projects := range []bool{true, false} {
		owner := secret.GlobalWorkspace
		if projects {
			owner = project.DefaultName
		}
		t.Run(fmt.Sprintf("projects=%t", projects), func(t *testing.T) {
			t.Parallel()
			check(t, projects, owner)
		})
	}
}

// newGitHubSyncAPI returns an API that serves the default project, bound to
// it while projects are on, with a connection store.
func newGitHubSyncAPI(t *testing.T, projects bool) (*API, connection.Store) {
	t.Helper()
	cfg := &config.Config{
		Paths:              config.PathsConfig{DataDir: t.TempDir()},
		ProjectsEnabled:    projects,
		ConnectionsEnabled: true,
	}
	server := persisfile.NewServerStores(cfg)
	store, err := server.ConnectionStore()
	require.NoError(t, err)
	enc, err := server.Encryptor()
	require.NoError(t, err)
	engine, err := connect.New(connect.Config{Store: store, Locks: server.ConnectionLocks(), Encryptor: enc})
	require.NoError(t, err)
	a := newSyncAPIForTest(&mockSyncService{})
	a.authService = syncAuthService{}
	a.connectionStore = store
	a.connectEngine = engine
	var opts []runtime.ManagerOption
	if projects {
		opts = append(opts, runtime.WithManagerProject(project.DefaultName))
	}
	a.dagRunMgr = runtime.NewManager(nil, nil, cfg, opts...)
	return a, store
}

func asSyncUser(role auth.Role) context.Context {
	return auth.WithUser(context.Background(), &auth.User{Role: role, WorkspaceAccess: auth.AllWorkspaceAccess()})
}
