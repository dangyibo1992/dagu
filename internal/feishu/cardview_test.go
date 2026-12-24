// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package feishu

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// approvalCardOf builds the approval card and returns its header and
// elements as generic maps, so tests can assert on what a card carries
// without parsing strings.
func approvalCardOf(t *testing.T, reference string, d CardDisplay) (map[string]any, []map[string]any) {
	t.Helper()
	card, err := approvalCardJSON(reference, d)
	require.NoError(t, err)
	var parsed struct {
		Header   map[string]any   `json:"header"`
		Elements []map[string]any `json:"elements"`
	}
	require.NoError(t, json.Unmarshal([]byte(card), &parsed))
	return parsed.Header, parsed.Elements
}

// resultCardOf builds the result card the same way.
func resultCardOf(t *testing.T, d CardDisplay, res Result) (map[string]any, []map[string]any) {
	t.Helper()
	card, err := resultCardJSON(d, res)
	require.NoError(t, err)
	var parsed struct {
		Header   map[string]any   `json:"header"`
		Elements []map[string]any `json:"elements"`
	}
	require.NoError(t, json.Unmarshal([]byte(card), &parsed))
	return parsed.Header, parsed.Elements
}

// actionElements returns the card's action elements and their buttons.
func actionElements(t *testing.T, elements []map[string]any) ([]map[string]any, []map[string]any) {
	t.Helper()
	var actions, buttons []map[string]any
	for _, el := range elements {
		if el["tag"] != "action" {
			continue
		}
		actions = append(actions, el)
		for _, b := range el["actions"].([]any) {
			buttons = append(buttons, b.(map[string]any))
		}
	}
	return actions, buttons
}

// renderElements re-encodes elements for substring checks.
func renderElements(t *testing.T, elements []map[string]any) string {
	t.Helper()
	buf, err := json.Marshal(elements)
	require.NoError(t, err)
	return string(buf)
}

func TestApprovalCardCarriesOnlyTheReferenceAndTwoActions(t *testing.T) {
	const reference = "ref-opaque"
	d := CardDisplay{
		Title:    "Dagu approval",
		Workflow: "payment",
		Step:     "charge",
		Prompt:   "The payment step waits for approval.",
		RunURL:   "https://dagu.local/runs/run-1",
		Details:  []string{"Charge warning: this approves a real charge.", "Amount: 12.00 CNY"},
	}
	_, elements := approvalCardOf(t, reference, d)

	actions, buttons := actionElements(t, elements)
	require.Len(t, actions, 1)
	require.Len(t, buttons, 2)

	// The buttons carry the opaque reference and the action, and nothing
	// else: everything that decides what a click does lives server-side.
	var seen []Action
	for _, b := range buttons {
		value, ok := b["value"].(map[string]any)
		require.True(t, ok)
		require.Len(t, value, 2)
		assert.Equal(t, reference, value["reference"])
		action := Action(value["action"].(string))
		assert.True(t, action.Valid())
		seen = append(seen, action)

		// Every button asks before it sends: the second step that makes a
		// click deliberate.
		confirm, ok := b["confirm"].(map[string]any)
		require.True(t, ok)
		assert.NotEmpty(t, confirm["title"].(map[string]any)["content"])
		assert.NotEmpty(t, confirm["text"].(map[string]any)["content"])
	}
	assert.ElementsMatch(t, []Action{ActionApprove, ActionReject}, seen)
}

// textFragmentsOf walks a card's elements and returns every text fragment
// with the tag that renders it.
func textFragmentsOf(t *testing.T, elements []map[string]any) []map[string]any {
	t.Helper()
	var texts []map[string]any
	var walk func(el map[string]any)
	walk = func(el map[string]any) {
		if text, ok := el["text"].(map[string]any); ok {
			texts = append(texts, text)
		}
		if fields, ok := el["fields"].([]any); ok {
			for _, f := range fields {
				walk(f.(map[string]any))
			}
		}
		if inner, ok := el["elements"].([]any); ok {
			for _, f := range inner {
				walk(f.(map[string]any))
			}
		}
	}
	for _, el := range elements {
		walk(el)
	}
	return texts
}

func TestApprovalCardRendersTheAllowedContentAsPlainText(t *testing.T) {
	d := CardDisplay{
		Workflow: "payment",
		Step:     "charge",
		Prompt:   "Approve the charge?",
		Details:  []string{"Amount: 12.00 CNY"},
		RunURL:   "https://dagu.local/runs/run-1",
	}
	_, elements := approvalCardOf(t, "ref", d)

	// Everything the administrator allowed shows as plain text: a card is
	// read by the whole chat, and plain text interprets nothing. The one
	// exception is the run link, which the transport renders itself.
	var plain, all []string
	for _, text := range textFragmentsOf(t, elements) {
		content := text["content"].(string)
		all = append(all, content)
		if text["tag"] == "plain_text" {
			plain = append(plain, content)
		}
	}
	joined := strings.Join(all, "\n")
	assert.Contains(t, joined, "payment")
	assert.Contains(t, joined, "charge")
	assert.Contains(t, joined, "Approve the charge?")
	assert.Contains(t, joined, "Amount: 12.00 CNY")
	assert.Contains(t, joined, "[Open the run in Dagu](https://dagu.local/runs/run-1)")

	// The URL itself is linked, never shown as text.
	assert.NotContains(t, strings.Join(plain, "\n"), "run-1")
	assert.Len(t, plain, len(all)-1, "only the run link renders as markdown")
}

func TestApprovalCardDropsAnUnsafeRunURL(t *testing.T) {
	for _, u := range []string{"javascript:alert(1)", "file:///etc/passwd", "not a url", "http://", ""} {
		d := CardDisplay{Workflow: "payment", Step: "charge", RunURL: u}
		_, elements := approvalCardOf(t, "ref", d)
		assert.NotContains(t, renderElements(t, elements), "Open the run in Dagu", u)
	}
}

func TestApprovalCardSanitizesWhatItShows(t *testing.T) {
	d := CardDisplay{
		Title:          "title\x1b[0m with\x00control\nchars",
		Workflow:       "  workflow\nname\t  ",
		Step:           strings.Repeat("step", 100),
		Prompt:         "a\r\nprompt\x07",
		ApproveLabel:   "ok",
		RejectLabel:    "no",
		RunURL:         "https://dagu.local/runs/run-1",
		ApproveConfirm: strings.Repeat("warn", 100),
	}
	_, elements := approvalCardOf(t, "ref", d)
	rendered := renderElements(t, elements)

	assert.NotContains(t, rendered, "\x1b")
	assert.NotContains(t, rendered, "\x00")
	assert.NotContains(t, rendered, "\n")
	assert.NotContains(t, rendered, "\r")
	assert.NotContains(t, rendered, "\x07")
	assert.Contains(t, rendered, "workflow name")
	assert.Contains(t, rendered, "a prompt")

	// Long values are cut, never wrapped somewhere else.
	assert.NotContains(t, rendered, strings.Repeat("step", 100))
	assert.NotContains(t, rendered, strings.Repeat("warn", 100))
}

func TestResultCardShowsTheOutcomeWithoutButtons(t *testing.T) {
	d := CardDisplay{Workflow: "payment", Step: "charge", RunURL: "https://dagu.local/runs/run-1"}
	for _, tc := range []struct {
		res      Result
		template string
		title    string
	}{
		{Result{Status: StatusDecided, Outcome: OutcomeApproved, Phase: PhaseResuming, Reason: "the step was approved and the run is queued to resume"}, "green", "Approved"},
		{Result{Status: StatusDecided, Outcome: OutcomeRejected, Phase: PhaseDecided, Reason: "the step was rejected; this run ends here"}, "red", "Rejected"},
		{Result{Status: StatusDuplicate, Outcome: OutcomeApproved, Phase: PhaseSucceeded, Reason: "this card was already decided"}, "green", "Approved"},
		{Result{Status: StatusSuperseded, Outcome: OutcomeSuperseded, Phase: PhaseUnknown, Reason: "nothing waits on this run now"}, "orange", "Had no effect"},
		{Result{Status: StatusExpired, Outcome: OutcomeUnknown, Phase: PhaseUnknown, Reason: "the card is past its validity"}, "grey", "Expired"},
	} {
		header, elements := resultCardOf(t, d, tc.res)

		assert.Equal(t, tc.template, header["template"], tc.title)
		assert.Equal(t, tc.title, header["title"].(map[string]any)["content"])

		_, buttons := actionElements(t, elements)
		assert.Empty(t, buttons, "a decided card decides no more")

		rendered := renderElements(t, elements)
		assert.Contains(t, rendered, tc.res.Reason)
		assert.Contains(t, rendered, "Open the run in Dagu")
	}
}

func TestResultCardWordsThePhase(t *testing.T) {
	d := CardDisplay{Workflow: "payment", Step: "charge"}
	res := Result{Status: StatusDecided, Outcome: OutcomeApproved, Phase: PhaseResuming, Reason: "decided"}
	card, err := resultCardJSON(d, res)
	require.NoError(t, err)
	assert.Contains(t, card, "queued to resume")

	res.Phase = PhaseFailed
	card, err = resultCardJSON(d, res)
	require.NoError(t, err)
	assert.Contains(t, card, "The run failed.")
}

func TestSanitizedCollapsesAndCaps(t *testing.T) {
	assert.Empty(t, sanitized("   \t\n ", 10))
	assert.Equal(t, "a b", sanitized("  a\t\nb  ", 10))
	assert.Empty(t, sanitized("\x00\x01\x02", 10))
	assert.Equal(t, strings.Repeat("x", 10)+"…", sanitized(strings.Repeat("x", 50), 10))
}

func TestSentMessageTracksWhatWasSent(t *testing.T) {
	ctx := context.Background()
	store, err := NewFileStore(t.TempDir() + "/cards.json")
	require.NoError(t, err)

	// An unknown reference and an unsent card both read as never sent.
	_, err = store.SentMessage(ctx, "no-such-card")
	assert.ErrorIs(t, err, ErrNotFound)
	require.NoError(t, store.SaveBinding(ctx, Binding{
		Reference: "ref-1",
		Scope:     Scope{TenantKey: "t", AppID: "a", ChatID: "c"},
		Waiting: WaitingInstance{
			Target: Target{DAGName: "d", RunID: "r", AttemptID: "at", StepName: "s"},
			ID:     "w",
		},
		CreatedAt: testStart,
		ExpiresAt: testStart.Add(time.Hour),
	}))
	_, err = store.SentMessage(ctx, "ref-1")
	assert.ErrorIs(t, err, ErrNotFound)

	require.NoError(t, store.MarkSent(ctx, "ref-1", "om-1"))
	messageID, err := store.SentMessage(ctx, "ref-1")
	require.NoError(t, err)
	assert.Equal(t, "om-1", messageID)
}
