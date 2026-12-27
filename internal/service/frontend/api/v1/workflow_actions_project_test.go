// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api_test

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	fileevents "github.com/dagucloud/dagu/v2/internal/persis/file/eventstore"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWorkflowActionsProject(t *testing.T) {
	t.Parallel()
	server, token := setupProjectDAGsServerWith(t, func(cfg *config.Config) { cfg.EventStore.Enabled = true })
	server.Client().Put("/api/v1/dags/etl/spec?project=payments", api.UpdateDAGSpecJSONRequestBody{
		Spec: projectTestDAG + "# secret-text\n",
	}).WithBearerToken(token).ExpectStatus(http.StatusOK).Send(t)
	paths, err := server.Config.ProjectPaths("payments")
	require.NoError(t, err)
	collector, err := fileevents.NewCollector(paths.EventStoreDir, 7)
	require.NoError(t, err)
	require.NoError(t, collector.DrainOnce(t.Context()))
	const path = "/api/v1/event-logs?kind=workflow_action&dagName=etl&project="
	read := func(project string) []api.EventLogEntry {
		response := server.Client().Get(path + project).WithBearerToken(token).ExpectStatus(http.StatusOK).Send(t)
		var logs api.ListEventLogs200JSONResponse
		response.Unmarshal(t, &logs)
		return logs.Entries
	}
	assert.Empty(t, read("infra"))
	entries := read("payments")
	require.Len(t, entries, 1)
	assert.Equal(t, "workflow.updated", entries[0].Type)
	assert.NotEmpty(t, entries[0].UserId)
	payload, err := json.Marshal(entries)
	require.NoError(t, err)
	assert.NotContains(t, string(payload), "secret-text")
	viewer := createAPIKey(t, server, token, newProjectAPIKeyRequest("payments-viewer", api.ProjectGrant{Project: "payments", Role: api.UserRoleViewer}))
	server.Client().Get(path + "infra").WithBearerToken(viewer.Key).ExpectStatus(http.StatusNotFound).Send(t)
	server.Client().Get(path + "payments").WithBearerToken(viewer.Key).ExpectStatus(http.StatusForbidden).Send(t)
}
