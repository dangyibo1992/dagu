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
	if a.authService == nil {
		return nil, errUserManagementDisabled
	}
	user, err := a.authService.GetUser(ctx, userID)
	if err != nil || user == nil || user.ID != userID || user.IsDisabled {
		return nil, errNoActiveUser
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
