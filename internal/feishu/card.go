// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package feishu

import "time"

// Action is one of the restricted actions a card accepts. A card carries no
// other action and no other parameter: everything that decides what the
// action does lives server-side in the card's binding.
type Action string

const (
	// ActionApprove approves the waiting step.
	ActionApprove Action = "approve"
	// ActionReject rejects the waiting step. A rejection applies to this
	// approval only; a new run may ask again at once.
	ActionReject Action = "reject"
)

// Valid reports whether a is one of the actions a card accepts.
func (a Action) Valid() bool {
	switch a {
	case ActionApprove, ActionReject:
		return true
	default:
		return false
	}
}

// Card is everything a Feishu card carries about an approval: one opaque
// reference. The buttons pass the reference and the pressed action, and
// nothing else.
type Card struct {
	// Reference is a high-entropy random token. It says nothing about the
	// workflow, run, or step, and means something only to the server that
	// issued it.
	Reference string `json:"reference"`
}

// Target pins one approval gate inside one Dagu run: the workflow, the run,
// the attempt, and the step.
type Target struct {
	Project   string `json:"project,omitempty"`
	ProjectID string `json:"projectId,omitempty"`
	DAGName   string `json:"dagName"`
	RunID     string `json:"runId"`
	AttemptID string `json:"attemptId"`
	StepName  string `json:"stepName"`
}

// complete reports whether the target names every coordinate.
func (t Target) complete() bool {
	return (t.Project == "") == (t.ProjectID == "") && t.DAGName != "" && t.RunID != "" && t.AttemptID != "" && t.StepName != ""
}

// WaitingInstance is one occurrence of a step waiting for approval. A later
// wait of the same step — a push-back, a new attempt, a new run — is a new
// waiting instance with its own ID, so a card for one wait can never decide
// another.
type WaitingInstance struct {
	// These fields are recovered from the stored binding, never a callback.
	Iteration      int    `json:"iteration,omitempty"`
	BundleDigest   string `json:"bundleDigest,omitempty"`
	BundlePath     string `json:"bundlePath,omitempty"`
	DefinitionHash string `json:"definitionHash,omitempty"`
	GitCommit      string `json:"gitCommit,omitempty"`
	Profile        string `json:"profile,omitempty"`
	// Target is the approval gate that waits.
	Target Target `json:"target"`
	// ID identifies this occurrence of the wait. The source that reports
	// waits assigns it; the service treats it as opaque, and it must not
	// repeat for a later wait of the same step.
	ID string `json:"id"`
}

// Scope is the Feishu context a card belongs to: the tenant, the app, and
// the chat it was issued for.
type Scope struct {
	// Empty platform and route retain compatibility with legacy Feishu groups.
	Platform  string `json:"platform,omitempty"`
	RouteID   string `json:"routeID,omitempty"`
	OpenID    string `json:"openID,omitempty"`
	TenantKey string `json:"tenantKey"`
	AppID     string `json:"appId"`
	ChatID    string `json:"chatId"`
}

// complete reports whether the scope names the tenant, app, and chat a card
// must be bound to before it is sent.
func (s Scope) complete() bool {
	return s.TenantKey != "" && s.AppID != "" && ((s.ChatID != "") != (s.OpenID != ""))
}

// Identity is the verified Feishu origin of one card interaction. The
// transport establishes every field from the signed callback; nothing here
// may be inferred from a name, an e-mail address, or chat membership.
type Identity struct {
	TenantKey string
	AppID     string
	OpenID    string
	ChatID    string
	MessageID string
}

// complete reports whether the interaction carries every verified field the
// checks need.
func (i Identity) complete() bool {
	return i.TenantKey != "" && i.AppID != "" && i.OpenID != "" && i.ChatID != "" && i.MessageID != ""
}

// Binding is the server-side state one card stands for. The card itself
// shows only the reference; the binding holds the Feishu context the card
// was sent in, the approval it decides, and how long it stays valid.
type Binding struct {
	// Reference is the opaque token the card embeds.
	Reference string `json:"reference"`
	// Scope is the tenant, app, and chat the card was issued for.
	Scope Scope `json:"scope"`
	// MessageID is the message the card was sent in, recorded once by the
	// store's MarkSent. While it is empty the card is not usable: no card
	// was confirmed sent, so no interaction can match.
	MessageID string `json:"messageId,omitempty"`
	// Waiting is the waiting instance the card decides.
	Waiting WaitingInstance `json:"waiting"`
	// CreatedAt and ExpiresAt bound the card's validity.
	CreatedAt time.Time `json:"createdAt"`
	ExpiresAt time.Time `json:"expiresAt"`
}

// matches reports whether an interaction's verified identity is the one the
// card was bound to. Any difference — another tenant, app, chat, or message
// — denies the card, so a reference copied out of one context cannot be
// used in another.
func (b Binding) matches(id Identity) bool {
	return b.MessageID != "" &&
		b.Scope.TenantKey == id.TenantKey &&
		b.Scope.AppID == id.AppID &&
		((b.Scope.OpenID == "" && b.Scope.ChatID == id.ChatID) || (b.Scope.OpenID != "" && b.Scope.OpenID == id.OpenID)) &&
		b.MessageID == id.MessageID
}

// DefaultScope identifies the group used before channel routing was configured.
func DefaultScope(app, tenant, chat, platform string) Scope {
	if platform == "feishu" {
		platform = ""
	}
	return Scope{AppID: app, TenantKey: tenant, ChatID: chat, Platform: platform}
}
