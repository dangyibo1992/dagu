// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package feishu

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"unicode"
)

// defaultCardTitle is the title a card carries when the configuration names
// none.
const defaultCardTitle = "Dagu approval"

// Limits on what one card may carry. They keep a misconfigured display from
// turning a card into a page of logs; content beyond a limit is cut, never
// wrapped somewhere else.
const (
	maxCardTitle   = 120
	maxCardLine    = 200
	maxCardPrompt  = 500
	maxCardButton  = 40
	maxCardConfirm = 300
	maxCardURL     = 500
	maxCardDetails = 10
)

// CardDisplay is everything a card shows. Every field comes from the
// operations settings an administrator maintains, and nothing else is
// rendered: no raw log, command, environment variable, secret, or step
// output belongs here, because a card in a chat is readable by everyone in
// it and outlives the run.
type CardDisplay struct {
	// Title is the card's heading. Empty means defaultCardTitle.
	Title string
	// Workflow and Step name what waits for approval.
	Workflow string
	Step     string
	// Prompt is the approval prompt the administrator wrote.
	Prompt string
	// RunURL links to the run in Dagu. Only an http or https URL is
	// rendered; anything else is left out.
	RunURL string
	// Details are the extra lines the administrator allows the card to
	// show, such as the charge warning, the specification, and the amount
	// a payment step commits. They render as plain text, one line each.
	Details []string
	// ApproveLabel and RejectLabel name the buttons. Empty means
	// "Approve" and "Reject".
	ApproveLabel string
	RejectLabel  string
	// ApproveConfirm and RejectConfirm are the texts the buttons' second
	// step shows before an action is sent. The administrator keeps the
	// charge warning in ApproveConfirm when the step spends money. Empty
	// means the default texts below.
	ApproveConfirm string
	RejectConfirm  string
}

// default confirmations a button asks before its action is sent.
const (
	defaultApproveConfirm = "Record this approval in Dagu and resume the run? This applies once."
	defaultRejectConfirm  = "Reject this approval? A new run may ask again at once."
)

func (d CardDisplay) title() string {
	if t := sanitized(d.Title, maxCardTitle); t != "" {
		return t
	}
	return defaultCardTitle
}

func (d CardDisplay) workflow() string { return sanitized(d.Workflow, maxCardLine) }

func (d CardDisplay) step() string { return sanitized(d.Step, maxCardLine) }

func (d CardDisplay) prompt() string { return sanitized(d.Prompt, maxCardPrompt) }

func (d CardDisplay) runURL() string {
	u := strings.TrimSpace(d.RunURL)
	if len(u) > maxCardURL || !isHTTPURL(u) {
		return ""
	}
	return u
}

// details returns the lines a card may show: sanitized, at most
// maxCardDetails of them.
func (d CardDisplay) details() []string {
	lines := make([]string, 0, len(d.Details))
	for _, line := range d.Details {
		if s := sanitized(line, maxCardLine); s != "" {
			lines = append(lines, s)
		}
		if len(lines) == maxCardDetails {
			break
		}
	}
	return lines
}

func (d CardDisplay) label(a Action) string {
	var s string
	switch a {
	case ActionApprove:
		s = d.ApproveLabel
	case ActionReject:
		s = d.RejectLabel
	default:
		return ""
	}
	if s = sanitized(s, maxCardButton); s != "" {
		return s
	}
	switch a {
	case ActionApprove:
		return "Approve"
	case ActionReject:
		return "Reject"
	default:
		return ""
	}
}

func (d CardDisplay) confirmText(a Action) string {
	var s string
	switch a {
	case ActionApprove:
		s = d.ApproveConfirm
	case ActionReject:
		s = d.RejectConfirm
	default:
		return ""
	}
	if s = sanitized(s, maxCardConfirm); s != "" {
		return s
	}
	switch a {
	case ActionApprove:
		return defaultApproveConfirm
	case ActionReject:
		return defaultRejectConfirm
	default:
		return ""
	}
}

// isHTTPURL reports whether u is an http or https URL, the only kinds a
// card may link to.
func isHTTPURL(u string) bool {
	parsed, err := url.Parse(u)
	return err == nil && (parsed.Scheme == "http" || parsed.Scheme == "https") && parsed.Host != "" && parsed.User == nil
}

// sanitized keeps the printable part of s: control characters go, blanks
// collapse, the result is trimmed and capped at limit runes. Nothing else is
// changed, so a card shows the administrator's words, not ours.
func sanitized(s string, limit int) string {
	var b strings.Builder
	space := true
	for _, r := range strings.TrimSpace(s) {
		switch {
		case unicode.IsControl(r), unicode.IsSpace(r):
			if !space {
				b.WriteByte(' ')
				space = true
			}
		default:
			b.WriteRune(r)
			space = false
		}
	}
	out := strings.TrimSpace(b.String())
	runes := []rune(out)
	if len(runes) <= limit {
		return out
	}
	return strings.TrimSpace(string(runes[:limit])) + "…"
}

// cardText is a plain text fragment. Card content renders as plain text
// because a card is read by everyone in the chat: plain text shows the
// administrator's words as they are and interprets nothing.
func cardText(content string) map[string]any {
	return map[string]any{"tag": "plain_text", "content": content}
}

// button builds one card button. Its value carries only the opaque card
// reference and the restricted action: everything that decides what the
// action does lives in the server-side binding, never in the card.
func button(reference string, a Action, d CardDisplay) map[string]any {
	buttonType := "primary"
	if a == ActionReject {
		buttonType = "danger"
	}
	return map[string]any{
		"tag":   "button",
		"text":  cardText(d.label(a)),
		"type":  buttonType,
		"value": map[string]any{"reference": reference, "action": string(a)},
		// The second step before an action is sent: the click asks, the
		// confirmation sends.
		"confirm": map[string]any{
			"title": cardText(d.label(a) + "?"),
			"text":  cardText(d.confirmText(a)),
		},
	}
}

// runLink is the element that opens the run in Dagu, when the display names
// a safe URL.
func runLink(d CardDisplay) map[string]any {
	u := d.runURL()
	if u == "" {
		return nil
	}
	return map[string]any{
		"tag": "div",
		"text": map[string]any{
			"tag":     "lark_md",
			"content": fmt.Sprintf("[Open the run in Dagu](%s)", u),
		},
	}
}

// describeElements is what a card says about the approval itself: the
// workflow and step, the prompt, and the lines the administrator allows.
func describeElements(d CardDisplay) []map[string]any {
	elements := []map[string]any{
		{
			"tag": "div",
			"fields": []map[string]any{
				{"is_short": true, "text": cardText("Workflow: " + d.workflow())},
				{"is_short": true, "text": cardText("Step: " + d.step())},
			},
		},
	}
	if p := d.prompt(); p != "" {
		elements = append(elements, map[string]any{"tag": "div", "text": cardText(p)})
	}
	for _, line := range d.details() {
		elements = append(elements, map[string]any{"tag": "div", "text": cardText(line)})
	}
	return elements
}

// approvalElements is the body of a card that still waits: what the approval
// is, what the administrator lets it show, and the two buttons.
func approvalElements(reference string, d CardDisplay) []map[string]any {
	elements := describeElements(d)
	if link := runLink(d); link != nil {
		elements = append(elements, link)
	}
	elements = append(elements, map[string]any{"tag": "hr"})
	elements = append(elements, map[string]any{
		"tag":     "action",
		"actions": []map[string]any{button(reference, ActionApprove, d), button(reference, ActionReject, d)},
	})
	elements = append(elements, map[string]any{
		"tag":      "note",
		"elements": []map[string]any{cardText("This card decides once; the recorded result cannot be changed here.")},
	})
	return elements
}

// approvalCardJSON renders the interactive card for one waiting approval.
// The card carries the opaque reference and nothing about the workflow, run,
// or step beyond what the display names.
func approvalCardJSON(reference string, d CardDisplay) (string, error) {
	if reference == "" {
		return "", errors.New("build the approval card: the card reference must not be empty")
	}
	card := map[string]any{
		"config": map[string]any{"wide_screen_mode": true},
		"header": map[string]any{
			"template": "blue",
			"title":    cardText(d.title()),
		},
		"elements": approvalElements(reference, d),
	}
	buf, err := json.Marshal(card)
	if err != nil {
		return "", fmt.Errorf("build the approval card: %w", err)
	}
	return string(buf), nil
}

// webDecisionTitle heads a card whose approval a card cannot decide.
const webDecisionTitle = "Decide in Dagu"

// webDecisionCardJSON renders the card for an approval that must be decided
// in the web UI, such as one that needs input a button cannot carry. It
// says what waits and why it goes to the web UI, and carries no buttons, so
// nothing can be decided from it. The reference is still bound to the wait,
// so one wait gets one card and the card is closed when the wait ends.
func webDecisionCardJSON(d CardDisplay, reason string) (string, error) {
	if reason = sanitized(reason, maxCardPrompt); reason == "" {
		reason = "This approval must be decided in the Dagu web UI."
	}
	elements := describeElements(d)
	elements = append(elements, map[string]any{"tag": "div", "text": cardText(reason)})
	if link := runLink(d); link != nil {
		elements = append(elements, link)
	}
	elements = append(elements, map[string]any{
		"tag":      "note",
		"elements": []map[string]any{cardText("This approval cannot be decided from Feishu.")},
	})
	card := map[string]any{
		"config": map[string]any{"wide_screen_mode": true},
		"header": map[string]any{
			"template": "blue",
			"title":    cardText(webDecisionTitle),
		},
		"elements": elements,
	}
	buf, err := json.Marshal(card)
	if err != nil {
		return "", fmt.Errorf("build the web decision card: %w", err)
	}
	return string(buf), nil
}

// resultTemplate picks the header colour a result shows in.
func resultTemplate(res Result) string {
	switch res.Status {
	case StatusDecided, StatusDuplicate:
		return outcomeTemplate(res.Outcome)
	case StatusSuperseded:
		return "orange"
	case StatusExpired, StatusUnknown, StatusDenied, StatusInvalid:
		return "grey"
	}
	return "grey"
}

func outcomeTemplate(o Outcome) string {
	switch o {
	case OutcomeApproved:
		return "green"
	case OutcomeRejected:
		return "red"
	case OutcomeSuperseded:
		return "orange"
	case OutcomeUnknown:
		return "grey"
	}
	return "grey"
}

// resultTitle words what the card now stands for.
func resultTitle(res Result) string {
	switch res.Status {
	case StatusDecided, StatusDuplicate:
		return outcomeTitle(res.Outcome)
	case StatusSuperseded:
		return "Had no effect"
	case StatusExpired:
		return "Expired"
	case StatusUnknown:
		return "Result unknown"
	case StatusDenied, StatusInvalid:
		return "Not decided here"
	}
	return "Not decided here"
}

func outcomeTitle(o Outcome) string {
	switch o {
	case OutcomeApproved:
		return "Approved"
	case OutcomeRejected:
		return "Rejected"
	case OutcomeSuperseded:
		return "Had no effect"
	case OutcomeUnknown:
		return "Result unknown"
	}
	return "Result unknown"
}

// phaseText words how far the run got after the decision, so a person can
// tell the recorded decision from the run already resuming from the run
// finished.
func phaseText(p Phase) string {
	switch p {
	case PhaseBlocked:
		return "Resume was blocked. Check the reviewed files and run state in Dagu."
	case PhaseRunning:
		return "Execution has resumed."
	case PhaseResuming:
		return "The run is queued to resume."
	case PhaseDecided:
		return "The decision is recorded; resuming the run has not been queued yet."
	case PhaseSucceeded:
		return "The run finished successfully."
	case PhaseFailed:
		return "The run failed."
	default:
		return ""
	}
}

// resultElements is the body of a card whose question is answered: the
// workflow and step it was about, what became of the click, and the run
// link. It carries no buttons, so a decided card cannot decide again.
func resultElements(d CardDisplay, res Result) []map[string]any {
	elements := []map[string]any{}
	if d.workflow() != "" || d.step() != "" {
		elements = append(elements, map[string]any{
			"tag": "div",
			"fields": []map[string]any{
				{"is_short": true, "text": cardText("Workflow: " + d.workflow())},
				{"is_short": true, "text": cardText("Step: " + d.step())},
			},
		})
	}
	for _, line := range d.details() {
		elements = append(elements, map[string]any{"tag": "div", "text": cardText(line)})
	}
	reason := res.Reason
	if reason == "" {
		reason = "The approval was handled elsewhere."
	}
	text := sanitized(reason, maxCardPrompt)
	if phase := phaseText(res.Phase); phase != "" {
		text += " " + phase
	}
	elements = append(elements, map[string]any{"tag": "div", "text": cardText(text)})
	if link := runLink(d); link != nil {
		elements = append(elements, link)
	}
	return elements
}

// resultCardJSON renders the card as it looks after one interaction: what
// became of the decision, with the buttons gone.
func resultCardJSON(d CardDisplay, res Result) (string, error) {
	card := map[string]any{
		"config": map[string]any{"wide_screen_mode": true},
		"header": map[string]any{
			"template": resultTemplate(res),
			"title":    cardText(resultTitle(res)),
		},
		"elements": resultElements(d, res),
	}
	buf, err := json.Marshal(card)
	if err != nil {
		return "", fmt.Errorf("build the result card: %w", err)
	}
	return string(buf), nil
}

// PromptFits prevents approving a charge when part of its terms would be hidden.
func PromptFits(text string) bool { return len([]rune(text)) <= maxCardPrompt }
