// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package dagu

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"maps"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/dagucloud/dagu/v2/internal/eventstore"
	"github.com/dagucloud/dagu/v2/internal/feishu"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
)

// Defaults the monitor runs with when the configuration names no value.
const (
	// DefaultPollInterval is how often the run events are read. It matches
	// the live update stream, so a card follows its run as closely as the
	// web UI does.
	DefaultPollInterval = time.Second
	// DefaultPurgeInterval is how often expired cards are purged and card
	// updates that failed are tried again.
	DefaultPurgeInterval = 10 * time.Minute
)

// CardSender sends the cards of a chat and updates them with what became
// of them. The transport implements it.
type CardSender interface {
	SendApprovalCard(ctx context.Context, w feishu.WaitingInstance, display feishu.CardDisplay) error
	SendWebDecisionCard(ctx context.Context, w feishu.WaitingInstance, display feishu.CardDisplay, reason string) error
	UpdateCard(ctx context.Context, reference string, display feishu.CardDisplay, res feishu.Result) error
}

// WaitReader reports what a run waits on now. The Source implements it.
type WaitReader interface {
	Waits(ctx context.Context, ref ir.DAGRunRef) (*ir.DAGRunStatus, []Wait, error)
}

// MonitorConfig wires the monitor to the run events, Dagu, the card
// store, and the chat.
type MonitorConfig struct {
	projectsEnabled bool
	project         projectKey
	Resolve         func(context.Context, feishu.Target) (feishu.Scope, error)
	// Events is the run event store the monitor follows. Nil means the
	// server records no run events, so the monitor cannot start.
	Events eventstore.NotificationReader
	// Waits reports what a run waits on.
	Waits WaitReader
	// Cards holds the bindings and decision records.
	Cards feishu.Store
	// Sender sends and updates the cards.
	Sender CardSender
	// Settings returns the Feishu settings in force. Only the workflows
	// and steps its allowlist names ever reach the chat.
	Settings Settings
	// PublicURL is the web UI's address, or empty. It links a card to its
	// run.
	PublicURL func() string

	// PollInterval is how often the run events are read. Zero means
	// DefaultPollInterval.
	PollInterval time.Duration
	// PurgeInterval is how often expired cards are purged and failed card
	// updates are tried again. Zero means DefaultPurgeInterval.
	PurgeInterval time.Duration

	// Logger logs the monitor's failures. Nil means the default logger.
	Logger *slog.Logger
	// Now tells the monitor the time. Nil means the system clock.
	Now func() time.Time
}

// Monitor keeps the cards of a chat in step with Dagu's runs. It follows
// the run events from a cursor the card store keeps, so a restart resumes
// where it stopped and a wait that began meanwhile still gets its card.
// For a run an event names it reads the run once, sends a card for each
// wait the allowlist names, and closes the cards whose wait is over: a
// card nobody used when Dagu decided the step elsewhere or the run moved
// on, and a decided card when its run resumes and when it ends. It never
// decides anything, and a card whose click never reported a result is left
// for the verification a later click does.
type Monitor struct {
	cfg MonitorConfig
	log *slog.Logger

	// index lists the cards of each run, so an event reads the cards of
	// its run alone.
	index map[runKey]map[string]struct{}
	// Only Run accesses the monitor state. Retry run IDs, never actions or
	// cached card contents. A failed run must not hold up unrelated events.
	retry map[runKey]bool
}

type runKey struct{ DAG, Run string }

type checkpoint struct {
	eventstore.DAGRunCursor
	Retry []runKey `json:"retry,omitempty"`
}

const maxRetries = 256

// NewMonitor builds the monitor. The wait reader, the card store, and the
// sender are required; without any of them a card could not be sent or
// closed.
func NewMonitor(cfg MonitorConfig) (*Monitor, error) {
	switch {
	case cfg.Waits == nil:
		return nil, errors.New("feishu monitor needs a wait reader")
	case cfg.Cards == nil:
		return nil, errors.New("feishu monitor needs the card store")
	case cfg.Sender == nil:
		return nil, errors.New("feishu monitor needs a card sender")
	case cfg.Settings == nil:
		return nil, errors.New("feishu monitor needs the settings")
	case cfg.Events == nil:
		return nil, errors.New("feishu monitor needs the run event store")
	}
	if cfg.PollInterval <= 0 {
		cfg.PollInterval = DefaultPollInterval
	}
	if cfg.PurgeInterval <= 0 {
		cfg.PurgeInterval = DefaultPurgeInterval
	}
	if cfg.Logger == nil {
		cfg.Logger = slog.Default()
	}
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	return &Monitor{
		cfg:   cfg,
		log:   cfg.Logger,
		index: map[runKey]map[string]struct{}{},
		retry: map[runKey]bool{},
	}, nil
}

// Run follows the run events and keeps the cards in step until ctx ends.
// It reconciles every card the store holds once at start, which settles
// what a restart or a lost connection left behind.
func (m *Monitor) Run(ctx context.Context) {
	poll := time.NewTicker(m.cfg.PollInterval)
	defer poll.Stop()
	sweep := time.NewTicker(m.cfg.PurgeInterval)
	defer sweep.Stop()
	var cursor *eventstore.DAGRunCursor
	for {
		if cursor == nil {
			start, err := m.startCursor(ctx)
			if err != nil {
				m.log.Warn("Cannot initialize Feishu event cursor", slog.String("error", err.Error()))
			} else {
				cursor = &start
			}
		}
		if cursor != nil {
			settings, err := m.cfg.Settings()
			if err == nil && m.reconcileAll(ctx, settings) {
				break
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-poll.C:
		}
	}
	for {
		select {
		case <-ctx.Done():
			return
		case <-poll.C:
			m.poll(ctx, cursor)
		case <-sweep.C:
			m.sweep(ctx, *cursor)
		}
	}
}

func (m *Monitor) startCursor(ctx context.Context) (eventstore.DAGRunCursor, error) {
	var c checkpoint
	saved, err := m.cfg.Cards.Cursor(ctx)
	if err != nil {
		return c.DAGRunCursor, err
	}
	if len(saved) > 0 {
		if err := json.Unmarshal(saved, &c); err != nil {
			return c.DAGRunCursor, err
		}
		for _, k := range c.Retry {
			m.retry[k] = true
		}
		return c.Normalize(), nil
	}
	head, err := m.cfg.Events.NotificationHeadCursor(ctx)
	if err != nil {
		return head, err
	}
	return head.Normalize(), m.save(ctx, head)
}

func (m *Monitor) save(ctx context.Context, cursor eventstore.DAGRunCursor) error {
	c := checkpoint{DAGRunCursor: cursor.Normalize()}
	for k := range m.retry {
		c.Retry = append(c.Retry, k)
	}
	slices.SortFunc(c.Retry, func(a, b runKey) int {
		if a.DAG != b.DAG {
			return strings.Compare(a.DAG, b.DAG)
		}
		return strings.Compare(a.Run, b.Run)
	})
	data, err := json.Marshal(c)
	if err != nil {
		return err
	}
	return m.cfg.Cards.SaveCursor(ctx, data)
}

// Persist failed runs together with the cursor. At capacity replay the
// batch instead of dropping a wait. Readers may mutate offset maps.
func (m *Monitor) poll(ctx context.Context, cursor *eventstore.DAGRunCursor) {
	settings, err := m.cfg.Settings()
	if err != nil {
		return
	}
	copyCursor := *cursor
	copyCursor.InboxEventIDs = maps.Clone(cursor.InboxEventIDs)
	copyCursor.CommittedOffsets = maps.Clone(cursor.CommittedOffsets)
	events, next, err := m.cfg.Events.ReadNotificationEvents(ctx, copyCursor)
	if err != nil {
		m.log.Warn("Failed to read the run events for Feishu approvals", slog.String("error", err.Error()))
		return
	}
	seen := map[runKey]bool{}
	for _, event := range events {
		key, ok := eventRun(event)
		if !ok || seen[key] || !m.allowsDAG(settings, key.DAG) {
			continue
		}
		seen[key] = true
		if ctx.Err() != nil || !m.process(ctx, settings, key) {
			return
		}
	}
	if ctx.Err() != nil {
		return
	}
	if err := m.save(ctx, next); err != nil {
		m.log.Warn("Failed to checkpoint Feishu events", slog.String("error", err.Error()))
		return
	}
	*cursor = next.Normalize()
}

func (m *Monitor) process(ctx context.Context, s opssettings.FeishuSettings, key runKey) bool {
	if !m.allowsDAG(s, key.DAG) || m.reconcileRun(ctx, s, key) {
		delete(m.retry, key)
		return true
	}
	if !m.retry[key] && len(m.retry) >= maxRetries {
		return false
	}
	m.retry[key] = true
	return true
}

func allowedCard(s opssettings.FeishuSettings, b feishu.Binding) bool {
	t := b.Waiting.Target
	chat, allowed := s.ApprovalChat(t.Project, t.ProjectID, t.DAGName, t.StepName)
	return allowed && chat != "" && b.Scope == feishu.DefaultScope(s.AppID, s.TenantKey, chat, s.Platform)
}

// eventRun names the root run an event changed. A nested run's event
// names none: an approval inside a nested workflow is not a card's to
// decide.
func eventRun(event *eventstore.Event) (runKey, bool) {
	if event == nil || event.Kind != eventstore.KindDAGRun {
		return runKey{}, false
	}
	snapshot, err := eventstore.DAGRunSnapshotFromEvent(event)
	if err != nil || snapshot.Name == "" || snapshot.DAGRunID == "" {
		return runKey{}, false
	}
	if snapshot.Root.DAGRunID != "" && snapshot.Root.DAGRunID != snapshot.DAGRunID {
		return runKey{}, false
	}
	return runKey{DAG: snapshot.Name, Run: snapshot.DAGRunID}, true
}

// allowsDAG reports whether the allowlist names any step of the workflow.
func (m *Monitor) allowsDAG(s opssettings.FeishuSettings, dag string) bool {
	return slices.ContainsFunc(s.Routes, func(r opssettings.FeishuRoute) bool {
		return r.DAG == dag && r.Project == m.cfg.project.name && r.ProjectID == m.cfg.project.id
	})
}

// reconcileAll reconciles the runs of every card the store holds whose
// workflow the allowlist still names. A card of a workflow that left the
// allowlist is left alone: a click on it is denied, and nothing about the
// workflow is sent.
func (m *Monitor) reconcileAll(ctx context.Context, settings opssettings.FeishuSettings) bool {
	if !m.rebuildIndex(ctx) {
		return false
	}
	runs := maps.Clone(m.retry)
	for k := range m.index {
		runs[k] = true
	}
	for key := range runs {
		if ctx.Err() != nil || !m.process(ctx, settings, key) {
			return false
		}
	}
	return true
}

// reconcileRun sends a card for each wait of the run the allowlist names,
// then brings the run's cards in step with the run.
func (m *Monitor) reconcileRun(ctx context.Context, settings opssettings.FeishuSettings, key runKey) bool {
	status, waits, err := m.cfg.Waits.Waits(ctx, ir.NewDAGRunRef(key.DAG, key.Run))
	if err != nil {
		m.log.Debug("Failed to read a run for Feishu approvals",
			slog.String("dag", key.DAG), slog.String("run", key.Run), slog.String("error", err.Error()))
		return false
	}
	ok := true
	live := map[string]Wait{}
	for _, w := range waits {
		t := w.Instance.Target
		_, allowed := settings.ApprovalChat(t.Project, t.ProjectID, key.DAG, t.StepName)
		if !allowed || t.ProjectID != m.cfg.project.id || t.Project != m.cfg.project.name {
			continue
		}
		if m.cfg.Resolve != nil {
			scope, err := m.cfg.Resolve(ctx, w.Instance.Target)
			if err != nil {
				ok = false
				continue
			}
			if scope.AppID == "" || (scope.ChatID == "" && scope.OpenID == "") {
				continue
			}
		}
		live[w.Instance.ID] = w
		display := m.display(w.Prompt, w.Instance)
		var err error
		if w.WebOnly != "" {
			err = m.cfg.Sender.SendWebDecisionCard(ctx, w.Instance, display, w.WebOnly)
		} else {
			err = m.cfg.Sender.SendApprovalCard(ctx, w.Instance, display)
		}
		if err != nil {
			ok = false
			m.log.Warn("Failed to send a Feishu approval card",
				slog.String("dag", key.DAG), slog.String("run", key.Run),
				slog.String("step", w.Instance.Target.StepName), slog.String("error", err.Error()))
			continue
		}
		if b, err := m.cfg.Cards.LatestBinding(ctx, w.Instance.ID); err == nil {
			m.track(key, b.Reference)
		} else {
			ok = false
		}
	}
	for _, reference := range m.references(key) {
		if err := m.reconcileCard(ctx, settings, key, reference, status, live); err != nil {
			m.log.Warn("Cannot reconcile Feishu card", slog.String("error", err.Error()))
			ok = false
		}
	}
	return ok
}

// reconcileCard brings one card of the run in step with it. A card nobody
// used is closed when its wait is over; a decided card follows the run to
// its resume and its end; a card whose click never reported a result is
// left as it is.
func (m *Monitor) reconcileCard(ctx context.Context, settings opssettings.FeishuSettings, key runKey, reference string, status *ir.DAGRunStatus, live map[string]Wait) error {
	b, err := m.cfg.Cards.Binding(ctx, reference)
	if errors.Is(err, feishu.ErrNotFound) {
		m.untrack(key, reference)
		return nil
	}
	if err != nil {
		return err
	}
	if m.cfg.Resolve != nil {
		scope, err := m.cfg.Resolve(ctx, b.Waiting.Target)
		if err != nil {
			return err
		}
		if scope != b.Scope {
			return nil
		}
	} else if !allowedCard(settings, b) {
		return nil
	}
	if b.MessageID == "" || !b.ExpiresAt.After(m.cfg.Now()) {
		return nil
	}
	d, err := m.cfg.Cards.Decision(ctx, reference)
	refresh := m.retry[key]
	if errors.Is(err, feishu.ErrNotFound) {
		if _, waiting := live[b.Waiting.ID]; waiting {
			return nil
		}
		if err := m.cfg.Cards.Settle(ctx, reference, m.cfg.Now().UTC()); err != nil {
			if errors.Is(err, feishu.ErrConflict) {
				return nil
			}
			return err
		}
		refresh = true
		d, err = m.cfg.Cards.Decision(ctx, reference)
	}
	if err != nil {
		return err
	}
	if d.State != feishu.DecisionDecided || d.Outcome == feishu.OutcomeUnknown {
		return nil
	}
	target := b.Waiting.Target
	phase := d.Phase
	// A push-back can reopen the step within the same run attempt. Never
	// put a later review's prompt, outcome or terminal phase on the old card.
	var prompt string
	if status != nil {
		node, err := status.NodeByName(target.StepName)
		if err != nil || node == nil || !sameReview(status, node, b.Waiting) {
			status = nil
		} else {
			prompt = approvalPrompt(node)
		}
	}
	if status != nil {
		switch {
		case status.Status.IsTerminal():
			phase = finalPhase(status.Status)
		case d.Outcome == feishu.OutcomeApproved && status.Status == ir.Running:
			phase = feishu.PhaseRunning
		case d.Outcome == feishu.OutcomeApproved && status.Status == ir.Queued:
			phase = feishu.PhaseResuming
		}
	}
	if phase != d.Phase {
		if err := m.cfg.Cards.Advance(ctx, reference, phase); err != nil {
			return err
		}
		before := d.Phase
		d, err = m.cfg.Cards.Decision(ctx, reference)
		if err != nil {
			return err
		}
		refresh = refresh || before != d.Phase
	}
	if !refresh {
		return nil
	}
	res := feishu.Result{Status: feishu.StatusDuplicate, Outcome: d.Outcome, Phase: d.Phase, Reason: "The step was " + string(d.Action) + " from this card."}
	if d.Outcome == feishu.OutcomeSuperseded {
		res.Status = feishu.StatusSuperseded
		res.Reason = settledReason(status, target.StepName)
	}
	return m.cfg.Sender.UpdateCard(ctx, reference, m.display(prompt, b.Waiting), res)
}

// Retry from current Dagu state and permissions, never from cached content.
func (m *Monitor) sweep(ctx context.Context, cursor eventstore.DAGRunCursor) {
	removed, err := m.cfg.Cards.PurgeExpired(ctx, m.cfg.Now())
	if err != nil {
		m.log.Warn("Failed to purge expired Feishu cards", slog.String("error", err.Error()))
	}
	if removed > 0 {
		m.rebuildIndex(ctx)
	}
	settings, err := m.cfg.Settings()
	if err != nil || len(m.retry) == 0 {
		return
	}
	for key := range m.retry {
		if ctx.Err() != nil {
			return
		}
		m.process(ctx, settings, key)
	}
	if err := m.save(ctx, cursor); err != nil {
		m.log.Warn("Failed to checkpoint Feishu retries", slog.String("error", err.Error()))
	}
}

// rebuildIndex lists the store's cards again, as after a purge.
func (m *Monitor) rebuildIndex(ctx context.Context) bool {
	bindings, err := m.cfg.Cards.ListBindings(ctx)
	if err != nil {
		return false
	}
	index := map[runKey]map[string]struct{}{}
	for _, b := range bindings {
		key := runKey{DAG: b.Waiting.Target.DAGName, Run: b.Waiting.Target.RunID}
		if index[key] == nil {
			index[key] = map[string]struct{}{}
		}
		index[key][b.Reference] = struct{}{}
	}
	m.index = index
	return true
}

func (m *Monitor) track(key runKey, reference string) {
	if m.index[key] == nil {
		m.index[key] = map[string]struct{}{}
	}
	m.index[key][reference] = struct{}{}
}

func (m *Monitor) untrack(key runKey, reference string) {
	delete(m.index[key], reference)
	if len(m.index[key]) == 0 {
		delete(m.index, key)
	}
}

func (m *Monitor) references(key runKey) []string {
	refs := make([]string, 0, len(m.index[key]))
	for reference := range m.index[key] {
		refs = append(refs, reference)
	}
	slices.Sort(refs)
	return refs
}

// display is what a card for the target shows: the workflow, the step,
// the approval prompt the workflow's author wrote, and the run link. It
// comes from the allowlisted workflow alone; no output, command, or
// variable is read for it.
func (m *Monitor) display(prompt string, w feishu.WaitingInstance) feishu.CardDisplay {
	return reviewDisplay(prompt, w, m.cfg.PublicURL, m.cfg.projectsEnabled)
}

func reviewDisplay(prompt string, w feishu.WaitingInstance, publicURL func() string, projectsEnabled bool) feishu.CardDisplay {
	target := w.Target
	if credentialURL.MatchString(prompt) {
		prompt = ""
	}
	d := feishu.CardDisplay{Workflow: target.DAGName, Step: target.StepName, Prompt: prompt, ApproveConfirm: "Approval resumes this workflow and may incur charges. Verify the account, product, quantity and total or limit before confirming.", Details: []string{"Run: " + target.RunID}}
	d.Details = append(d.Details, "Project: "+shown(target.Project, "default"), "Attempt: "+target.AttemptID, "Review iteration: "+strconv.Itoa(w.Iteration),
		"Runtime profile: "+shown(w.Profile, "unavailable"), "Git commit: "+shown(w.GitCommit, "unavailable"),
		"Workflow: "+shown(w.DefinitionHash, "hash unavailable"), "File snapshot: "+shown(w.BundleDigest, "none recorded"))
	if prompt == "" {
		d.Details = append(d.Details, "Change summary unavailable. Review the run in Dagu.")
	}
	if publicURL != nil {
		base := strings.TrimRight(publicURL(), "/")
		u, err := url.Parse(base)
		if err == nil && u.User == nil && u.Host != "" && u.RawQuery == "" && u.Fragment == "" && (u.Scheme == "https" || u.Scheme == "http") {
			d.RunURL = base + "/dag-runs/" + url.PathEscape(target.DAGName) + "/" + url.PathEscape(target.RunID)
			if projectsEnabled || target.Project != "" {
				d.RunURL += "?project=" + url.QueryEscape(shown(target.Project, "default"))
			}
		}
	}
	return d
}

func shown(value, fallback string) string {
	if value != "" {
		return value
	}
	return fallback
}

// A resumed worker can omit the old bundle marker. Only a settled step
// on the same attempt may reuse the reviewed digest for phase tracking.
func sameReview(status *ir.DAGRunStatus, node *ir.Node, w feishu.WaitingInstance) bool {
	if waitingIDFor(status, node, w.Target) == w.ID {
		return true
	}
	if status.WaitingBundle != nil || node.Status == ir.NodeWaiting || w.BundleDigest == "" {
		return false
	}
	copyStatus := *status
	copyStatus.WaitingBundle = &ir.WaitingBundle{Digest: w.BundleDigest, DAGPath: w.BundlePath}
	return waitingIDFor(&copyStatus, node, w.Target) == w.ID
}

// finalPhase is the phase a run's end means for a card.
func finalPhase(status ir.Status) feishu.Phase {
	if status == ir.Succeeded || status == ir.PartiallySucceeded {
		return feishu.PhaseSucceeded
	}
	return feishu.PhaseFailed
}

// settledReason says why a card nobody used is closed. It names what Dagu
// recorded for the step when the run says so, and otherwise that the wait
// ended.
func settledReason(status *ir.DAGRunStatus, step string) string {
	if status != nil {
		if node, err := status.NodeByName(step); err == nil && node != nil {
			switch {
			case node.Status == ir.NodeSucceeded && node.ApprovedBy != "":
				return "This step was approved in Dagu; this card had no effect."
			case node.Status == ir.NodeRejected:
				return "This step was rejected in Dagu; this card had no effect."
			}
		}
		if status.Status.IsTerminal() {
			return "The run ended without this card being used; it had no effect."
		}
	}
	return "This wait ended in Dagu; this card had no effect."
}
