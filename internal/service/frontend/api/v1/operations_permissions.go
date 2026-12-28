// SPDX-License-Identifier: GPL-3.0-or-later
package api

import (
	"context"
	"net/http"
	"slices"
	"strings"

	api "github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/auth"
)

// Only the generated local REST handlers below evaluate custom permissions.
func scopedREST(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		next.ServeHTTP(w, r.WithContext(auth.WithOpsPermissions(r.Context())))
	})
}

func blockScopedRemote(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if user, ok := auth.UserFromContext(r.Context()); ok && len(user.OpsPermissions) > 0 {
			for key, values := range r.URL.Query() {
				if strings.EqualFold(key, "remoteNode") {
					for _, v := range values {
						if v != "" && v != "local" {
							http.Error(w, "Forbidden", 403)
							return
						}
					}
				}
			}
		}
		next.ServeHTTP(w, r)
	})
}

func enforceOperations(next api.StrictHandlerFunc, op string) api.StrictHandlerFunc {
	return func(ctx context.Context, w http.ResponseWriter, r *http.Request, request any) (any, error) {
		user, ok := auth.UserFromContext(ctx)
		if !ok || len(user.OpsPermissions) == 0 {
			return next(ctx, w, r, request)
		}
		var permission string
		role := auth.RoleViewer
		switch op {
		case "GetCurrentUser", "GetHealthStatus", "GetLicenseStatus", "ListProjects", "ListWorkspaces", "GetWorkspaceDeprecation":
			return next(ctx, w, r, request)
		case "ListCalendars", "GetCalendar", "PreviewCalendar":
			if slices.Contains(user.OpsPermissions, "calendars") {
				return next(ctx, w, r, request)
			}
			permission = "view"
		case "CreateCalendar", "UpdateCalendar", "DeleteCalendar":
			permission = "calendars"
		case "ListDAGs", "GetDAGDetails", "GetDAGSpec", "SearchDAGs", "SearchDAGFeed", "SearchDagMatches", "GetAllDAGLabels", "GetAllDAGTags", "GetDAGRunActivity", "GetDAGListActivity", "GetDAGRunChanges", "GetDAGRunNotices", "ListDAGRuns", "ListDAGRunsByName", "GetDAGDAGRunHistory", "GetDAGDAGRunDetails", "GetDAGRunHistorySamples", "GetDAGRunHistoryEvents", "GetDAGRunHistoryAvailability", "GetDAGRunDetails", "GetDAGRunSpec", "GetDAGRunLog", "GetDAGRunOutputs", "GetDAGRunStepLog", "GetDAGRunStepOutputs", "GetSubDAGRuns", "GetSubDAGRunDetails", "GetSubDAGRunLog", "GetSubDAGRunStepLog", "GetSubDAGRunSpec", "GetDAGMissedSlots", "ListDAGSlots", "GetDAGSettings", "GetDAGRunNodeRuns", "GetDAGRunStepSamples", "GetDAGRunStepEvents", "GetDAGRunStepAvailability":
			permission = "view"
		case "ExecuteDAG", "PreviewExecuteDAG", "ExecuteDAGSync", "EnqueueDAGDAGRun", "StopAllDAGRuns", "DequeueDAGRun", "RetryDAGRun", "TerminateDAGRun", "ResumeDAGRun", "RescheduleDAGRun":
			permission = "execute"
			role = auth.RoleOperator
		case "CreateNewDAG", "UpdateDAGSpec", "ValidateDAGSpec", "RenameDAG":
			permission = "edit"
			role = auth.RoleDeveloper
		case "DeleteDAG":
			permission = "delete"
			role = auth.RoleDeveloper
		default:
			return nil, errInsufficientPermissions
		}
		if !slices.Contains(user.OpsPermissions, permission) {
			return nil, errInsufficientPermissions
		}
		// Preserve the native write_dags/run_dags checks and workspace restrictions.
		scoped := *user
		scoped.Role = role
		ctx = auth.WithUser(ctx, &scoped)
		return next(ctx, w, r.WithContext(ctx), request)
	}
}
