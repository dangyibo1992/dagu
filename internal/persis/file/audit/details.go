// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package audit

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/dagucloud/dagu/v2/internal/audit"
)

// A legacy entry can contain command text or request data even if it was
// masked. Never promote an unmarked entry to eligible for forwarding on read.
func sanitizeRead(ctx context.Context, masker *audit.Masker, entry *audit.Entry) {
	masked := entry.Masked
	entry.Details = safeDetails(entry)
	masker.Mask(ctx, entry)
	entry.Masked = masked
}

// Only retain known metadata. Token matching alone cannot protect arbitrary
// user input, request bodies, command lines or error messages.
func safeDetails(entry *audit.Entry) string {
	if entry.Details == "" {
		return ""
	}
	if entry.Category == audit.CategorySystem && entry.Action == cleanupAction {
		// The feed needs the original file sizes to detect lost entries.
		var record cleanupRecord
		if json.Unmarshal([]byte(entry.Details), &record) != nil {
			return ""
		}
		data, _ := json.Marshal(record)
		return string(data)
	}
	var fields map[string]json.RawMessage
	if json.Unmarshal([]byte(entry.Details), &fields) != nil {
		return ""
	}
	terminal := strings.EqualFold(string(entry.Category), string(audit.CategoryTerminal))
	for key, value := range fields {
		if terminal {
			if key != "connection_id" || value[0] != '"' {
				delete(fields, key)
			}
		} else if entry.Category == audit.CategoryUser && (key == "project_grants" || key == "workspace_access") {
			// Re-encode only the public fields of each grant.
			var grants any
			if key == "project_grants" {
				grants = &[]struct {
					Project string `json:"project"`
					Role    string `json:"role"`
				}{}
			} else {
				grants = &struct {
					All    bool `json:"all"`
					Grants []struct {
						Workspace string `json:"workspace"`
						Role      string `json:"role"`
					} `json:"grants"`
				}{}
			}
			if json.Unmarshal(value, grants) != nil {
				delete(fields, key)
				continue
			}
			fields[key], _ = json.Marshal(grants)
		} else if !metadataField(key, value) {
			delete(fields, key)
		}
	}
	if len(fields) == 0 {
		return ""
	}
	data, _ := json.Marshal(fields)
	return string(data)
}

func metadataField(key string, value json.RawMessage) bool {
	switch key {
	case "id", "name", "kind", "type", "ref", "current_version", "version", "hash",
		"source", "surface", "resource_type", "resource_id", "result", "denial_reason", "method",
		"request_id", "correlation_id", "transport", "mcp_tool", "mcp_action",
		"credential_id", "credential_name", "credential_type", "credential_owner_id",
		"attribution_class", "service_account_id", "service_account_name",
		"subject_id", "subject_type", "subject_name", "target_user_id", "target_username",
		"role", "custom_role_id", "is_disabled", "key_id", "key_name", "expires_at", "owner_user_id", "auth_mode",
		"project_id", "project", "workspace", "requested_workspace", "resolved_workspace",
		"dag_name", "dag_run_id", "sub_dag_run_id", "from_dag_run_id", "new_dag_run_id",
		"new_dag_name", "step_name", "step_id", "step", "status", "new_status", "state",
		"trigger_type", "backfill_id", "schedule_time", "source_attempt_id", "interaction_id",
		"source_id", "item_id", "old_item_id", "new_item_id", "target_id", "profile", "webhook_id", "channel_id", "agent",
		"app", "app_name", "connection_id", "provider", "from", "to", "mode", "scope",
		"level", "previous_level", "old_name", "new_name", "worker_id", "node", "invite_id",
		"event_type", "outcome", "duration_ms", "message_bytes", "count", "entry_count",
		"enabled", "paused", "suspended", "rotated", "revoked", "valid", "ok", "key_set",
		"token_set", "client_secret_changed", "approval_iteration", "iteration", "resumed":
		// Never allow an object or array to smuggle raw inputs in a scalar field.
		return value[0] != '{' && value[0] != '['
	case "credentials_changed", "credential_allowed_surfaces", "allowed_surfaces":
		var names []string
		return json.Unmarshal(value, &names) == nil
	}
	return false
}

// Search only target identifiers in details, never arbitrary detail values.
func matchesSearch(entry *audit.Entry, search string) bool {
	contains := func(s string) bool { return strings.Contains(strings.ToLower(s), search) }
	if contains(entry.Action) || contains(entry.UserID) || contains(entry.Username) ||
		contains(entry.ResourceType) || contains(entry.ResourceID) || contains(entry.MCPTool) {
		return true
	}
	if entry.Details == "" {
		return false
	}
	var fields map[string]json.RawMessage
	if json.Unmarshal([]byte(entry.Details), &fields) != nil {
		return false
	}
	for _, key := range []string{"dag_name", "dag_run_id", "sub_dag_run_id", "step_name", "name",
		"resource_id", "source_id", "connection_id", "target_username", "key_name", "subject_name"} {
		var value string
		if raw, ok := fields[key]; ok && json.Unmarshal(raw, &value) == nil && contains(value) {
			return true
		}
	}
	return false
}
