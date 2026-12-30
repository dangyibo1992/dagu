// SPDX-License-Identifier: GPL-3.0-or-later

// Package pushhook validates GitLab push webhook requests and coalesces
// synchronization work per project.
package pushhook

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"io"
	"net/http"
	"strings"
)

const (
	HeaderEvent     = "X-Gitlab-Event"
	HeaderEventUUID = "X-Gitlab-Event-UUID"
	HeaderToken     = "X-Gitlab-Token"

	PushEvent = "Push Hook"

	// DefaultMaxBodyBytes bounds webhook payloads when Config leaves the limit unset.
	DefaultMaxBodyBytes int64 = 1 << 20

	maxEventUUIDLen = 256
)

// Config is the server-side binding for one project webhook.
type Config struct {
	Token        string
	ProjectID    int64
	Branch       string
	MaxBodyBytes int64
}

// Action is the outcome of validating a webhook request.
type Action int

const (
	// ActionIgnore reports a valid request that must not trigger a sync.
	ActionIgnore Action = iota
	// ActionReject reports an unauthorized or malformed request.
	ActionReject
	// ActionAccept reports a valid push to the configured project and branch.
	ActionAccept
)

// Result carries the validation decision and non-sensitive event metadata.
// Reason values are fixed machine-readable identifiers; raw headers, bodies
// and tokens are never included.
type Result struct {
	Action    Action
	Reason    string
	UUID      string
	ProjectID int64
	Ref       string
	Commit    string
}

type payload struct {
	ObjectKind string `json:"object_kind"`
	Ref        string `json:"ref"`
	Before     string `json:"before"`
	After      string `json:"after"`
	Project    *struct {
		ID int64 `json:"id"`
	} `json:"project"`
}

// Validate checks a GitLab push webhook request against cfg. The body is read
// with a hard byte limit and never logged.
func Validate(h http.Header, body io.Reader, cfg Config) Result {
	if cfg.Token == "" {
		return Result{Action: ActionReject, Reason: "token_not_configured"}
	}
	got := h.Get(HeaderToken)
	if got == "" {
		return Result{Action: ActionReject, Reason: "missing_token"}
	}
	if !constantTimeTokenEqual(got, cfg.Token) {
		return Result{Action: ActionReject, Reason: "invalid_token"}
	}

	event := strings.TrimSpace(h.Get(HeaderEvent))
	if event == "" {
		return Result{Action: ActionReject, Reason: "missing_event"}
	}
	if event != PushEvent {
		return Result{Action: ActionIgnore, Reason: "non_push_event"}
	}

	uuid := strings.TrimSpace(h.Get(HeaderEventUUID))
	if uuid == "" {
		return Result{Action: ActionReject, Reason: "missing_event_uuid"}
	}
	if len(uuid) > maxEventUUIDLen {
		return Result{Action: ActionReject, Reason: "invalid_event_uuid"}
	}

	if cfg.ProjectID <= 0 || cfg.Branch == "" {
		return Result{Action: ActionReject, Reason: "invalid_config"}
	}

	limit := cfg.MaxBodyBytes
	if limit <= 0 {
		limit = DefaultMaxBodyBytes
	}
	if body == nil {
		return Result{Action: ActionReject, Reason: "missing_body"}
	}
	data, err := io.ReadAll(io.LimitReader(body, limit+1))
	if err != nil {
		return Result{Action: ActionReject, Reason: "body_read_error"}
	}
	if int64(len(data)) > limit {
		return Result{Action: ActionReject, Reason: "oversized_body"}
	}

	var p payload
	if err := json.Unmarshal(data, &p); err != nil {
		return Result{Action: ActionReject, Reason: "malformed_body"}
	}
	if p.ObjectKind != "push" {
		return Result{Action: ActionIgnore, Reason: "non_push_event"}
	}
	if p.Project == nil || p.Project.ID <= 0 {
		return Result{Action: ActionReject, Reason: "missing_project_id"}
	}
	if p.Project.ID != cfg.ProjectID {
		return Result{Action: ActionIgnore, Reason: "project_mismatch"}
	}
	if strings.TrimSpace(p.Ref) == "" {
		return Result{Action: ActionReject, Reason: "missing_ref"}
	}
	if p.Ref != "refs/heads/"+cfg.Branch {
		return Result{Action: ActionIgnore, Reason: "branch_mismatch"}
	}
	if strings.TrimSpace(p.After) == "" {
		return Result{Action: ActionReject, Reason: "missing_after"}
	}
	if isDeletedRef(p.After) {
		return Result{Action: ActionIgnore, Reason: "branch_deleted", UUID: uuid, ProjectID: p.Project.ID, Ref: p.Ref}
	}

	return Result{
		Action:    ActionAccept,
		Reason:    "ok",
		UUID:      uuid,
		ProjectID: p.Project.ID,
		Ref:       p.Ref,
		Commit:    p.After,
	}
}

func constantTimeTokenEqual(got, want string) bool {
	gotHash := sha256.Sum256([]byte(got))
	wantHash := sha256.Sum256([]byte(want))
	return subtle.ConstantTimeCompare(gotHash[:], wantHash[:]) == 1
}

func isDeletedRef(after string) bool {
	if len(after) < 40 {
		return false
	}
	for i := 0; i < len(after); i++ {
		if after[i] != '0' {
			return false
		}
	}
	return true
}
