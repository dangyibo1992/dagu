// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

// Package feishu decides whether a Feishu approval card may act on a Dagu
// run, and what became of it when someone pressed one.
//
// A card embeds only a high-entropy opaque reference and the two restricted
// actions. The server binds the reference to the Feishu context it was sent
// in — app, chat, and message — and to the approval it decides:
// workflow, run, attempt, step, and the exact waiting instance. Every
// interaction is verified against that binding, against the current
// SSO account for the Feishu operator, against the user's
// permission at click time, against the card's validity, and against what
// Dagu actually waits on, before anything is decided.
//
// A card decides once. The first action claims its decision record
// atomically; Dagu's own compare-and-swap decision always wins and is never
// overwritten from here; an outcome that never became known is only ever
// re-verified, never sent again; and cards expire and are purged.
//
// The Feishu transport — long connection, card sending and updating,
// callback handling — is built on top of this package, and the Dagu
// adapter behind the interfaces here is the sub-package
// internal/feishu/dagu. Nothing here speaks to Feishu, starts a run, or
// needs an SDK.
package feishu

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"time"
)

// DefaultCardValidity is how long a card stays usable when the
// configuration names no validity.
const DefaultCardValidity = 24 * time.Hour

// referenceEntropy is how many random bytes a card reference carries: 256
// bits, so a reference cannot be guessed, enumerated, or confused.
const referenceEntropy = 32

// Config wires the decision service to its data sources, the Dagu adapter,
// and its store.
type Config struct {
	// Active verifies that the original destination still owns this wait.
	Active func(context.Context, Binding) bool
	// Approvals reports what currently waits for approval in Dagu.
	Approvals Approvals
	// Directory maps Feishu identities to Dagu users by email.
	Directory Directory
	// Permissions answers whether a user may still decide an approval.
	Permissions Permissions
	// Decider applies a decision to Dagu.
	Decider Decider
	// Store persists card bindings and decision records.
	Store Store
	// Now tells the service the time. Nil means the system clock.
	Now func() time.Time
	// CardValidity is how long an issued card stays usable. Zero means
	// DefaultCardValidity.
	CardValidity time.Duration
}

// DecisionService verifies card interactions and decides them once.
type DecisionService struct {
	cfg Config
}

// NewDecisionService builds the service. Every source, the decider, and the
// store are required: with any of them missing there is no safe way to
// decide, so the service refuses to start instead of defaulting open.
func NewDecisionService(cfg Config) (*DecisionService, error) {
	switch {
	case cfg.Approvals == nil:
		return nil, errors.New("feishu decision service needs an approvals source")
	case cfg.Directory == nil:
		return nil, errors.New("feishu decision service needs an identity directory")
	case cfg.Permissions == nil:
		return nil, errors.New("feishu decision service needs a permission source")
	case cfg.Decider == nil:
		return nil, errors.New("feishu decision service needs a Dagu decider")
	case cfg.Store == nil:
		return nil, errors.New("feishu decision service needs a card store")
	}
	return &DecisionService{cfg: cfg}, nil
}

func (s *DecisionService) now() time.Time {
	if s.cfg.Now != nil {
		return s.cfg.Now()
	}
	return time.Now()
}

// newReference makes a card reference: 256 random bits, opaque base64url.
func newReference() (string, error) {
	buf := make([]byte, referenceEntropy)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("generate card reference: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

// Issue binds a fresh card to a waiting instance and returns the card to
// send. When an unexpired card for the waiting instance already exists, it
// returns that card instead, so a restart or a second look never stacks a
// second card on one wait. A validity of zero means Config.CardValidity,
// then DefaultCardValidity. The card is not usable until the store's
// MarkSent records the message it was sent in.
func (s *DecisionService) Issue(ctx context.Context, scope Scope, w WaitingInstance, validity time.Duration) (Card, error) {
	if !scope.complete() {
		return Card{}, errors.New("issue card: the scope needs an app and a recipient")
	}
	if !w.Target.complete() || w.ID == "" {
		return Card{}, errors.New("issue card: the waiting instance needs workflow, run, attempt, step, and an ID")
	}
	now := s.now().UTC()
	existing, err := s.cfg.Store.LatestBinding(ctx, w.ID)
	switch {
	case errors.Is(err, ErrNotFound):
		// No card for this wait yet.
	case err != nil:
		return Card{}, fmt.Errorf("issue card: read the existing card for the wait: %w", err)
	default:
		if existing.Scope == scope && existing.ExpiresAt.After(now) {
			return Card{Reference: existing.Reference}, nil
		}
	}
	if validity <= 0 {
		validity = s.cfg.CardValidity
	}
	if validity <= 0 {
		validity = DefaultCardValidity
	}
	reference, err := newReference()
	if err != nil {
		return Card{}, fmt.Errorf("issue card: %w", err)
	}
	if err := s.cfg.Store.SaveBinding(ctx, Binding{
		Reference: reference,
		Scope:     scope,
		Waiting:   w,
		CreatedAt: now,
		ExpiresAt: now.Add(validity),
	}); err != nil {
		return Card{}, fmt.Errorf("issue card: %w", err)
	}
	return Card{Reference: reference}, nil
}

// Callback is one card interaction the transport hands over. The transport
// has verified that the interaction really comes from Feishu and really
// names these identity fields; the service trusts nothing beyond them.
type Callback struct {
	// Identity is the verified Feishu origin of the interaction.
	Identity Identity
	// Card names the card that was pressed.
	Card Card
	// Action is the button that was pressed.
	Action Action
}

// HandleAction verifies one card interaction and, when everything checks
// out, decides it once. The checks run in a fixed order — the verified
// identity against the card's context, the identity mapping, the live
// permission, the validity, and Dagu's current waiting state — and a
// failure before the decision claims nothing, so a refused click never
// blocks the next one.
//
// A nil error always carries a renderable Result. An error return means the
// action is unresolved: the decision record stays claimed, nothing replays
// it, and only a later verification or reconciliation may settle it.
func (s *DecisionService) HandleAction(ctx context.Context, cb Callback) (Result, error) {
	res := Result{
		Reference: cb.Card.Reference,
		Action:    cb.Action,
		Outcome:   OutcomeUnknown,
		Phase:     PhaseUnknown,
	}
	now := s.now().UTC()

	if !cb.Action.Valid() || cb.Card.Reference == "" || !cb.Identity.complete() {
		return invalid(res, "the interaction is missing a valid action, a card reference, or its verified identity"), nil
	}
	binding, err := s.cfg.Store.Binding(ctx, cb.Card.Reference)
	switch {
	case errors.Is(err, ErrNotFound):
		return invalid(res, "no card matches this reference"), nil
	case err != nil:
		return Result{}, fmt.Errorf("read card binding: %w", err)
	}
	if !binding.matches(cb.Identity) || (s.cfg.Active != nil && !s.cfg.Active(ctx, binding)) {
		return denied(res, "the card does not belong to this app, chat, or message"), nil
	}
	// Resolve the operator before taking a decision claim or a run lock.
	email, err := s.cfg.Directory.Email(ctx, cb.Identity)
	if err != nil {
		return denied(res, "could not verify the Feishu operator email"), nil
	}
	userID, err := s.cfg.Directory.User(ctx, email)
	switch {
	case errors.Is(err, ErrUnbound):
		return denied(res, "no unique active SSO account matches the Feishu operator"), nil
	case err != nil:
		return Result{}, fmt.Errorf("map the Feishu identity: %w", err)
	}
	allowed, err := s.cfg.Permissions.CanDecide(ctx, userID, binding.Waiting.Target)
	if err != nil {
		return Result{}, fmt.Errorf("check the decision permission: %w", err)
	}
	if !allowed {
		return denied(res, "this user may not decide this approval"), nil
	}
	if !now.Before(binding.ExpiresAt) {
		res.Status = StatusExpired
		res.Reason = "the card is past its validity; decide this approval in Dagu"
		return res, nil
	}

	stored, claimed, err := s.cfg.Store.Claim(ctx, Decision{
		Reference: cb.Card.Reference,
		Action:    cb.Action,
		By:        Actor{UserID: userID, OpenID: cb.Identity.OpenID},
		State:     DecisionClaimed,
		Outcome:   OutcomeUnknown,
		Phase:     PhaseUnknown,
		ClaimedAt: now,
	})
	if err != nil {
		return Result{}, fmt.Errorf("claim the decision: %w", err)
	}
	if !claimed {
		// Another action decided the card first. Whatever it recorded
		// wins; this click changes nothing.
		if stored.State == DecisionDecided {
			res.Outcome, res.Phase = stored.Outcome, stored.Phase
			res.Status = StatusDuplicate
			res.Reason = "this card was already decided"
			return res, nil
		}
		return s.reverify(ctx, res, binding)
	}

	// The claim is ours. From here the record stays until the outcome is
	// known, so a crash between claiming and recording can never lead to
	// the decision being sent twice.
	current, err := s.cfg.Approvals.Current(ctx, binding.Waiting.Target)
	switch {
	case errors.Is(err, ErrNotWaiting):
		return s.supersede(ctx, res, now, "nothing waits on this run now; the step was decided elsewhere or the run moved on")
	case err != nil:
		return Result{}, fmt.Errorf("check the waiting state: %w", err)
	}
	if current.Target != binding.Waiting.Target || current.ID != binding.Waiting.ID {
		return s.supersede(ctx, res, now, "this card is for an earlier wait of this step; the run moved on")
	}
	// Recheck the original binding when the guarded handler writes.
	check := func() bool {
		if !s.now().UTC().Before(binding.ExpiresAt) || (s.cfg.Active != nil && !s.cfg.Active(ctx, binding)) {
			return false
		}
		mapped, err := s.cfg.Directory.User(ctx, email)
		return err == nil && mapped == userID
	}
	phase, err := s.cfg.Decider.Decide(context.WithValue(ctx, actionCheckKey{}, check), current, cb.Action, Actor{UserID: userID, OpenID: cb.Identity.OpenID})
	switch {
	case errors.Is(err, ErrAlreadyDecided), errors.Is(err, ErrNotWaiting):
		return s.supersede(ctx, res, now, "This review changed or is no longer available. The card had no effect. Check the run in Dagu.")
	case errors.Is(err, ErrRefused):
		// Nothing reached Dagu: the right to decide went between the
		// checks and the write, or the server forbids it. The card is
		// closed for good, so a retry can never decide twice.
		return s.supersede(ctx, res, now, "Dagu refused this decision and recorded nothing; decide the approval in Dagu")
	case err != nil:
		return Result{}, fmt.Errorf("apply the decision: %w", err)
	}
	if !appliedPhaseValid(cb.Action, phase) {
		return Result{}, fmt.Errorf("apply the decision: the decider reported phase %q", phase)
	}
	outcome := OutcomeApproved
	if cb.Action == ActionReject {
		outcome = OutcomeRejected
	}
	if err := s.cfg.Store.Resolve(ctx, cb.Card.Reference, outcome, phase, s.now().UTC()); err != nil {
		return Result{}, fmt.Errorf("record the decision outcome: %w", err)
	}
	res.Status, res.Outcome, res.Phase = StatusDecided, outcome, phase
	res.Reason = decidedReason(cb.Action, phase)
	return res, nil
}

type actionCheckKey struct{}

// ActionStillAllowed rechecks a transport callback at the write boundary.
func ActionStillAllowed(ctx context.Context) bool {
	check, ok := ctx.Value(actionCheckKey{}).(func() bool)
	return !ok || check()
}

// reverify answers another click on a card whose first action never
// reported a result. It only reads what Dagu waits on now and replays
// nothing: the first decision may or may not have been applied, and only a
// later reconciliation can settle that.
func (s *DecisionService) reverify(ctx context.Context, res Result, b Binding) (Result, error) {
	res.Status = StatusUnknown
	res.Reason = "an earlier action on this card has no recorded result; nothing was sent again"
	current, err := s.cfg.Approvals.Current(ctx, b.Waiting.Target)
	switch {
	case errors.Is(err, ErrNotWaiting):
		res.Reason += " and nothing waits on this run now; check the run in Dagu"
		return res, nil
	case err != nil:
		return Result{}, fmt.Errorf("check the waiting state: %w", err)
	}
	if current.Target == b.Waiting.Target && current.ID == b.Waiting.ID {
		res.Reason += "; the step still waits for approval; check the run in Dagu"
		return res, nil
	}
	res.Reason += "; this run has moved on; check the run in Dagu"
	return res, nil
}

// supersede settles a claimed decision as having had no effect: Dagu's own
// state wins, and the card is only ever recorded as superseded, never
// rewritten onto Dagu.
func (s *DecisionService) supersede(ctx context.Context, res Result, now time.Time, reason string) (Result, error) {
	if err := s.cfg.Store.Resolve(ctx, res.Reference, OutcomeSuperseded, PhaseUnknown, now); err != nil {
		return Result{}, fmt.Errorf("record the superseded outcome: %w", err)
	}
	res.Status, res.Outcome, res.Phase, res.Reason = StatusSuperseded, OutcomeSuperseded, PhaseUnknown, reason
	return res, nil
}

// appliedPhaseValid reports whether a phase the decider returned can be
// recorded for the action. A rejection never resumes the run; an approval
// lands recorded, possibly already queued to resume.
func appliedPhaseValid(a Action, phase Phase) bool {
	switch a {
	case ActionApprove:
		return phase == PhaseDecided || phase == PhaseResuming || phase == PhaseBlocked
	case ActionReject:
		return phase == PhaseDecided
	}
	return false
}

// decidedReason words an applied decision for the person who clicked. It
// separates the decision being recorded from the run already being queued
// to resume.
func decidedReason(a Action, phase Phase) string {
	switch a {
	case ActionApprove:
		if phase == PhaseBlocked {
			return "Approval was recorded. Resume was blocked. Check the run in Dagu."
		}
		if phase == PhaseResuming {
			return "the step was approved and the run is queued to resume"
		}
		return "the step was approved; the run has not been queued to resume yet"
	case ActionReject:
		return "the step was rejected; this run ends here"
	}
	return "the decision was applied"
}

// invalid marks a callback that could not be understood.
func invalid(res Result, reason string) Result {
	res.Status, res.Reason = StatusInvalid, reason
	return res
}

// denied marks an interaction refused before anything was claimed.
func denied(res Result, reason string) Result {
	res.Status, res.Reason = StatusDenied, reason
	return res
}
