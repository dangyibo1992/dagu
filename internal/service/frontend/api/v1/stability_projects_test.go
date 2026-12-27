// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

//go:build stability

package api_test

import (
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/api/v1"
	"github.com/stretchr/testify/require"
	"golang.org/x/sync/errgroup"
)

// Exercise real project grants against identical workflow names. Both identities
// share one HTTP connection pool, so per-connection or unscoped cache mistakes
// can leak data even when isolated requests succeed.
func TestStabilityConcurrentProjectAccess(t *testing.T) {
	const clients, rounds = 32, 12
	projects := []string{"payments", "infra"}
	server := setupProjectsAuthServer(t)
	admin := getAdminToken(t, server)
	keys := make([]string, len(projects))
	for i, project := range projects {
		server.Client().Post("/api/v1/projects", api.CreateProjectRequest{Name: project}).
			WithBearerToken(admin).ExpectStatus(http.StatusCreated).Send(t)
		spec := fmt.Sprintf("steps:\n  - id: private_%s\n    action: noop\n", project)
		server.Client().Post("/api/v1/dags?project="+project, api.CreateNewDAGJSONRequestBody{
			Name: "etl", Spec: &spec,
		}).WithBearerToken(admin).ExpectStatus(http.StatusCreated).Send(t)
		keys[i] = createAPIKey(t, server, admin, newProjectAPIKeyRequest("viewer-"+project,
			api.ProjectGrant{Project: project, Role: api.UserRoleViewer})).Key
	}

	base := fmt.Sprintf("http://%s:%d/api/v1/dags/etl/spec?project=", server.Config.Server.Host, server.Config.Server.Port)
	transport := &http.Transport{MaxConnsPerHost: clients, MaxIdleConnsPerHost: clients}
	defer transport.CloseIdleConnections()
	client := &http.Client{Transport: transport, Timeout: 20 * time.Second}
	group, ctx := errgroup.WithContext(t.Context())
	check := func(identity, target int) error {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+projects[target], nil)
		if err != nil {
			return err
		}
		req.Header.Set("Authorization", "Bearer "+keys[identity])
		res, err := client.Do(req)
		if err != nil {
			return err
		}
		defer res.Body.Close()
		data, err := io.ReadAll(io.LimitReader(res.Body, 64<<10))
		if err != nil {
			return err
		}
		body := string(data)
		if identity == target {
			if res.StatusCode != http.StatusOK || !strings.Contains(body, "private_"+projects[identity]) ||
				strings.Contains(body, "private_"+projects[1-identity]) {
				return fmt.Errorf("%s viewer received incorrect spec (status %d)", projects[identity], res.StatusCode)
			}
		} else if res.StatusCode != http.StatusNotFound || strings.Contains(body, "private_") {
			return fmt.Errorf("%s viewer did not get a concealed response for %s (status %d)", projects[identity], projects[target], res.StatusCode)
		}
		return nil
	}
	start := make(chan struct{})
	for worker := range clients {
		group.Go(func() error {
			<-start
			for round := range rounds {
				// Every round mixes both projects, successful reads, and denials.
				if err := check((worker+round/2)%2, (worker/2+round)%2); err != nil {
					return err
				}
			}
			return nil
		})
	}
	before := time.Now()
	close(start)
	require.NoError(t, group.Wait())
	t.Logf("clients=%d allowed=%d hidden=%d elapsed=%v", clients, clients*rounds/2, clients*rounds/2, time.Since(before))
}
