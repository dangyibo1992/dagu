// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api_test

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	authservice "github.com/dagucloud/dagu/v2/internal/service/auth"
	"github.com/dagucloud/dagu/v2/internal/test"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// newProjectUserRequest returns a request for a user whose only roles are
// grants on projects: viewer limited to no workspace, plus the grants.
func newProjectUserRequest(username string, grants ...api.ProjectGrant) api.CreateUserRequest {
	return api.CreateUserRequest{
		Username:        username,
		Password:        "testpass123",
		Role:            api.UserRoleViewer,
		WorkspaceAccess: &api.WorkspaceAccess{All: false, Grants: []api.WorkspaceGrant{}},
		ProjectGrants:   &grants,
	}
}

// seedTestUser models an existing password account for tests unrelated to creation.
func seedTestUser(t *testing.T, server test.Server, request api.CreateUserRequest) string {
	t.Helper()
	user, err := server.AuthService.CreateUser(t.Context(), authservice.CreateUserInput{
		Username: request.Username, Password: request.Password, Role: auth.Role(request.Role),
	})
	require.NoError(t, err)
	return user.ID
}

func createUser(t *testing.T, server test.Server, token string, request api.CreateUserRequest) api.User {
	t.Helper()
	resp := server.Client().Post("/api/v1/users", request).
		WithBearerToken(token).
		ExpectStatus(http.StatusCreated).
		Send(t)
	var result api.UserResponse
	resp.Unmarshal(t, &result)
	return result.User
}

func projectRoles(t *testing.T, server test.Server, token string) map[string]api.UserRole {
	t.Helper()
	resp := server.Client().Get("/api/v1/projects").
		WithBearerToken(token).
		ExpectStatus(http.StatusOK).
		Send(t)
	var result api.ProjectListResponse
	resp.Unmarshal(t, &result)
	roles := make(map[string]api.UserRole, len(result.Projects))
	for _, project := range result.Projects {
		roles[project.Name] = project.Role
	}
	return roles
}

// An admin grants a user roles in single projects; the user then sees only
// those projects, with the granted roles.
func TestUsers_ProjectGrants(t *testing.T) {
	t.Parallel()
	server := setupProjectsAuthServer(t, "payments", "infra")
	adminToken := getAdminToken(t, server)

	created := createUser(t, server, adminToken, newProjectUserRequest("alice",
		api.ProjectGrant{Project: "Payments", Role: api.UserRoleDeveloper}))
	require.NotNil(t, created.ProjectGrants)
	assert.Equal(t, api.ProjectGrants{{Project: "payments", Role: api.UserRoleDeveloper}}, *created.ProjectGrants)

	userToken := loginAndGetToken(t, server, "alice", "testpass123")
	assert.Equal(t, map[string]api.UserRole{"payments": api.UserRoleDeveloper}, projectRoles(t, server, userToken))

	grants := api.ProjectGrants{{Project: "infra", Role: api.UserRoleOperator}}
	resp := server.Client().Patch("/api/v1/users/"+created.Id, api.UpdateUserRequest{ProjectGrants: &grants}).
		WithBearerToken(adminToken).
		ExpectStatus(http.StatusOK).
		Send(t)
	var updated api.UserResponse
	resp.Unmarshal(t, &updated)
	require.NotNil(t, updated.User.ProjectGrants)
	assert.Equal(t, grants, *updated.User.ProjectGrants)

	resp = server.Client().Get("/api/v1/users/" + created.Id).
		WithBearerToken(adminToken).
		ExpectStatus(http.StatusOK).
		Send(t)
	var read api.UserResponse
	resp.Unmarshal(t, &read)
	require.NotNil(t, read.User.ProjectGrants)
	assert.Equal(t, grants, *read.User.ProjectGrants)
	assert.Equal(t, map[string]api.UserRole{"infra": api.UserRoleOperator}, projectRoles(t, server, userToken))

	// A change of role and workspace access that leaves the grants out keeps
	// them, so it may leave the user no server-wide role.
	viewer := api.UserRoleViewer
	server.Client().Patch("/api/v1/users/"+created.Id, api.UpdateUserRequest{
		Role:            &viewer,
		WorkspaceAccess: &api.WorkspaceAccess{All: false, Grants: []api.WorkspaceGrant{}},
	}).WithBearerToken(adminToken).ExpectStatus(http.StatusOK).Send(t)

	refused := []struct {
		name    string
		request api.CreateUserRequest
	}{
		{"MissingProject", newProjectUserRequest("bob", api.ProjectGrant{Project: "missing", Role: api.UserRoleViewer})},
		{"AdminGrant", newProjectUserRequest("carol", api.ProjectGrant{Project: "payments", Role: api.UserRoleAdmin})},
	}
	for _, tc := range refused {
		t.Run(tc.name, func(t *testing.T) {
			server.Client().Patch("/api/v1/users/"+created.Id, api.UpdateUserRequest{ProjectGrants: tc.request.ProjectGrants}).
				WithBearerToken(adminToken).
				ExpectStatus(http.StatusBadRequest).
				Send(t)
		})
	}
}

// Creation must not silently widen project grants while projects are off.
func TestUsers_ProjectGrantsWhileOff(t *testing.T) {
	t.Parallel()
	server := setupBuiltinAuthServer(t)
	adminToken := getAdminToken(t, server)

	grants := api.ProjectGrants{{Project: "payments", Role: api.UserRoleDeveloper}}
	request := api.CreateUserRequest{Username: "dave", Password: "testpass123", Role: api.UserRoleDeveloper, ProjectGrants: &grants}
	server.Client().Post("/api/v1/users", request).WithBearerToken(adminToken).ExpectStatus(http.StatusBadRequest).Send(t)
	request.ProjectGrants = nil
	created := createUser(t, server, adminToken, request)
	assert.Nil(t, created.ProjectGrants)
	assert.Equal(t, api.UserRoleDeveloper, created.Role)

	server.Client().Patch("/api/v1/users/"+created.Id, api.UpdateUserRequest{ProjectGrants: &grants}).
		WithBearerToken(adminToken).ExpectStatus(http.StatusBadRequest).Send(t)

	resp := server.Client().Get("/api/v1/users").
		WithBearerToken(adminToken).
		ExpectStatus(http.StatusOK).
		Send(t)
	var list api.UsersListResponse
	resp.Unmarshal(t, &list)
	for _, user := range list.Users {
		assert.Nil(t, user.ProjectGrants, user.Username)
	}
}

func TestLocalUserCreation(t *testing.T) {
	server := setupAuditTestServer(t)
	admin := getAdminToken(t, server)
	req := api.CreateUserRequest{Username: "test-local", Password: "password123", Role: api.UserRoleViewer}
	createUser(t, server, admin, req)
	viewer := loginAndGetToken(t, server, req.Username, req.Password)
	server.Client().Post("/api/v1/users", req).WithBearerToken(viewer).ExpectStatus(403).Send(t)
	server.Client().Post("/api/v1/users", req).WithBearerToken(admin).ExpectStatus(409).Send(t)
	req.Username = "second-user"
	for _, password := range []string{"weak", strings.Repeat("x", 73)} {
		req.Password = password
		server.Client().Post("/api/v1/users", req).WithBearerToken(admin).ExpectStatus(400).Send(t)
	}
	var logs api.AuditLogsResponse
	server.Client().Get("/api/v1/audit?action=user_create").WithBearerToken(admin).ExpectStatus(200).Send(t).Unmarshal(t, &logs)
	require.Len(t, logs.Entries, 4)
	for _, entry := range logs.Entries {
		require.Equal(t, "admin", entry.Username)
	}
	raw, err := json.Marshal(logs.Entries)
	require.NoError(t, err)
	require.Contains(t, string(raw), "test-local")
	require.Contains(t, string(raw), "failed")
	require.NotContains(t, string(raw), "password123")
	require.NotContains(t, string(raw), "weak")
}

func TestLocalUserCustomRole(t *testing.T) {
	dir := t.TempDir()
	key := filepath.Join(dir, "key")
	require.NoError(t, os.WriteFile(key, []byte("12345678901234567890123456789012"), 0600))
	t.Setenv("DAGU_OPS_DIR", dir)
	t.Setenv("DAGU_OPS_KEY_FILE", key)
	item := opssettings.Item{Kind: "roles", Enabled: true, Fields: map[string]string{"definitions": `[{"id":"custom-run","name":"Runner","permissions":["view","execute"]}]`}}
	state, err := opssettings.Commit(0, "admin", "save", item)
	require.NoError(t, err)
	server := setupAuditTestServer(t, "infra", "payments")
	admin := getAdminToken(t, server)
	req := newProjectUserRequest("runner", api.ProjectGrant{Project: "infra", Role: api.UserRoleOperator})
	req.CustomRoleId = new("custom-unknown")
	server.Client().Post("/api/v1/users", req).WithBearerToken(admin).ExpectStatus(400).Send(t)
	req.CustomRoleId = new("custom-run")
	badBase := api.CreateUserRequest{Username: "unsafe", Password: req.Password, Role: api.UserRoleAdmin, CustomRoleId: req.CustomRoleId}
	server.Client().Post("/api/v1/users", badBase).WithBearerToken(admin).ExpectStatus(400).Send(t)
	created := createUser(t, server, admin, req)
	require.Equal(t, req.CustomRoleId, created.CustomRoleId)
	var list api.UsersListResponse
	server.Client().Get("/api/v1/users").WithBearerToken(admin).ExpectStatus(200).Send(t).Unmarshal(t, &list)
	require.NotNil(t, list.CustomRoles)
	require.Len(t, *list.CustomRoles, 1)
	token := loginAndGetToken(t, server, req.Username, req.Password)
	require.Equal(t, map[string]api.UserRole{"infra": api.UserRoleOperator}, projectRoles(t, server, token))
	get := func(path string, status int) {
		server.Client().Get("/api/v1/" + path).WithBearerToken(token).ExpectStatus(status).Send(t)
	}
	get("users", 403)
	get("dags?project=infra", 200)
	var logs api.AuditLogsResponse
	server.Client().Get("/api/v1/audit?action=user_create&globalOnly=true").WithBearerToken(admin).ExpectStatus(200).Send(t).Unmarshal(t, &logs)
	raw, err := json.Marshal(logs.Entries)
	require.NoError(t, err)
	require.Contains(t, string(raw), "custom-run")
	require.Contains(t, string(raw), "infra")
	require.NotContains(t, string(raw), req.Password)
	item.Fields["definitions"] = `[{"id":"custom-run","name":"Runner","permissions":["execute"]}]`
	_, err = opssettings.Commit(state.Revision, "admin", "save", item)
	require.NoError(t, err)
	get("dags?project=infra", 401)
	token = loginAndGetToken(t, server, req.Username, req.Password)
	get("dags?project=infra", 403)
	server.Client().Patch("/api/v1/users/"+created.Id, api.UpdateUserRequest{CustomRoleId: new("")}).WithBearerToken(admin).ExpectStatus(200).Send(t)
	get("dags?project=infra", 401)
	token = loginAndGetToken(t, server, req.Username, req.Password)
	get("dags?project=infra", 200)
}
