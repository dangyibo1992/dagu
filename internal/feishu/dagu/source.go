// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

// Package dagu adapts Dagu to the Feishu approval integration in
// internal/feishu. It answers what waits for approval, maps a Feishu click
// to the Dagu user it is bound to, applies a decision through the step
// decision handlers the web UI uses, follows the run events to send and
// close cards, and runs the connection for the server.
//
// Nothing here speaks for an administrator: every decision is made as the
// Dagu user the Feishu identity is bound to, under that user's rights at
// the moment of the write.
package dagu

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"io/fs"
	"strconv"

	"github.com/dagucloud/dagu/v2/internal/audit"
	"github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/dagrun"
	"github.com/dagucloud/dagu/v2/internal/feishu"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
)

// Users reads the stored Dagu users by their immutable ID. The auth
// service implements it.
type Users interface {
	GetUser(ctx context.Context, id string) (*auth.User, error)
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
// user a Feishu identity is bound to, and whether that user may still
// decide. Every answer is read when it is asked for, so a wait that ended,
// a binding that was removed, or a right that was revoked applies to the
// next click.
type Source struct {
	// Routed identities have already passed the binding and live scope checks.
	Routed   bool
	Runs     Runs
	Users    Users
	API      ExecuteChecker
	Settings Settings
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
	status, err := s.status(ctx, ir.NewDAGRunRef(target.DAGName, target.RunID))
	if err != nil {
		return feishu.WaitingInstance{}, err
	}
	if status.AttemptID != target.AttemptID {
		return feishu.WaitingInstance{}, feishu.ErrNotWaiting
	}
	for _, w := range waits(status) {
		if w.Instance.Target.StepName == target.StepName && w.WebOnly == "" {
			return w.Instance, nil
		}
	}
	return feishu.WaitingInstance{}, feishu.ErrNotWaiting
}

// User returns the Dagu user ID bound to the Feishu identity. An identity
// from another app or tenant than the settings name is unbound, however it
// was bound before: a card that outlived a rotated app decides nothing.
func (s *Source) User(_ context.Context, id feishu.Identity) (string, error) {
	settings, err := s.Settings()
	if err != nil || id.AppID != settings.AppID || id.TenantKey != settings.TenantKey || (!s.Routed && id.ChatID != settings.ChatID) {
		return "", feishu.ErrUnbound
	}
	userID, ok := settings.User(id.OpenID)
	if !ok {
		return "", feishu.ErrUnbound
	}
	return userID, nil
}

// CanDecide reports whether the user may decide the target now: the
// allowlist still names the workflow and step, the user still exists and
// is active, and the user's role may run the run. A failure to answer
// denies the click.
func (s *Source) CanDecide(ctx context.Context, userID string, target feishu.Target) (bool, error) {
	settings, err := s.Settings()
	if err != nil || !settings.Allows(target.DAGName, target.StepName) {
		return false, nil
	}
	status, err := s.status(ctx, ir.NewDAGRunRef(target.DAGName, target.RunID))
	if err != nil {
		return false, nil
	}
	userCtx, err := s.API.TrustedUserContext(ctx, userID, feishuSource)
	if err != nil {
		return false, nil
	}
	return s.API.CanExecuteDAGRun(userCtx, status), nil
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
	if status == nil {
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
	return status, waits(status), nil
}

// waits lists the steps of status that wait for a person. Only a root run
// that waits has them: an approval inside a nested workflow is not a card's
// to decide, and is not listed.
func waits(status *ir.DAGRunStatus) []Wait {
	if status == nil || status.Status != ir.Waiting || !status.Root.Zero() || !status.Parent.Zero() {
		return nil
	}
	var out []Wait
	for _, node := range status.Nodes {
		if node == nil || node.Status != ir.NodeWaiting {
			continue
		}
		switch {
		case node.Step.HumanTask != nil:
			out = append(out, newWait(status, node, node.Step.HumanTask.Prompt, webOnlyHumanTask))
		case node.Step.Approval == nil:
			continue
		case !feishu.PromptFits(node.Step.Approval.Prompt):
			out = append(out, newWait(status, node, "", "The full approval terms do not fit this card. Review them in Dagu."))
		case dagrun.ChatWaiting(node):
			out = append(out, newWait(status, node, node.Step.Approval.Prompt, webOnlyChat))
		case len(node.Step.Approval.Required) > 0:
			out = append(out, newWait(status, node, node.Step.Approval.Prompt, webOnlyInput))
		default:
			out = append(out, newWait(status, node, node.Step.Approval.Prompt, ""))
		}
	}
	return out
}

func newWait(status *ir.DAGRunStatus, node *ir.Node, prompt, webOnly string) Wait {
	return Wait{
		Instance: feishu.WaitingInstance{
			Target: feishu.Target{
				DAGName:   status.Name,
				RunID:     status.DAGRunID,
				AttemptID: status.AttemptID,
				StepName:  node.Step.Name,
			},
			ID: waitingID(status, node),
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
	h := sha256.New()
	var size [4]byte
	for _, part := range []string{
		status.Name, status.DAGRunID, status.AttemptID,
		node.Step.ID, node.Step.Name, node.StartedAt,
		strconv.Itoa(node.RetryCount), strconv.Itoa(node.DoneCount), strconv.Itoa(node.ApprovalIteration),
	} {
		binary.BigEndian.PutUint32(size[:], uint32(len(part)))
		h.Write(size[:])
		h.Write([]byte(part))
	}
	return hex.EncodeToString(h.Sum(nil))
}
