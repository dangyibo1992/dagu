// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"context"
	"time"

	"github.com/dagucloud/dagu/v2/internal/cmn/logger"
	"github.com/dagucloud/dagu/v2/internal/eventstore"
	"github.com/google/uuid"
)

const (
	actionCreated       eventstore.EventType = "workflow.created"
	actionUpdated       eventstore.EventType = "workflow.updated"
	actionRenamed       eventstore.EventType = "workflow.renamed"
	actionDeleted       eventstore.EventType = "workflow.deleted"
	actionApproved      eventstore.EventType = "workflow.approved"
	actionRejected      eventstore.EventType = "workflow.rejected"
	actionPushedBack    eventstore.EventType = "workflow.pushed_back"
	actionStepChanged   eventstore.EventType = "workflow.step_changed"
	actionRetried       eventstore.EventType = "workflow.retried"
	actionEditedRetry   eventstore.EventType = "workflow.edited_retry"
	actionStopRequested eventstore.EventType = "workflow.stop_requested"
)

// recordWorkflowAction emits only identity and target metadata. Request bodies,
// approval inputs, rejection reasons, specs and request headers stay out of the
// event store. A recording failure cannot undo a change that already happened.
func (a *API) recordWorkflowAction(ctx context.Context, action eventstore.EventType, name, runID string) {
	if a.eventService == nil {
		return
	}
	actor, id := manualActionSubject(ctx)
	event := &eventstore.Event{
		ID: uuid.NewString(), Kind: "workflow_action", Type: action,
		SourceService: eventstore.SourceServiceServer, OccurredAt: time.Now().UTC(),
		DAGName: name, DAGRunID: runID, UserID: id,
	}
	if actor != "" {
		event.Data = map[string]any{"actor": actor}
	}
	if err := a.eventService.Emit(ctx, event); err != nil {
		logger.Warn(ctx, "Could not record workflow action")
	}
}
