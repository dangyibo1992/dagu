// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

//go:build stability

package sse

import (
	"bufio"
	"encoding/json"
	"fmt"
	"net/url"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// Exercise the real HTTP stream and shared topic cache. The test resolver
// supplies project scopes; identity checks are covered in the API suite.
func TestStabilityProjectStreams(t *testing.T) {
	const clients = 48
	projects := []string{"a", "b", ""}
	mux, fetches := newProjectMux(t, StreamConfig{MaxClients: clients})
	server := newProjectServer(t, mux)
	for wave := range 4 {
		t.Run(fmt.Sprintf("connect-%d", wave), func(t *testing.T) {
			readers := make([]*bufio.Reader, clients)
			read := func(i int, previous int64) {
				frame := readTestMessage(t, readers[i])
				var got struct {
					Topic   string
					Payload struct {
						DAG, Project string
						Fetch        int64
					}
				}
				require.NoError(t, json.Unmarshal(frame.data, &got))
				require.Equal(t, "dag:etl", got.Topic)
				require.Equal(t, "etl", got.Payload.DAG)
				require.Equal(t, projects[i%len(projects)], got.Payload.Project, "stream %d", i)
				// Each subscriber is fetched independently, in no fixed order.
				require.Greater(t, got.Payload.Fetch, previous, "stale snapshot on stream %d", i)
			}
			for i := range clients {
				project := projects[i%len(projects)]
				query := url.Values{"project": {project}, "topic": {"dag:etl"}}
				control, reader := openProjectStream(t, server, query)
				require.Equal(t, []string{"dag:etl"}, control.Subscribed)
				readers[i] = reader
			}
			for i := range readers {
				// Initial snapshots are fetched independently for each subscriber.
				read(i, 0)
			}
			for range 4 {
				for offset, project := range projects {
					scope := ""
					if project != "" {
						scope = "id-" + project
					}
					before := make(map[string]int64)
					for _, name := range projects {
						before[name] = fetchCount(fetches, name)
					}
					mux.WakeTopic(scope, TopicTypeDAG, "etl")
					for i := offset; i < clients; i += len(projects) {
						read(i, before[project])
					}
					for _, name := range projects {
						if name != project {
							require.Equal(t, before[name], fetchCount(fetches, name), "unexpected refresh for project %q", name)
						}
					}
				}
			}
		})
		require.Eventually(t, func() bool {
			mux.mu.RLock()
			defer mux.mu.RUnlock()
			return len(mux.sessions) == 0 && len(mux.topics) == 0
		}, 5*time.Second, 10*time.Millisecond, "closed streams must release sessions and project topics")
	}
}
