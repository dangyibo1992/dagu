// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"context"
	"errors"
	"fmt"

	"github.com/dagucloud/dagu/v2/internal/connection"
	"github.com/dagucloud/dagu/v2/internal/gitsync"
	secretpkg "github.com/dagucloud/dagu/v2/internal/secret"
)

// githubReposService is the GitHub preset that git sync's connections use.
const githubReposService = "repos"

// checkGitSyncConnection refuses connection authentication of cfg unless
// it names a GitHub connection of the project, the repository is on
// GitHub, and the connection can push when the sync does.
func (a *API) checkGitSyncConnection(ctx context.Context, cfg *gitsync.Config) error {
	// Settings that are off use no connection, so an admin can turn off a
	// sync whose connection is gone.
	if !cfg.Enabled || cfg.Auth.Type != gitsync.AuthTypeConnection {
		return nil
	}
	refuse := func(message string) error {
		return &gitsync.ValidationError{Field: "auth.connection", Message: message}
	}
	if cfg.Auth.Connection == "" {
		return refuse("connection authentication needs a connection: give auth.connection")
	}
	if _, err := connection.GitHubRepositoryOfURL(cfg.Repository); err != nil {
		return &gitsync.ValidationError{Field: "repository", Message: "a GitHub connection syncs a repository at https://github.com/owner/name"}
	}
	if a.connectionStore == nil {
		return refuse("connections are off on this server")
	}
	conn, err := a.connectionStore.Get(ctx, connection.Key{Workspace: a.gitSyncConnectionOwner(), Name: cfg.Auth.Connection})
	if errors.Is(err, connection.ErrNotFound) {
		return refuse(fmt.Sprintf("there is no connection %q", cfg.Auth.Connection))
	}
	if err != nil {
		return err
	}
	if conn.Provider != connection.ProviderGitHub {
		return refuse(fmt.Sprintf("connection %q is not a GitHub connection", conn.Name))
	}
	if cfg.PushEnabled && reposAccess(conn) != connection.AccessWrite {
		return refuse(fmt.Sprintf("connection %q only reads repositories, and pushing needs write access", conn.Name))
	}
	return nil
}

// gitSyncConnectionOwner returns the owner of the connections that the git
// sync the API serves authenticates with: the project the API serves, or,
// while projects are off, the global workspace, as for DAGs without a
// workspace label.
func (a *API) gitSyncConnectionOwner() string {
	if project := a.connectionProject(); project != "" {
		return project
	}
	return secretpkg.GlobalWorkspace
}

// reposAccess returns the access of conn's repos service.
func reposAccess(conn *connection.Connection) connection.Access {
	for _, svc := range conn.Services {
		if svc.Name == githubReposService {
			return svc.Access
		}
	}
	return ""
}
