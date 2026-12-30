// SPDX-License-Identifier: GPL-3.0-or-later

package pushhook

import (
	"net/http"
	"strconv"
	"strings"
	"testing"
)

func validHeaders() http.Header {
	h := make(http.Header)
	h.Set(HeaderEvent, PushEvent)
	h.Set(HeaderEventUUID, "6f1c0a9e-3f9a-4c3e-9d6d-2c7f4b0a1e22")
	h.Set(HeaderToken, "secret-token")
	return h
}

func validConfig() Config {
	return Config{
		Token:     "secret-token",
		ProjectID: 42,
		Branch:    "main",
	}
}

func pushBody(projectID int64, ref, after string) string {
	return `{"object_kind":"push","ref":"` + ref + `","before":"1111111111111111111111111111111111111111","after":"` + after + `","project":{"id":` + strconv.FormatInt(projectID, 10) + `,"path_with_namespace":"team/repo"}}`
}

func TestValidateAcceptsTargetPush(t *testing.T) {
	commit := strings.Repeat("a", 40)
	res := Validate(validHeaders(), strings.NewReader(pushBody(42, "refs/heads/main", commit)), validConfig())
	if res.Action != ActionAccept {
		t.Fatalf("Action = %v, reason = %q", res.Action, res.Reason)
	}
	if res.UUID == "" || res.ProjectID != 42 || res.Ref != "refs/heads/main" || res.Commit != commit {
		t.Fatalf("unexpected metadata: %+v", res)
	}
}

func TestValidateRejectsBadToken(t *testing.T) {
	h := validHeaders()
	h.Set(HeaderToken, "wrong-token")
	res := Validate(h, strings.NewReader(pushBody(42, "refs/heads/main", strings.Repeat("a", 40))), validConfig())
	if res.Action != ActionReject || res.Reason != "invalid_token" {
		t.Fatalf("got action=%v reason=%q", res.Action, res.Reason)
	}
}

func TestValidateRejectsMissingIdentifiers(t *testing.T) {
	cases := []struct {
		name   string
		header string
		reason string
	}{
		{"token", HeaderToken, "missing_token"},
		{"event", HeaderEvent, "missing_event"},
		{"uuid", HeaderEventUUID, "missing_event_uuid"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h := validHeaders()
			h.Del(tc.header)
			res := Validate(h, strings.NewReader(pushBody(42, "refs/heads/main", strings.Repeat("a", 40))), validConfig())
			if res.Action != ActionReject || res.Reason != tc.reason {
				t.Fatalf("got action=%v reason=%q", res.Action, res.Reason)
			}
		})
	}
}

func TestValidateRejectsEmptyConfiguredToken(t *testing.T) {
	h := validHeaders()
	h.Set(HeaderToken, "")
	cfg := validConfig()
	cfg.Token = ""
	res := Validate(h, strings.NewReader(pushBody(42, "refs/heads/main", strings.Repeat("a", 40))), cfg)
	if res.Action != ActionReject {
		t.Fatalf("got action=%v reason=%q", res.Action, res.Reason)
	}
}

func TestValidateRejectsMissingPayloadInfo(t *testing.T) {
	cases := []struct {
		name string
		body string
	}{
		{"project_id", `{"object_kind":"push","ref":"refs/heads/main","after":"` + strings.Repeat("a", 40) + `","project":{}}`},
		{"missing_project", `{"object_kind":"push","ref":"refs/heads/main","after":"` + strings.Repeat("a", 40) + `"}`},
		{"ref", `{"object_kind":"push","after":"` + strings.Repeat("a", 40) + `","project":{"id":42}}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			res := Validate(validHeaders(), strings.NewReader(tc.body), validConfig())
			if res.Action != ActionReject {
				t.Fatalf("action=%v reason=%q", res.Action, res.Reason)
			}
		})
	}
}

func TestValidateIgnoresNonTargetEvents(t *testing.T) {
	commit := strings.Repeat("a", 40)
	t.Run("other event", func(t *testing.T) {
		h := validHeaders()
		h.Set(HeaderEvent, "Merge Request Hook")
		res := Validate(h, strings.NewReader(pushBody(42, "refs/heads/main", commit)), validConfig())
		if res.Action != ActionIgnore || res.Reason != "non_push_event" {
			t.Fatalf("action=%v reason=%q", res.Action, res.Reason)
		}
	})
	t.Run("tag push", func(t *testing.T) {
		res := Validate(validHeaders(), strings.NewReader(pushBody(42, "refs/tags/v1", commit)), validConfig())
		if res.Action != ActionIgnore || res.Reason != "branch_mismatch" {
			t.Fatalf("action=%v reason=%q", res.Action, res.Reason)
		}
	})
	t.Run("branch mismatch", func(t *testing.T) {
		res := Validate(validHeaders(), strings.NewReader(pushBody(42, "refs/heads/maintenance", commit)), validConfig())
		if res.Action != ActionIgnore || res.Reason != "branch_mismatch" {
			t.Fatalf("action=%v reason=%q", res.Action, res.Reason)
		}
	})
	t.Run("project mismatch", func(t *testing.T) {
		res := Validate(validHeaders(), strings.NewReader(pushBody(99, "refs/heads/main", commit)), validConfig())
		if res.Action != ActionIgnore || res.Reason != "project_mismatch" {
			t.Fatalf("action=%v reason=%q", res.Action, res.Reason)
		}
	})
	t.Run("deleted branch", func(t *testing.T) {
		res := Validate(validHeaders(), strings.NewReader(pushBody(42, "refs/heads/main", strings.Repeat("0", 40))), validConfig())
		if res.Action != ActionIgnore || res.Reason != "branch_deleted" {
			t.Fatalf("action=%v reason=%q", res.Action, res.Reason)
		}
	})
}

func TestValidateRejectsOversizedAndMalformedBodies(t *testing.T) {
	cfg := validConfig()
	cfg.MaxBodyBytes = 64
	res := Validate(validHeaders(), strings.NewReader(pushBody(42, "refs/heads/main", strings.Repeat("a", 40))), cfg)
	if res.Action != ActionReject || res.Reason != "oversized_body" {
		t.Fatalf("oversized: action=%v reason=%q", res.Action, res.Reason)
	}

	res = Validate(validHeaders(), strings.NewReader("{not json"), validConfig())
	if res.Action != ActionReject || res.Reason != "malformed_body" {
		t.Fatalf("malformed: action=%v reason=%q", res.Action, res.Reason)
	}

	res = Validate(validHeaders(), nil, validConfig())
	if res.Action != ActionReject {
		t.Fatalf("nil body: action=%v reason=%q", res.Action, res.Reason)
	}
}

func TestValidateRejectsInvalidConfig(t *testing.T) {
	commit := strings.Repeat("a", 40)
	cfg := validConfig()
	cfg.ProjectID = 0
	res := Validate(validHeaders(), strings.NewReader(pushBody(42, "refs/heads/main", commit)), cfg)
	if res.Action != ActionReject || res.Reason != "invalid_config" {
		t.Fatalf("action=%v reason=%q", res.Action, res.Reason)
	}
	cfg = validConfig()
	cfg.Branch = ""
	res = Validate(validHeaders(), strings.NewReader(pushBody(42, "refs/heads/main", commit)), cfg)
	if res.Action != ActionReject || res.Reason != "invalid_config" {
		t.Fatalf("action=%v reason=%q", res.Action, res.Reason)
	}
}
