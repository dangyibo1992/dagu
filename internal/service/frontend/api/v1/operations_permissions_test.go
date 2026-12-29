// SPDX-License-Identifier: GPL-3.0-or-later
package api

import (
	"context"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"

	api "github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/project"
	"github.com/dagucloud/dagu/v2/internal/service/projectaccess"
	"github.com/stretchr/testify/require"
)

func TestOperationsAllowlist(t *testing.T) {
	ops := map[string][]string{
		"view": {
			"GetDAGSpec", "GetDAGReadme", "GetDAGListMissedSlots", "PreviewDAGSlot", "ListServiceDAGs",
			"ListBackfills", "ListBackfillSlots", "GetBackfill", "ListArtifacts", "ListViews", "GetView",
			"GetDAGRunHistorySamples", "GetDAGRunHistoryEvents", "GetDAGRunHistoryAvailability",
			"GetDAGRunStepAvailability", "GetDAGRunStepEvents", "GetDAGRunStepSamples",
		},
		"execute": {
			"ExecuteDAG", "UpdateDAGSuspensionState", "DismissDAGMissedSlots",
			"SubmitBackfill", "CancelBackfill", "ResumeBackfill", "DismissBackfill",
		},
		"edit":      {"UpdateDAGSpec", "PinDAG", "UnpinDAG"},
		"delete":    {"DeleteDAG"},
		"calendars": {"CreateCalendar", "UpdateCalendar", "DeleteCalendar"},
		"denied": {
			"CreateUser", "ListUsers", "ResetUserPassword", "GetSecret", "GetDAGWebhook", "GetSyncConfig",
			"ExecuteDAGRunFromSpec", "EnqueueDAGRunFromSpec", "ApproveDAGRunStep", "RejectSubDAGRunStep",
			"UpdateDAGRunStepStatus", "DeleteDAGRun", "UpdateDAGSettings", "DeleteProject", "CreateView", "FutureOperation",
		},
	}
	for _, prefix := range []string{"DAGRun", "SubDAGRun"} {
		for _, suffix := range []string{"NodeRuns", "ForeachItems", "ForeachItem", "ForeachStepLog", "StepLog", "Log", "Artifacts", "ArtifactPreview", "StepMessages"} {
			ops["view"] = append(ops["view"], "Get"+prefix+suffix)
		}
		for _, suffix := range []string{"Log", "StepLog", "StepLogs", "StepLogsForm", "ForeachStepLog", "Artifact"} {
			ops["view"] = append(ops["view"], "Download"+prefix+suffix)
		}
	}
	for _, perm := range []string{"view", "execute", "edit", "delete", "users", "calendars"} {
		ctx := auth.WithUser(t.Context(), &auth.User{Role: auth.RoleViewer, OpsPermissions: []string{perm}})
		for required, names := range ops {
			for _, op := range names {
				if op != "FutureOperation" {
					_, ok := reflect.TypeFor[api.StrictServerInterface]().MethodByName(op)
					require.True(t, ok, "unknown operation %s", op)
				}
				reached := false
				next := func(ctx context.Context, _ http.ResponseWriter, _ *http.Request, _ any) (any, error) {
					reached = true
					u, _ := auth.UserFromContext(ctx)
					require.False(t, u.Role.IsAdmin())
					return nil, nil
				}
				_, err := enforceOperations(next, op)(ctx, httptest.NewRecorder(), httptest.NewRequest("GET", "/", nil), nil)
				require.Equal(t, required == perm, reached, "%s %s", op, perm)
				if !reached {
					require.ErrorIs(t, err, errInsufficientPermissions)
				} else {
					require.NoError(t, err)
				}
			}
		}
		w := httptest.NewRecorder()
		blockScopedRemote(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { t.Fatal("remote forwarded") })).ServeHTTP(w, httptest.NewRequestWithContext(ctx, "GET", "/?remoteNode=other", nil))
		require.Equal(t, 403, w.Code)
	}
}

func TestOperationsUnrelatedProjectGrant(t *testing.T) {
	ctx := auth.WithUser(t.Context(), &auth.User{
		Role: auth.RoleViewer, OpsPermissions: []string{"execute"},
		WorkspaceAccess: &auth.WorkspaceAccess{All: false},
		ProjectGrants:   []auth.ProjectGrant{{ProjectID: "other", Role: auth.RoleDeveloper}},
	})
	ctx = withProjectScope(ctx, projectaccess.Access{Project: project.Project{ID: "target"}, Role: auth.RoleViewer})
	next := func(context.Context, http.ResponseWriter, *http.Request, any) (any, error) {
		t.Fatal("an unrelated project grant authorized the operation")
		return nil, nil
	}
	_, err := enforceOperations(next, "ExecuteDAG")(ctx, httptest.NewRecorder(), httptest.NewRequestWithContext(ctx, "POST", "/", nil), nil)
	require.ErrorIs(t, err, errInsufficientPermissions)
}

func TestOperationsProjectScope(t *testing.T) {
	for _, tt := range []struct {
		op     string
		access *auth.WorkspaceAccess
		want   auth.Role
	}{
		{"ExecuteDAG", nil, auth.RoleOperator},
		{"UpdateDAGSpec", nil, auth.RoleDeveloper},
		{"GetDAGSpec", nil, auth.RoleViewer},
		{"UpdateDAGSpec", &auth.WorkspaceAccess{All: false}, auth.RoleViewer},
	} {
		user := &auth.User{Role: auth.RoleViewer, OpsPermissions: []string{"view", "execute", "edit"}, WorkspaceAccess: tt.access,
			ProjectGrants: []auth.ProjectGrant{{ProjectID: "p1", Role: auth.RoleViewer}}}
		ctx := withProjectScope(auth.WithUser(t.Context(), user), projectaccess.Access{
			Project: project.Project{ID: "p1"}, Role: auth.RoleViewer,
		})
		next := func(ctx context.Context, _ http.ResponseWriter, r *http.Request, _ any) (any, error) {
			for _, c := range []context.Context{ctx, r.Context()} {
				scope, ok := projectScopeFrom(c)
				require.True(t, ok)
				require.Equal(t, "p1", scope.Project.ID)
				require.Equal(t, tt.want, scope.Role, tt.op)
			}
			return nil, nil
		}
		_, err := enforceOperations(next, tt.op)(ctx, httptest.NewRecorder(), httptest.NewRequestWithContext(ctx, "GET", "/", nil), nil)
		require.NoError(t, err)
		require.Equal(t, auth.RoleViewer, user.Role)
		original, _ := projectScopeFrom(ctx)
		require.Equal(t, auth.RoleViewer, original.Role)
	}
}
