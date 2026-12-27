// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"context"
	"errors"
	"testing"

	"github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/eventstore"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type workflowActionRecorder struct {
	eventstore.Store
	entries []*eventstore.Event
	fail    bool
}

func (s *workflowActionRecorder) Emit(_ context.Context, event *eventstore.Event) error {
	if s.fail {
		return errors.New("event store offline")
	}
	s.entries = append(s.entries, event)
	return nil
}

func TestWorkflowActions(t *testing.T) {
	t.Parallel()
	store := &workflowActionRecorder{}
	api := &API{eventService: eventstore.New(store)}
	ctx := auth.WithUser(t.Context(), &auth.User{ID: "u1", Username: "operator"})
	for _, action := range []eventstore.EventType{actionApproved, actionRejected, actionRetried, actionStopRequested} {
		api.recordWorkflowAction(ctx, action, "workflow", "run-1")
		event := store.entries[len(store.entries)-1]
		assert.Equal(t, "workflow_action", string(event.Kind))
		assert.Equal(t, action, event.Type)
		assert.Equal(t, "run-1", event.DAGRunID)
		assert.Equal(t, "u1", event.UserID)
		assert.Equal(t, map[string]any{"actor": "operator"}, event.Data)
	}
	api.recordWorkflowAction(t.Context(), actionUpdated, "workflow", "")
	require.Len(t, store.entries, 5)
	assert.Empty(t, store.entries[4].UserID)
	assert.Empty(t, store.entries[4].Data)
	store.fail = true
	api.recordWorkflowAction(ctx, actionApproved, "workflow", "run-2")
	api.eventService = nil
	api.recordWorkflowAction(ctx, actionApproved, "workflow", "run-3")
	assert.Len(t, store.entries, 5)
}
