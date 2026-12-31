// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"context"

	"github.com/dagucloud/dagu/v2/internal/audit"
	"github.com/google/uuid"
)

// approvalAuditor ties the decision and any subsequent resume to this request.
// Feishu callbacks bypass the HTTP middleware that normally seeds correlation.
// Only record identifiers and outcomes, never inputs, reasons or raw errors.
func (a *API) approvalAuditor(ctx context.Context, dagName, runID, subRunID, stepName string) func(string, bool) {
	source, ok := audit.SourceContextFromContext(ctx)
	if !ok {
		source = &audit.SourceContext{Source: "internal"}
	}
	if source.CorrelationID == "" {
		source.CorrelationID = uuid.NewString()
		ctx = audit.WithSourceContext(ctx, source)
	}
	return func(action string, succeeded bool) {
		result := "succeeded"
		if !succeeded {
			result = "failed"
		}
		details := map[string]any{
			"dag_name": dagName, "dag_run_id": runID,
			"resource_type": "dag_run", "resource_id": dagName,
			"result": result,
		}
		if stepName != "" {
			details["step_name"] = stepName
		}
		if subRunID != "" {
			action = "sub_" + action
			details["sub_dag_run_id"] = subRunID
		}
		a.logAudit(ctx, audit.CategoryDAG, action, details)
	}
}
