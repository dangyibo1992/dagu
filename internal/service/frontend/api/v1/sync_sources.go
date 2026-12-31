// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"context"
	"errors"
	"net/http"

	"github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/audit"
	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/gitsync"
)

// SyncSources manages the additional Git repositories of one project.
type SyncSources interface {
	ListSources(context.Context) ([]gitsync.Source, error)
	OpenSource(context.Context, string) (SyncService, error)
	CreateSource(context.Context, string, func(*gitsync.Config) error) error
	DeleteSource(context.Context, string) error
}

// WithSyncSources binds the project's additional Git repositories.
func WithSyncSources(s SyncSources) APIOption {
	return func(a *API) { a.syncSources = s }
}

func primarySyncSource(id *string) bool {
	return id == nil || *id == "" || *id == "default"
}

// syncFor never falls back to the primary repository for a named source.
func (a *API) syncFor(ctx context.Context, id *string) (SyncService, error) {
	if primarySyncSource(id) {
		if a.syncService == nil {
			return nil, errSyncNotConfigured
		}
		return a.syncService, nil
	}
	if a.syncSources == nil || !config.ValidGitSourceID(*id) {
		return nil, &Error{HTTPStatus: http.StatusNotFound, Code: api.ErrorCodeNotFound, Message: "Git source not found"}
	}
	svc, err := a.syncSources.OpenSource(ctx, *id)
	if err != nil {
		return nil, syncSettingsError(err)
	}
	if svc == nil {
		return nil, errSyncNotConfigured
	}
	return svc, nil
}

// syncForWrite checks project access before looking up a source. The
// primary repository's read-only switch does not govern other mounts.
func (a *API) syncForWrite(ctx context.Context, id *string) (SyncService, error) {
	if primarySyncSource(id) {
		if err := a.requireSyncWrite(ctx); err != nil {
			return nil, err
		}
		return a.syncFor(ctx, id)
	}
	if err := a.requireSyncPull(ctx); err != nil {
		return nil, err
	}
	svc, err := a.syncFor(ctx, id)
	if err != nil {
		return nil, err
	}
	cfg, err := svc.GetConfig(ctx)
	if err != nil {
		return nil, internalError(err)
	}
	if cfg == nil || !cfg.Enabled {
		return nil, errSyncNotConfigured
	}
	if !cfg.PushEnabled {
		return nil, errDAGWritesDisabled
	}
	return svc, nil
}

func (a *API) logSyncAudit(ctx context.Context, id *string, action string, details map[string]any) {
	if !primarySyncSource(id) {
		details["source_id"] = *id
	}
	a.logAudit(ctx, audit.CategoryGitSync, action, details)
}

func syncSettingsError(err error) error {
	if _, ok := errors.AsType[*gitsync.ValidationError](err); ok {
		return &Error{Code: api.ErrorCodeBadRequest, Message: err.Error(), HTTPStatus: http.StatusBadRequest}
	}
	return internalError(err)
}

func (a *API) syncSettingsUpdate(ctx context.Context, body *api.SyncConfigUpdateRequest) func(*gitsync.Config) error {
	return func(cfg *gitsync.Config) error {
		// Existing connections belong to the saved repository. They can be
		// maintained or disabled, but not provisioned or moved to another URL.
		previous := cfg.Auth
		repository := cfg.Repository
		// A partial update normally keeps omitted secrets. Never carry them
		// across Git origins, even when the user first disables the source.
		if next := body.Repository; next != nil && *next != gitsync.DisplayURL(cfg.Repository) && !gitsync.SameCredentialOrigin(cfg.Repository, *next) {
			if hasSyncCredentials(cfg.Auth) && !replacesSyncCredentials(body.Auth) {
				return &Error{Code: api.ErrorCodeBadRequest, HTTPStatus: http.StatusBadRequest, Message: "Re-enter the token or SSH key when changing the Git host, protocol or port."}
			}
			cfg.Auth = gitsync.AuthConfig{}
		}
		applyConfigUpdates(cfg, body)
		if cfg.Auth.Type == gitsync.AuthTypeConnection {
			if previous.Type != gitsync.AuthTypeConnection || cfg.Auth.Connection != previous.Connection || cfg.Repository != repository {
				return &gitsync.ValidationError{Field: "auth.connection", Message: "Use an HTTPS token or SSH key for a new repository."}
			}
		} else if previous.Type == gitsync.AuthTypeConnection {
			// A stale client must not silently replace a working connection.
			if body.Auth == nil || body.Auth.Connection == nil || *body.Auth.Connection != "" || !hasReplacementKey(body.Auth) {
				return &gitsync.ValidationError{Field: "auth", Message: "Clear the connection and provide an HTTPS token or SSH key."}
			}
		} else if cfg.Auth.Connection != "" && cfg.Auth.Connection != previous.Connection {
			return &gitsync.ValidationError{Field: "auth.connection", Message: "Only saved connections can be used."}
		}
		if cfg.Enabled && !cfg.IsValid() {
			return &Error{Code: api.ErrorCodeBadRequest, Message: "Git sync configuration is incomplete - repository and branch are required", HTTPStatus: http.StatusBadRequest}
		}
		return a.checkGitSyncConnection(ctx, cfg)
	}
}

func hasReplacementKey(auth *api.SyncAuthConfig) bool {
	switch auth.Type {
	case api.SyncAuthConfigTypeToken:
		return auth.Token != nil && *auth.Token != ""
	case api.SyncAuthConfigTypeSsh:
		return auth.SshKey != nil && *auth.SshKey != ""
	}
	return false
}

func hasSyncCredentials(auth gitsync.AuthConfig) bool {
	return auth.Token != "" || auth.SSHKey != "" || auth.SSHKeyPath != "" || auth.SSHPassphrase != "" || auth.Connection != ""
}

func replacesSyncCredentials(auth *api.SyncAuthConfig) bool {
	if auth == nil {
		return false
	}
	switch auth.Type {
	case api.SyncAuthConfigTypeSsh:
		return auth.SshKey != nil
	case api.SyncAuthConfigTypeToken:
		return auth.Token != nil
	case api.SyncAuthConfigTypeConnection:
		return auth.Connection != nil
	default:
		return false
	}
}

// ListSyncSources omits credentials and detached mount reservations.
func (a *API) ListSyncSources(ctx context.Context, _ api.ListSyncSourcesRequestObject) (api.ListSyncSourcesResponseObject, error) {
	if err := a.requireSyncRead(ctx); err != nil {
		return nil, err
	}
	resp := api.ListSyncSources200JSONResponse{Sources: []api.SyncSource{}}
	if a.syncSources == nil {
		return resp, nil
	}
	sources, err := a.syncSources.ListSources(ctx)
	if err != nil {
		return nil, syncSettingsError(err)
	}
	for _, source := range sources {
		cfg := source.Config
		if cfg == nil {
			continue
		}
		resp.Sources = append(resp.Sources, api.SyncSource{
			Id: source.ID, Mount: source.Mount, Managed: source.Managed,
			Repository: gitsync.DisplayURL(cfg.Repository), Branch: cfg.Branch, Path: cfg.Path,
			Enabled: cfg.Enabled, PushEnabled: cfg.PushEnabled,
		})
	}
	return resp, nil
}

func validateSyncSourceID(id string) error {
	if !config.ValidGitSourceID(id) {
		return &Error{Code: api.ErrorCodeBadRequest, HTTPStatus: http.StatusBadRequest, Message: "Invalid or reserved Git source ID"}
	}
	return nil
}

// CreateSyncSource attaches a repository below the project's DAG directory.
func (a *API) CreateSyncSource(ctx context.Context, req api.CreateSyncSourceRequestObject) (api.CreateSyncSourceResponseObject, error) {
	if err := a.requireAdmin(ctx); err != nil {
		return nil, err
	}
	if a.syncSources == nil {
		return nil, errSyncNotConfigured
	}
	if req.Body == nil {
		return nil, ErrInvalidRequestBody
	}
	if err := validateSyncSourceID(req.Body.Id); err != nil {
		return nil, err
	}
	body := &req.Body.Config
	if err := validateAutoSyncInterval(body); err != nil {
		return nil, err
	}
	if body.Repository == nil || *body.Repository == "" {
		return nil, &Error{Code: api.ErrorCodeBadRequest, HTTPStatus: http.StatusBadRequest, Message: "A Git repository is required"}
	}
	syncConfigUpdates.Lock()
	defer syncConfigUpdates.Unlock()
	if err := a.syncSources.CreateSource(ctx, req.Body.Id, a.syncSettingsUpdate(ctx, body)); err != nil {
		return nil, syncSettingsError(err)
	}
	details := map[string]any{"repository": gitsync.DisplayURL(*body.Repository)}
	if changed := changedCredentials(body); len(changed) > 0 {
		details["credentials_changed"] = changed
	}
	a.logSyncAudit(ctx, &req.Body.Id, "sync_source_create", details)
	return api.CreateSyncSource201Response{}, nil
}

// DeleteSyncSource detaches the source while retaining its local files.
func (a *API) DeleteSyncSource(ctx context.Context, req api.DeleteSyncSourceRequestObject) (api.DeleteSyncSourceResponseObject, error) {
	if err := a.requireAdmin(ctx); err != nil {
		return nil, err
	}
	if a.syncSources == nil {
		return nil, errSyncNotConfigured
	}
	if err := validateSyncSourceID(req.SourceId); err != nil {
		return nil, err
	}
	syncConfigUpdates.Lock()
	defer syncConfigUpdates.Unlock()
	if err := a.syncSources.DeleteSource(ctx, req.SourceId); err != nil {
		return nil, syncSettingsError(err)
	}
	a.logSyncAudit(ctx, &req.SourceId, "sync_source_delete", map[string]any{})
	return api.DeleteSyncSource204Response{}, nil
}
