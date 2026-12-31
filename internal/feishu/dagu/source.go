// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

// Package dagu adapts Dagu to the Feishu approval integration in
// internal/feishu. It answers what waits for approval, maps a Feishu click
// to the Dagu user with a matching SSO email, applies a decision through the step
// decision handlers the web UI uses, follows the run events to send and
// close cards, and runs the connection for the server.
//
// Nothing here speaks for an administrator: every decision is made as the
// Dagu user matching the Feishu operator, under that user's rights at
// the moment of the write.
package dagu

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"io/fs"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/dagucloud/dagu/v2/internal/audit"
	"github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/dagrun"
	"github.com/dagucloud/dagu/v2/internal/feishu"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	"github.com/dagucloud/dagu/v2/internal/runtime/workspacebundle"
)

// Users reads the stored Dagu users for email matching. The auth
// service implements it.
type Users interface {
	ListUsers(ctx context.Context) ([]*auth.User, error)
}

// Runs reads the latest attempt of a DAG run. The DAG-run repository
// implements it.
type Runs interface {
	FindAttempt(ctx context.Context, ref ir.DAGRunRef) (dagrun.Attempt, error)
}

// Settings returns the Feishu settings in force. An error means the
// integration is off, unconfigured, or invalid, and every Feishu action
// is denied.
type Settings func() (opssettings.FeishuSettings, error)

// LoadSettings reads the settings from the operations store.
func LoadSettings() (opssettings.FeishuSettings, error) { return opssettings.LoadFeishu() }

// Source answers the decision service's questions from Dagu's current
// state and the operations settings: what waits for approval, which Dagu
// user matches the Feishu operator, and whether that user may still
// decide. Every answer is read when it is asked for, so a wait that ended,
// an account that was disabled, or a right that was revoked applies to the
// next click.
type Source struct {
	Project ProjectResolver
	scope   projectKey
	// Routed identities have already passed the binding and live scope checks.
	Routed      bool
	LookupEmail EmailLookup
	AcceptLogin LoginPolicy
	Runs        Runs
	Users       Users
	API         ExecuteChecker
	Settings    Settings
}

// ExecuteChecker reports whether the stored user with the ID may run the
// run a status belongs to, by that user's role in the run's workspace. The
// API implements it.
type ExecuteChecker interface {
	CanExecuteDAGRun(ctx context.Context, status *ir.DAGRunStatus) bool
	TrustedUserContext(ctx context.Context, userID string, source audit.SourceContext) (context.Context, error)
}

// Current returns the waiting instance the target waits on now, or
// feishu.ErrNotWaiting when nothing a card may decide waits there: the run
// does not wait, the step is not an approval a card can carry, or the
// target names an earlier attempt.
func (s *Source) Current(ctx context.Context, target feishu.Target) (feishu.WaitingInstance, error) {
	src, err := s.forTarget(ctx, target)
	if err != nil {
		return feishu.WaitingInstance{}, err
	}
	status, err := src.status(ctx, ir.NewDAGRunRef(target.DAGName, target.RunID))
	if err != nil {
		return feishu.WaitingInstance{}, err
	}
	if status.AttemptID != target.AttemptID || status.Name != target.DAGName || status.DAGRunID != target.RunID {
		return feishu.WaitingInstance{}, feishu.ErrNotWaiting
	}
	for _, w := range waitsIn(status, src.scope) {
		if w.Instance.Target.StepName == target.StepName && w.WebOnly == "" {
			return w.Instance, nil
		}
	}
	return feishu.WaitingInstance{}, feishu.ErrNotWaiting
}

func (s *Source) forTarget(ctx context.Context, t feishu.Target) (*Source, error) {
	if t.ProjectID == "" && t.Project == "" {
		return s, nil
	}
	p, err := s.Project.lookup(ctx, t.Project, t.ProjectID)
	if err != nil {
		return nil, err
	}
	return &Source{API: p.API, Runs: p.Runs, scope: projectKey{t.Project, t.ProjectID}}, nil
}

// LoginPolicy verifies that the provider and policy used at login are still current.
type LoginPolicy func(issuer string, grant auth.OIDCApproval) bool

// EmailLookup reads the operator's email from the app directory.
type EmailLookup func(context.Context, opssettings.FeishuSettings, string) (string, error)

// Email uses only the operator from the authenticated card event.
func (s *Source) Email(ctx context.Context, id feishu.Identity) (string, error) {
	settings, err := s.Settings()
	if err != nil || s.LookupEmail == nil || id.OpenID == "" || id.AppID == "" || id.AppID != settings.AppID || (!s.Routed && id.ChatID != settings.ChatID) {
		return "", feishu.ErrUnbound
	}
	return s.LookupEmail(ctx, settings, id.OpenID)
}

// User rechecks verified login evidence on the click and under the write guard.
// A username is only a display hint, even when it looks like an email address.
func (s *Source) User(ctx context.Context, email string) (string, error) {
	if !auth.ValidOIDCEmail(email) || s.Users == nil || s.AcceptLogin == nil {
		return "", feishu.ErrUnbound
	}
	users, err := s.Users.ListUsers(ctx)
	if err != nil {
		return "", errors.New("cannot read the Dagu user directory")
	}
	now := time.Now().Unix()
	var matched *auth.User
	for _, u := range users {
		if u == nil || !u.IsOIDCUser() || u.OIDCApproval.ExpiresAt <= now || !strings.EqualFold(u.OIDCApproval.Email, email) {
			continue
		}
		if matched != nil {
			return "", feishu.ErrUnbound
		}
		matched = u
	}
	if matched == nil || matched.IsDisabled || matched.ID == "" || matched.OIDCIssuer == "" || matched.OIDCSubject == "" ||
		!s.AcceptLogin(matched.OIDCIssuer, matched.OIDCApproval) {
		return "", feishu.ErrUnbound
	}
	return matched.ID, nil
}

// CanDecide reports whether the user may decide the target now: the
// allowlist still names the workflow and step, the user still exists and
// is active, and the user's role may run the run. A failure to answer
// denies the click.
func (s *Source) CanDecide(ctx context.Context, userID string, target feishu.Target) (bool, error) {
	settings, err := s.Settings()
	_, allowed := settings.ApprovalChat(target.Project, target.ProjectID, target.DAGName, target.StepName)
	if err != nil || !allowed {
		return false, nil
	}
	src, err := s.forTarget(ctx, target)
	if err != nil {
		return false, nil
	}
	status, err := src.status(ctx, ir.NewDAGRunRef(target.DAGName, target.RunID))
	if err != nil {
		return false, nil
	}
	userCtx, err := src.API.TrustedUserContext(ctx, userID, feishuSource)
	if err != nil {
		return false, nil
	}
	return src.API.CanExecuteDAGRun(userCtx, status), nil
}

// status reads the latest attempt status of a run. A run that cannot be
// found is a run nothing waits on; a read that failed for another reason
// is reported, so a caller never settles a card on a storage error.
func (s *Source) status(ctx context.Context, ref ir.DAGRunRef) (*ir.DAGRunStatus, error) {
	attempt, err := s.Runs.FindAttempt(ctx, ref)
	if err != nil {
		if isNoRun(err) {
			return nil, feishu.ErrNotWaiting
		}
		return nil, err
	}
	status, err := attempt.ReadStatus(ctx)
	if err != nil {
		if isNoRun(err) {
			return nil, feishu.ErrNotWaiting
		}
		return nil, err
	}
	if status == nil || status.Name != ref.Name || status.DAGRunID != ref.ID || status.AttemptID != attempt.ID() {
		return nil, feishu.ErrNotWaiting
	}
	return status, nil
}

func isNoRun(err error) bool {
	return errors.Is(err, dagrun.ErrDAGRunIDNotFound) || errors.Is(err, dagrun.ErrNoStatusData) ||
		errors.Is(err, fs.ErrNotExist)
}

// Wait is one step of a run that waits for a person.
type Wait struct {
	// Instance identifies this occurrence of the wait.
	Instance feishu.WaitingInstance
	// Prompt is the approval prompt the workflow's author wrote.
	Prompt string
	// WebOnly says why a card cannot decide this wait, so it must be
	// decided in the web UI. Empty when a card may decide it.
	WebOnly string
}

// Reasons a wait goes to the web UI. They name the kind of wait and
// nothing about the run beyond what the card already shows.
const (
	webOnlyInput     = "This approval needs input that a card cannot carry. Approve it in the Dagu web UI."
	webOnlyHumanTask = "This step is a human task, which a card cannot complete. Complete it in the Dagu web UI."
	webOnlyChat      = "This step still has its chat open. End the chat and decide it in the Dagu web UI."
)

// Waits returns the steps of the run that wait for a person now, each with
// the waiting instance a card decides. A run that does not wait has none;
// a run that cannot be read is an error.
func (s *Source) Waits(ctx context.Context, ref ir.DAGRunRef) (*ir.DAGRunStatus, []Wait, error) {
	status, err := s.status(ctx, ref)
	if err != nil {
		if errors.Is(err, feishu.ErrNotWaiting) {
			return nil, nil, nil
		}
		return nil, nil, err
	}
	out := waitsIn(status, s.scope)
	if len(out) > 0 && (status.WaitingBundle != nil || status.WorkerID != "") {
		attempt, err := s.Runs.FindAttempt(ctx, ref)
		if err != nil {
			return nil, nil, err
		}
		switch workspacebundle.ReviewState(ctx, attempt, status) {
		case workspacebundle.ReviewNone, workspacebundle.ReviewVerified:
		default:
			for i := range out {
				out[i].WebOnly = "The reviewed files cannot be verified. Restore the snapshot or start a new run for review in Dagu."
			}
		}
	}
	return status, out, nil
}

func waits(status *ir.DAGRunStatus) []Wait { return waitsIn(status, projectKey{}) }

// waitsIn lists the steps of status that wait for a person. Only a root run
// that waits has them: an approval inside a nested workflow is not a card's
// to decide, and is not listed.
func waitsIn(status *ir.DAGRunStatus, scope projectKey) []Wait {
	if status == nil || status.Status != ir.Waiting || (!status.Root.Zero() && status.Root != status.DAGRun()) || !status.Parent.Zero() {
		return nil
	}
	var out []Wait
	for _, node := range status.Nodes {
		if node == nil || node.Status != ir.NodeWaiting {
			continue
		}
		prompt, reason := approvalPrompt(node), ""
		switch {
		case node.Step.HumanTask != nil:
			prompt, reason = node.Step.HumanTask.Prompt, webOnlyHumanTask
		case node.Step.Approval == nil:
			continue
		case !feishu.PromptFits(prompt):
			prompt, reason = "", "The full approval terms do not fit this card. Review them in Dagu."
		case dagrun.ChatWaiting(node):
			reason = webOnlyChat
		case len(node.Step.Approval.Required) > 0:
			reason = webOnlyInput
		}
		out = append(out, newWait(status, node, scope, prompt, reason))
	}
	return out
}

var (
	credentialURL = regexp.MustCompile(`(?i)(?:https?|ssh|git)://(?:[^\s/]+@|[^\s]*[?#][^\s]*=)`)
	gitID         = regexp.MustCompile(`^([0-9a-f]{40}|[0-9a-f]{64})$`)
	profileLabel  = regexp.MustCompile(`^[A-Za-z0-9_.-]{1,128}$`)
	definitionID  = regexp.MustCompile(`^sha256:[a-f0-9]{64}$`)
)

func newWait(status *ir.DAGRunStatus, node *ir.Node, scope projectKey, prompt, webOnly string) Wait {
	if credentialURL.MatchString(prompt) {
		prompt = ""
		webOnly = "Review these terms in Dagu. A private link cannot be shown in chat."
	}
	target := feishu.Target{
		Project: scope.name, ProjectID: scope.id, DAGName: status.Name,
		RunID: status.DAGRunID, AttemptID: status.AttemptID, StepName: node.Step.Name,
	}
	digest := workspacebundle.ReviewDigest(status)
	var bundlePath string
	if digest != "" {
		path := status.WaitingBundle.DAGPath
		if clean, err := workspacebundle.NormalizeRelativePath(path); err == nil && clean == path && !credentialURL.MatchString(path) {
			bundlePath = path
		}
	}
	return Wait{
		Instance: feishu.WaitingInstance{
			Target:         target,
			ID:             waitingIDFor(status, node, target),
			Iteration:      node.ApprovalIteration,
			BundleDigest:   digest,
			BundlePath:     bundlePath,
			DefinitionHash: definitionID.FindString(status.DefinitionHash),
			GitCommit:      gitID.FindString(status.GitCommit),
			Profile:        profileLabel.FindString(status.ProfileName),
		},
		Prompt:  prompt,
		WebOnly: webOnly,
	}
}

// approvalPrompt is the prompt the workflow's author wrote for a step's
// wait, or empty when the step has none.
func approvalPrompt(node *ir.Node) string {
	switch {
	case node.Step.Approval != nil:
		return node.Step.Approval.Prompt
	case node.Step.HumanTask != nil:
		return node.Step.HumanTask.Prompt
	}
	return ""
}

// waitingID identifies one occurrence of a step's wait: the run, the
// attempt, the step, and how far the step has come. A push-back, a new
// attempt, or a new run makes a new ID, so a card for one wait never
// decides the next.
func waitingID(status *ir.DAGRunStatus, node *ir.Node) string {
	return waitingIDFor(status, node, feishu.Target{})
}

func waitingIDFor(status *ir.DAGRunStatus, node *ir.Node, target feishu.Target) string {
	h := sha256.New()
	var size [4]byte
	parts := []string{
		status.Name, status.DAGRunID, status.AttemptID,
		node.Step.ID, node.Step.Name, node.StartedAt,
		strconv.Itoa(node.RetryCount), strconv.Itoa(node.DoneCount), strconv.Itoa(node.ApprovalIteration),
	}
	// Keep the historical ID only for unversioned, unbundled default runs.
	// Project IDs and reviewed bytes are always part of new identities.
	if target.ProjectID != "" || status.WaitingBundle != nil || status.DefinitionHash != "" || status.GitCommit != "" {
		parts = append(parts, target.Project, target.ProjectID, status.DefinitionHash, status.GitCommit, status.ProfileName)
		if b := status.WaitingBundle; b != nil {
			parts = append(parts, b.Digest, b.DAGPath)
		}
	}
	for _, part := range parts {
		binary.BigEndian.PutUint32(size[:], uint32(len(part)))
		h.Write(size[:])
		h.Write([]byte(part))
	}
	return hex.EncodeToString(h.Sum(nil))
}
