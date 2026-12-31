// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/audit"
	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/cmn/masking"
	"github.com/dagucloud/dagu/v2/internal/persis/file"
	"github.com/dagucloud/dagu/v2/internal/persis/file/projectregistry"
	"github.com/dagucloud/dagu/v2/internal/test"
	"github.com/stretchr/testify/require"
)

func setupAuditTestServer(t *testing.T, projects ...string) test.Server {
	t.Helper()
	opts := []test.HelperOption{test.WithConfigMutator(func(cfg *config.Config) {
		cfg.Server.Auth.Mode = config.AuthModeBuiltin
		cfg.Server.Auth.Builtin.Token.Secret = "jwt-secret-key"
		cfg.Server.Auth.Builtin.Token.TTL = 24 * time.Hour
		cfg.Server.Audit.Enabled = true
	})}
	if len(projects) > 0 {
		opts = append(opts, projectsOn(t, func(*config.Config) {}, projects...)...)
	}
	server := test.SetupServer(t, opts...)
	server.Client().Post("/api/v1/auth/setup", api.SetupRequest{
		Username: "admin",
		Password: "adminpass",
	}).ExpectStatus(http.StatusOK).Send(t)
	return server
}

func TestAudit_WithoutProjects(t *testing.T) {
	t.Parallel()
	server := setupAuditTestServer(t)
	server.Client().Get("/api/v1/audit").WithBearerToken(getAdminToken(t, server)).
		ExpectStatus(http.StatusOK).Send(t)

	for _, role := range []api.UserRole{api.UserRoleManager, api.UserRoleDeveloper, api.UserRoleOperator, api.UserRoleViewer} {
		user := api.CreateUserRequest{Username: string(role) + "-user", Password: "password123", Role: role}
		seedTestUser(t, server, user)
		token := loginAndGetToken(t, server, user.Username, user.Password)
		server.Client().Get("/api/v1/audit").WithBearerToken(token).
			ExpectStatus(http.StatusForbidden).Send(t)
	}
}

func TestAudit_ProjectScope(t *testing.T) {
	t.Parallel()
	server := setupAuditTestServer(t, "payments", "infra", "hidden")
	admin := getAdminToken(t, server)
	user := newProjectUserRequest("alice",
		api.ProjectGrant{Project: "payments", Role: api.UserRoleManager},
		api.ProjectGrant{Project: "infra", Role: api.UserRoleDeveloper})
	createUser(t, server, admin, user)
	manager := loginAndGetToken(t, server, user.Username, user.Password)

	registry := projectregistry.New(server.Config.Paths.DataDir)
	payments, err := registry.Get(t.Context(), "payments")
	require.NoError(t, err)
	def, err := registry.Get(t.Context(), "default")
	require.NoError(t, err)
	store, err := file.NewServerStores(server.Config).AuditStore(0)
	require.NoError(t, err)
	defer func() { require.NoError(t, store.Close()) }()

	// The previous project with the same name, default project and global
	// records must not affect either page boundaries or totals.
	when := time.Now().UTC().Add(-time.Hour)
	appendRecord := func(id, name, resource string) {
		t.Helper()
		entry := audit.NewEntry(audit.CategoryDAG, "dag_update", "user-1", "Alice")
		entry.Timestamp = when
		when = when.Add(time.Second)
		entry.ProjectID, entry.Project, entry.ResourceID = id, name, resource
		require.NoError(t, store.Append(t.Context(), entry))
	}
	appendRecord(payments.ID, "old-name", "invoice-a")
	appendRecord(def.ID, def.Name, "invoice-default")
	appendRecord(payments.ID, payments.Name, "invoice-b")
	appendRecord("retired", payments.Name, "invoice-retired")
	appendRecord("", "", "invoice-global")
	appendRecord(payments.ID, payments.Name, "other")

	list := func(token, query string, total int, resource string) {
		t.Helper()
		var logs api.AuditLogsResponse
		server.Client().Get("/api/v1/audit?action=dag_update&search=Invoice"+query).
			WithBearerToken(token).ExpectStatus(http.StatusOK).Send(t).Unmarshal(t, &logs)
		require.Equal(t, total, logs.Total)
		require.Len(t, logs.Entries, 1)
		require.Equal(t, &resource, logs.Entries[0].ResourceId)
	}
	list(manager, "&project=Payments&limit=1", 2, "invoice-b")
	list(manager, "&project=payments&limit=1&offset=1", 2, "invoice-a")
	list(admin, "", 1, "invoice-default")
	list(admin, "&globalOnly=true", 1, "invoice-global")
	for _, tc := range []struct {
		query  string
		status int
	}{
		{"", http.StatusNotFound},
		{"?project=hidden", http.StatusNotFound},
		{"?project=infra", http.StatusForbidden},
		{"?project=payments&globalOnly=true", http.StatusForbidden},
	} {
		server.Client().Get("/api/v1/audit" + tc.query).WithBearerToken(manager).
			ExpectStatus(tc.status).Send(t)
	}
}

func TestAudit_RequiresSignIn(t *testing.T) {
	t.Parallel()
	server := test.SetupServer(t, test.WithConfigMutator(func(cfg *config.Config) {
		cfg.Server.Auth.Mode = config.AuthModeNone
		cfg.Server.Audit.Enabled = true
	}))
	server.Client().Get("/api/v1/audit").ExpectStatus(http.StatusUnauthorized).Send(t)
}

func TestAudit_Disabled(t *testing.T) {
	t.Parallel()
	server := test.SetupServer(t, test.WithConfigMutator(func(cfg *config.Config) {
		cfg.Server.Auth.Mode = config.AuthModeBasic
		cfg.Server.Auth.Basic = config.AuthBasic{Username: "admin", Password: "secret"}
		cfg.Server.Audit.Enabled = false
	}))
	server.Client().Get("/api/v1/audit").WithBasicAuth("admin", "secret").
		ExpectStatus(http.StatusServiceUnavailable).Send(t)
}

func TestAudit_BasicAdmin(t *testing.T) {
	t.Parallel()
	server := test.SetupServer(t, test.WithConfigMutator(func(cfg *config.Config) {
		cfg.Server.Auth.Mode = config.AuthModeBasic
		cfg.Server.Auth.Basic = config.AuthBasic{Username: "admin", Password: "secret"}
		cfg.Server.Audit.Enabled = true
	}))
	server.Client().Get("/api/v1/audit").WithBasicAuth("admin", "secret").
		ExpectStatus(http.StatusOK).Send(t)
}

func TestListUsersAndResetPassword(t *testing.T) {
	t.Parallel()
	server := setupAuditTestServer(t)
	adminToken := getAdminToken(t, server)
	resp := server.Client().Get("/api/v1/users").
		WithBearerToken(adminToken).
		ExpectStatus(http.StatusOK).Send(t)

	var listResult api.UsersListResponse
	resp.Unmarshal(t, &listResult)
	require.NotEmpty(t, listResult.Users, "should have at least the admin user")

	adminUserID := listResult.Users[0].Id
	const newAdminPass = "newadminpass1"
	server.Client().Post("/api/v1/users/"+adminUserID+"/reset-password", api.ResetPasswordRequest{
		NewPassword: newAdminPass,
	}).WithBearerToken(adminToken).ExpectStatus(http.StatusOK).Send(t)

	// Re-authenticate with the new password — the old token is invalidated.
	resp = server.Client().Post("/api/v1/auth/login", api.LoginRequest{
		Username: "admin",
		Password: newAdminPass,
	}).ExpectStatus(http.StatusOK).Send(t)
	var newLoginResult api.LoginResponse
	resp.Unmarshal(t, &newLoginResult)
	require.NotEmpty(t, newLoginResult.Token)
}

func TestExistingAdminUsers(t *testing.T) {
	t.Parallel()
	server := setupAuditTestServer(t)
	adminToken := getAdminToken(t, server)
	id := seedTestUser(t, server, api.CreateUserRequest{
		Username: "alice",
		Password: "password123",
		Role:     api.UserRoleAdmin,
	})
	userPath := "/api/v1/users/" + id

	operator := api.UserRoleOperator
	server.Client().Patch(userPath, api.UpdateUserRequest{
		Role: &operator, WorkspaceAccess: &api.WorkspaceAccess{All: true},
	}).WithBearerToken(adminToken).ExpectStatus(http.StatusOK).Send(t)
	username, disabled := "alice-renamed", true
	server.Client().Patch(userPath, api.UpdateUserRequest{Username: &username, IsDisabled: &disabled}).
		WithBearerToken(adminToken).ExpectStatus(http.StatusOK).Send(t)
	server.Client().Delete(userPath).
		WithBearerToken(adminToken).ExpectStatus(http.StatusNoContent).Send(t)
}

// An admin API key cannot delete the only admin user, which would leave the
// server with no user and reopen first-run setup.
func TestDeleteLastAdmin(t *testing.T) {
	t.Parallel()
	server := setupAuditTestServer(t)
	adminToken := getAdminToken(t, server)
	key := createAPIKeyForRole(t, server, adminToken, "automation", api.UserRoleAdmin)

	var list api.UsersListResponse
	server.Client().Get("/api/v1/users").
		WithBearerToken(adminToken).ExpectStatus(http.StatusOK).Send(t).Unmarshal(t, &list)
	require.Len(t, list.Users, 1)

	var refused api.Error
	server.Client().Delete("/api/v1/users/"+list.Users[0].Id).
		WithBearerToken(key).ExpectStatus(http.StatusForbidden).Send(t).Unmarshal(t, &refused)
	require.Equal(t, "At least one enabled admin must remain", refused.Message)
}

// A failed sign-in is recorded as failed, and the server masks the values
// of the secrets it stores, one created after it started included.
func TestFailedSignInIsMaskedAndFailed(t *testing.T) {
	t.Parallel()
	server := setupAuditTestServer(t)
	adminToken := getAdminToken(t, server)
	value := "typed-into-the-username-box"
	server.Client().Post("/api/v1/secrets", api.CreateSecretRequest{
		Ref:          "prod/db-password",
		ProviderType: api.CreateSecretRequestProviderTypeDaguManaged,
		Value:        &value,
	}).WithBearerToken(adminToken).ExpectStatus(http.StatusCreated).Send(t)

	server.Client().Post("/api/v1/auth/login", api.LoginRequest{Username: value, Password: "wrong"}).
		ExpectStatus(http.StatusUnauthorized).Send(t)

	var logs api.AuditLogsResponse
	server.Client().Get("/api/v1/audit?category=user&action=login_failed").
		WithBearerToken(adminToken).ExpectStatus(http.StatusOK).Send(t).Unmarshal(t, &logs)
	require.Len(t, logs.Entries, 1)
	require.Equal(t, masking.DefaultMaskString, logs.Entries[0].Username)
	require.NotNil(t, logs.Entries[0].Result)
	require.Equal(t, "failed", *logs.Entries[0].Result)
}
