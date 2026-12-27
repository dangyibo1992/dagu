// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api_test

import (
	"net/http"
	"testing"

	api "github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/persis/file"
	"github.com/dagucloud/dagu/v2/internal/persis/file/projectregistry"
	"github.com/stretchr/testify/require"
)

func TestReviewSameRunInTwoProjects(t *testing.T) {
	t.Parallel()
	server, admin := setupProjectDAGsServer(t)
	registry := projectregistry.New(server.Config.Paths.DataDir)
	serverStores := file.NewServerStores(server.Config)
	dag := &ir.DAG{Name: "etl", Steps: []ir.Step{{Name: "gate", Approval: &ir.ApprovalConfig{Prompt: "Approve?"}}}}
	ids := map[string]string{}
	for _, name := range []string{"payments", "infra"} {
		p, err := registry.Get(server.Context, name)
		require.NoError(t, err)
		ids[name] = p.ID
		stores, err := file.NewProjectStores(server.Context, server.Config, serverStores, p, file.ProjectStoreOptions{})
		require.NoError(t, err)
		scoped := server
		scoped.DAGRunRepository = stores.DAGRunRepository
		seedLatestDAGRunStatus(t, scoped, dag, "same-run", ir.Waiting, seedDAGRunStatusOptions{
			nodeStatuses: map[string]ir.NodeStatus{"gate": ir.NodeWaiting},
		})
	}
	payments := waitProjectRun(t, server, admin, "payments", "etl", "same-run", waitingRun)
	require.Equal(t, ids["payments"], *payments.ApprovalProjectId)
	require.Equal(t, api.DAGRunDetailsWaitingBundleStateNone, *payments.WaitingBundleState)
	viewer := createAPIKey(t, server, admin, newProjectAPIKeyRequest("review-viewer",
		api.ProjectGrant{Project: "payments", Role: api.UserRoleViewer}))
	const path = "/api/v1/dag-runs/etl/same-run/steps/gate/reject?project="
	// A stale tab is a conflict even if the caller can execute both runs.
	server.Client().Post(path+"infra&expectedProjectId="+ids["payments"], api.RejectStepRequest{}).
		WithBearerToken(admin).ExpectStatus(http.StatusConflict).Send(t)
	server.Client().Post(path+"payments", api.RejectStepRequest{}).
		WithBearerToken(viewer.Key).ExpectStatus(http.StatusForbidden).Send(t)
	server.Client().Post(path+"infra", api.RejectStepRequest{}).
		WithBearerToken(viewer.Key).ExpectStatus(http.StatusNotFound).Send(t)
	server.Client().Post(path+"payments&expectedProjectId="+ids["payments"]+"&expectedAttemptId="+
		*payments.AttemptId+"&expectedBundleDigest=none&expectedIteration=0", api.RejectStepRequest{}).
		WithBearerToken(admin).ExpectStatus(http.StatusOK).Send(t)
	other := waitProjectRun(t, server, admin, "infra", "etl", "same-run", waitingRun)
	require.Equal(t, ids["infra"], *other.ApprovalProjectId)
	require.Equal(t, api.NodeStatus(ir.NodeWaiting), other.Nodes[0].Status)
}
