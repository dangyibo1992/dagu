// SPDX-License-Identifier: GPL-3.0-or-later
package api

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/stretchr/testify/require"
)

func TestOperationsAllowlist(t *testing.T) {
	ops := map[string]string{"GetDAGSpec": "view", "ExecuteDAG": "execute", "UpdateDAGSpec": "edit", "DeleteDAG": "delete", "CreateUser": "admin", "ExecuteDAGRunFromSpec": "admin", "ResetUserPassword": "admin", "FutureOperation": "admin"}
	for _, perm := range []string{"view", "execute", "edit", "delete", "users"} {
		ctx := auth.WithUser(t.Context(), &auth.User{Role: auth.RoleViewer, OpsPermissions: []string{perm}})
		for op, required := range ops {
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
			}
		}
		w := httptest.NewRecorder()
		blockScopedRemote(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { t.Fatal("remote forwarded") })).ServeHTTP(w, httptest.NewRequestWithContext(ctx, "GET", "/?remoteNode=other", nil))
		require.Equal(t, 403, w.Code)
	}
}
