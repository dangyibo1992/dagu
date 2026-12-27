// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"context"
	"errors"

	"github.com/dagucloud/dagu/v2/internal/audit"
	"github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/project"
)

// errNoActiveUser reports that no active stored user has the given ID.
var errNoActiveUser = errors.New("no active user has that ID")

// TrustedUserContext returns ctx carrying the stored user with userID as
// its principal. A caller that acts for a user it mapped by the immutable
// ID builds its context this way; the handlers it then calls enforce that
// user's role exactly as they do for the user's own request, so nothing is
// borrowed from a more privileged account. The user is read afresh, so a
// disabled account or a changed role applies at once. It reports an error
// when the server has no users of its own or no active user has the ID.
//
// source names, in the audit log, where the decision came from; it
// records no credential.
func (a *API) TrustedUserContext(ctx context.Context, userID string, source audit.SourceContext) (context.Context, error) {
	return a.TrustedProjectUserContext(ctx, userID, source, project.DefaultName, "")
}

// TrustedProjectUserContext resolves the current grant for a callback to
// the API of the original project. A recycled name cannot restore a grant.
func (a *API) TrustedProjectUserContext(ctx context.Context, userID string, source audit.SourceContext, name, id string) (context.Context, error) {
	if name != project.DefaultName && (id == "" || a.config == nil || !a.config.ProjectsEnabled) {
		return nil, errInsufficientPermissions
	}
	if a.authService == nil {
		return nil, errUserManagementDisabled
	}
	user, err := a.authService.GetUser(ctx, userID)
	if err != nil || user == nil || user.ID != userID || user.IsDisabled {
		return nil, errNoActiveUser
	}
	if len(user.OpsPermissions) > 0 {
		// Custom Operations grants do not cover manual decision endpoints.
		return nil, errInsufficientPermissions
	}
	// Direct callbacks bypass HTTP routing and need a fresh project scope.
	if a.config != nil && a.config.ProjectsEnabled {
		if a.projectAccess == nil {
			return nil, errInsufficientPermissions
		}
		access, err := a.projectAccess.Get(ctx, user, name)
		if err != nil || access.Project.Deleting || access.Project.Name != name || (id != "" && access.Project.ID != id) {
			return nil, errInsufficientPermissions
		}
		ctx = withProjectScope(ctx, access)
	}
	source.SubjectType, source.SubjectID, source.SubjectName = "user", user.ID, user.Username
	ctx = auth.WithUser(ctx, user)
	return audit.WithSourceContext(ctx, &source), nil
}

// CanExecuteDAGRun reports whether the user in ctx may run, and so decide
// the steps of, the run whose status is given.
func (a *API) CanExecuteDAGRun(ctx context.Context, status *ir.DAGRunStatus) bool {
	if status == nil {
		return false
	}
	return a.isAllowed(config.PermissionRunDAGs) == nil && a.requireDAGRunStatusExecute(ctx, status) == nil
}
