// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package feishu

import (
	"context"
	"errors"
	"fmt"
	"math"
	"sync"
	"time"
)

// The official Feishu endpoints. The transport dials nothing else.
const (
	feishuBaseURL = "https://open.feishu.cn"
	larkBaseURL   = "https://open.larksuite.com"
)

// Domain is a Feishu open platform endpoint. Only the two official
// endpoints exist.
type Domain string

const (
	// DomainFeishu is the endpoint for tenants on open.feishu.cn. It is
	// also what an empty domain means.
	DomainFeishu Domain = "feishu"
	// DomainLark is the endpoint for tenants on open.larksuite.com.
	DomainLark Domain = "lark"
)

// official reports whether d names one of the official endpoints.
func (d Domain) official() bool {
	switch d {
	case "", DomainFeishu, DomainLark:
		return true
	default:
		return false
	}
}

// baseURL is the official base URL of d.
func (d Domain) baseURL() string {
	if d == DomainLark {
		return larkBaseURL
	}
	return feishuBaseURL
}

// Defaults the transport runs with when the configuration names no value.
const (
	// DefaultTransportHandlers is how many card actions are processed at
	// once.
	DefaultTransportHandlers = 2
	// DefaultTransportQueue is how many accepted card actions may wait
	// for a handler.
	DefaultTransportQueue = 64
	// DefaultSendRate paces card sends and updates per second.
	DefaultSendRate = 5
	// DefaultSendBurst is how many paced sends may go out at once.
	DefaultSendBurst = 5
	// DefaultSendAttempts bounds the tries of one card send or update.
	DefaultSendAttempts = 3
	// DefaultActionTimeout bounds one card action from its checks through
	// its decision to its card update.
	DefaultActionTimeout = 30 * time.Second
)

// Backoffs the transport waits out on its own.
const (
	// sendRetryBackoff is the first wait between tries of one card send or
	// update; it doubles up to maxSendRetryBackoff.
	sendRetryBackoff    = 500 * time.Millisecond
	maxSendRetryBackoff = 5 * time.Second
	// connectionRetryBackoff is the first wait before a long connection
	// that returned on its own is started again; it doubles up to
	// maxConnectionRetryBackoff.
	connectionRetryBackoff    = time.Second
	maxConnectionRetryBackoff = 30 * time.Second
)

// The replies a card action is answered with before its decision is known.
// A toast is seen only by the person who pressed.
const (
	ReplyToastInfo    = "info"
	ReplyToastSuccess = "success"
	ReplyToastError   = "error"

	replyAccepted = "Received. The approval is being processed; the card will show the result."
	replyBusy     = "The approval service is busy and this click was not processed. Decide the approval in Dagu."
)

// codeRateLimited is Feishu's error code for a request that exceeded a rate
// limit. It is the one API error a card send or update is retried on.
const codeRateLimited = 99991400

// errRejected is what a card action the transport refuses is answered with.
// It names nothing about what was wrong: what refused the action, and why,
// is for the logs, not for whoever pressed.
var errRejected = errors.New("card action event rejected")

// CardDecider verifies one card interaction and decides it once. The
// decision service implements it.
type CardDecider interface {
	HandleAction(ctx context.Context, cb Callback) (Result, error)
}

// CardIssuer binds cards to waiting instances. The decision service
// implements it.
type CardIssuer interface {
	Issue(ctx context.Context, scope Scope, w WaitingInstance, validity time.Duration) (Card, error)
}

// CardRecords is the part of the card store the transport maintains: which
// message each card went out in, and the binding a result card is rendered
// from when this process did not send the card.
type CardRecords interface {
	// MarkSent records the message a card was sent in, which activates it.
	MarkSent(ctx context.Context, reference, messageID string) error
	// SentMessage returns the ID of the message a card was sent in, or
	// ErrNotFound when the card was never confirmed sent.
	SentMessage(ctx context.Context, reference string) (string, error)
	// Binding returns the binding of a card reference, or ErrNotFound.
	Binding(ctx context.Context, reference string) (Binding, error)
}

// MessageAPI is the narrow Feishu IM API the transport needs: send one
// interactive card into a chat and patch the card of a sent message. The
// SDK adapter implements it against the official endpoints; tests fake it.
type MessageAPI interface {
	// SendCard posts the interactive card JSON to the chat and returns the
	// message it became.
	SendCard(ctx context.Context, chatID, cardJSON string) (string, error)
	// PatchCard replaces the card of a sent message.
	PatchCard(ctx context.Context, messageID, cardJSON string) error
}

// LongConnection runs the Feishu websocket long connection. The official
// SDK client implements it: Start blocks until the connection stops, and
// Close stops it. Tests fake it.
type LongConnection interface {
	Start(ctx context.Context) error
	Close()
}

// CardEvent is one card.action.trigger event as the long connection
// delivers it, flattened to the fields the transport verifies. The
// connection established every field from its authenticated websocket
// frame; nothing here may be inferred from a name, an address, or chat
// membership.
type CardEvent struct {
	// AppID and TenantKey name the app and the tenant the event came from.
	AppID     string
	TenantKey string
	// OpenID identifies who pressed a button.
	OpenID string
	// ChatID and MessageID name the chat and the message the pressed card
	// lives in.
	ChatID    string
	MessageID string
	// ActionValue is the value the pressed button carries: the opaque card
	// reference and the action, and nothing else.
	ActionValue map[string]any
}

// CardActionReply is what a submitted card action is answered with right
// away, so the long connection responds in time: a toast only the person
// who pressed sees. The decision follows in a handler and shows on the
// card.
type CardActionReply struct {
	// ToastType is one of the reply toast kinds: ReplyToastInfo,
	// ReplyToastSuccess, or ReplyToastError.
	ToastType string
	// ToastContent is what the toast says. It is written here, never
	// composed from an error: what went wrong is not for the person who
	// pressed.
	ToastContent string
}

// TransportConfig wires the transport to Feishu, the decision service, and
// the card store.
type TransportConfig struct {
	// StoredDisplay rebuilds the reviewed metadata after restart without
	// loading a newer run or persisting the original prompt.
	StoredDisplay func(WaitingInstance) CardDisplay
	Resolve       func(context.Context, Target) (Scope, error)
	// AppID and TenantKey name the self-built app and the tenant the
	// transport serves. A card action from another app or tenant is
	// rejected at the door, before anything is claimed.
	AppID     string
	TenantKey string
	// AppSecret authenticates the app. It is needed only when the SDK
	// adapters are built here; when MessageAPI and Connection are set it
	// stays empty, and it is never logged, rendered, or wrapped into an
	// error.
	AppSecret string
	// ChatID is the target chat the cards go to.
	ChatID string
	// CardValidity is how long an issued card stays usable. Zero means
	// DefaultCardValidity.
	CardValidity time.Duration
	// Domain selects the official Feishu endpoint: DomainFeishu (the
	// default) or DomainLark.
	Domain Domain

	// Decisions verifies and decides the card actions the transport
	// accepts.
	Decisions CardDecider
	// Issuer binds cards to waiting instances.
	Issuer CardIssuer
	// Cards records which message each card went out in.
	Cards CardRecords

	// MessageAPI sends and patches cards. Nil means the official SDK
	// adapter, built from AppID, AppSecret, and Domain.
	MessageAPI MessageAPI
	// Connection runs the long connection. Nil means the official SDK
	// websocket client, built from AppID, AppSecret, and Domain, which
	// receives card.action.trigger events. Start is what connects; nothing
	// dials before it.
	Connection LongConnection

	// Handlers bounds how many card actions are processed at once. Zero
	// means DefaultTransportHandlers.
	Handlers int
	// QueueSize bounds how many accepted card actions may wait for a
	// handler. Zero means DefaultTransportQueue.
	QueueSize int
	// ActionTimeout bounds one card action from its checks through its
	// decision to its card update. Zero means DefaultActionTimeout.
	ActionTimeout time.Duration
	// SendRatePerSecond paces card sends and updates per second. Zero
	// means DefaultSendRate.
	SendRatePerSecond float64
	// SendBurst is how many paced sends may go out at once. Zero means
	// DefaultSendBurst.
	SendBurst int
	// SendAttempts bounds the tries of one card send or update. Zero
	// means DefaultSendAttempts.
	SendAttempts int

	// Now tells the transport the time. Nil means the system clock.
	Now func() time.Time
}

// Transport is the Feishu transport adapter. It sends the approval cards,
// keeps them updated, and runs the long connection that receives card
// actions and turns them into decisions and result prompts. It dials
// nothing and sends nothing until Start, and it never decides an approval
// twice because a send or an update failed.
type Transport struct {
	cfg  TransportConfig
	msgs MessageAPI
	conn LongConnection

	limiter *rateLimiter
	// sleep waits out a backoff; the real one honors the context, and
	// tests replace it.
	sleep func(context.Context, time.Duration) error

	mu         sync.Mutex
	started    bool
	stopped    bool
	rootCtx    context.Context
	rootCancel context.CancelFunc
	sent       map[string]CardDisplay
	sentOrder  []string

	jobs     chan Callback
	stopCh   chan struct{}
	stopOnce sync.Once
	workers  sync.WaitGroup
	connWG   sync.WaitGroup
}

// NewTransport wires the transport. The decision service, the issuer, the
// card records, the app, the tenant, and the chat are required: without any
// of them a card could be sent or decided outside its binding. The SDK
// adapters are built for the official endpoint when the caller does not
// inject them. Building never dials Feishu; Start does.
func NewTransport(cfg TransportConfig) (*Transport, error) {
	switch {
	case cfg.Decisions == nil:
		return nil, errors.New("feishu transport needs a card decision service")
	case cfg.Issuer == nil:
		return nil, errors.New("feishu transport needs a card issuer")
	case cfg.Cards == nil:
		return nil, errors.New("feishu transport needs card records")
	case cfg.AppID == "":
		return nil, errors.New("feishu transport needs an app ID")
	case cfg.TenantKey == "":
		return nil, errors.New("feishu transport needs a tenant key")
	case cfg.ChatID == "" && cfg.Resolve == nil:
		return nil, errors.New("feishu transport needs a chat ID")
	case !cfg.Domain.official():
		return nil, errors.New("feishu transport dials only the official Feishu endpoints")
	case cfg.Handlers < 0 || cfg.QueueSize < 0 || cfg.SendAttempts < 0 ||
		cfg.SendBurst < 0 || cfg.SendRatePerSecond < 0 || cfg.ActionTimeout < 0:
		return nil, errors.New("feishu transport limits must not be negative")
	case math.IsNaN(cfg.SendRatePerSecond) || math.IsInf(cfg.SendRatePerSecond, 0):
		return nil, errors.New("feishu transport send rate must be finite")
	}
	applyTransportDefaults(&cfg)

	t := &Transport{
		cfg:    cfg,
		jobs:   make(chan Callback, cfg.QueueSize),
		stopCh: make(chan struct{}),
		sent:   map[string]CardDisplay{},
		sleep:  sleepContext,
	}
	t.limiter = newRateLimiter(cfg.SendRatePerSecond, cfg.SendBurst, cfg.Now, t.sleep)

	if cfg.MessageAPI == nil {
		if cfg.AppSecret == "" {
			return nil, errors.New("feishu transport needs an app secret for the Feishu API, or an injected message API")
		}
		cfg.MessageAPI = NewSDKMessages(cfg.AppID, cfg.AppSecret, cfg.Domain)
	}
	t.msgs = cfg.MessageAPI

	if cfg.Connection == nil {
		if cfg.AppSecret == "" {
			return nil, errors.New("feishu transport needs an app secret for the Feishu long connection, or an injected connection")
		}
		conn, err := NewSDKConnection(cfg.AppID, cfg.AppSecret, cfg.Domain, t.HandleCardAction)
		if err != nil {
			return nil, fmt.Errorf("build the Feishu long connection: %w", err)
		}
		cfg.Connection = conn
	}
	t.conn = cfg.Connection
	return t, nil
}

// applyTransportDefaults fills the limits the configuration left at zero.
func applyTransportDefaults(cfg *TransportConfig) {
	if cfg.Handlers == 0 {
		cfg.Handlers = DefaultTransportHandlers
	}
	if cfg.QueueSize == 0 {
		cfg.QueueSize = DefaultTransportQueue
	}
	if cfg.ActionTimeout == 0 {
		cfg.ActionTimeout = DefaultActionTimeout
	}
	if cfg.SendAttempts == 0 {
		cfg.SendAttempts = DefaultSendAttempts
	}
	if cfg.SendRatePerSecond == 0 {
		cfg.SendRatePerSecond = DefaultSendRate
	}
	if cfg.SendBurst == 0 {
		cfg.SendBurst = DefaultSendBurst
	}
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
}

// Start starts the transport: the handlers that turn accepted card actions
// into decisions and card updates, and the long connection when one is
// configured. Starting twice, or after Stop, is an error.
func (t *Transport) Start(ctx context.Context) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	switch {
	case t.stopped:
		return errors.New("start the feishu transport: it is stopped")
	case t.started:
		return errors.New("start the feishu transport: it is already started")
	}
	t.started = true
	t.rootCtx, t.rootCancel = context.WithCancel(ctx)
	for range t.cfg.Handlers {
		t.workers.Add(1)
		go t.worker(t.rootCtx)
	}
	if t.conn != nil {
		t.connWG.Add(1)
		go t.runConnection()
	}
	return nil
}

// Stop shuts the transport down: card actions are no longer accepted, the
// long connection is closed, and the handlers finish the actions they
// already accepted before leaving. Stop waits for them or for ctx; past
// the deadline it cancels the work in flight, which leaves any decision it
// took claimed in the store, where only a later verification settles it —
// nothing is decided again for it.
func (t *Transport) Stop(ctx context.Context) error {
	t.mu.Lock()
	if !t.started {
		t.stopped = true
		t.mu.Unlock()
		return nil
	}
	t.mu.Unlock()

	t.stopOnce.Do(func() {
		t.mu.Lock()
		close(t.stopCh)
		t.mu.Unlock()
		if t.conn != nil {
			t.conn.Close()
		}
	})

	done := make(chan struct{})
	go func() {
		t.workers.Wait()
		t.connWG.Wait()
		close(done)
	}()
	select {
	case <-done:
		t.finishStop()
		return nil
	case <-ctx.Done():
		t.rootCancel()
		t.finishStop()
		return ctx.Err()
	}
}

func (t *Transport) finishStop() {
	t.rootCancel()
	t.mu.Lock()
	t.stopped = true
	t.mu.Unlock()
}

// runConnection keeps the long connection up until the transport stops.
// The connection reconnects on its own while it runs; when it returns all
// the same — a websocket the server closed for good — it is started again
// after a bounded backoff that grows but never explodes.
func (t *Transport) runConnection() {
	defer t.connWG.Done()
	ctx := t.rootCtx
	backoff := connectionRetryBackoff
	for {
		// The connection logs its own failures; a return is a stop, and
		// the loop brings the connection back.
		_ = t.conn.Start(ctx)
		if ctx.Err() != nil {
			return
		}
		select {
		case <-t.stopCh:
			return
		default:
		}
		if t.sleep(ctx, backoff) != nil {
			return
		}
		if backoff *= 2; backoff > maxConnectionRetryBackoff {
			backoff = maxConnectionRetryBackoff
		}
	}
}

// worker takes accepted card actions until the transport stops, then
// finishes the ones already accepted: an accepted click whose decision
// never ran would answer nothing and leave the card waiting.
func (t *Transport) worker(ctx context.Context) {
	defer t.workers.Done()
	for {
		select {
		case cb := <-t.jobs:
			t.process(ctx, cb)
		case <-t.stopCh:
			for {
				select {
				case cb := <-t.jobs:
					t.process(ctx, cb)
				default:
					return
				}
			}
		case <-ctx.Done():
			return
		}
	}
}

// HandleCardAction is what the long connection calls for one
// card.action.trigger event. It verifies the event's source — the app and
// tenant it came from, and the identity, message, and chat it names —
// accepts it for bounded asynchronous processing, and answers at once so
// the connection responds in time. The decision runs in a handler and its
// result shows on the card. When the queue is full the action is not
// processed and the reply says so. A refused event returns an error that
// names nothing about what was wrong.
func (t *Transport) HandleCardAction(ctx context.Context, e CardEvent) (CardActionReply, error) {
	cb, err := t.verifiedCallback(e)
	if err != nil {
		return CardActionReply{}, err
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	if !t.started || t.stopped {
		return CardActionReply{}, errRejected
	}
	select {
	case <-t.stopCh:
		return CardActionReply{}, errRejected
	case <-t.rootCtx.Done():
		return CardActionReply{}, errRejected
	default:
	}
	// Stop closes stopCh while holding this mutex. Once this check passes,
	// the send is either queued before draining begins or refused as full.
	select {
	case t.jobs <- cb:
		return CardActionReply{ToastType: ReplyToastInfo, ToastContent: replyAccepted}, nil
	default:
		return CardActionReply{ToastType: ReplyToastError, ToastContent: replyBusy}, nil
	}
}

// verifiedCallback turns a delivered event into the callback the decision
// service takes, after checking that the event really came for this app and
// tenant and really names an identity, a message, a chat, and one of the
// two actions. Anything else is rejected whole.
func (t *Transport) verifiedCallback(e CardEvent) (Callback, error) {
	if e.AppID != t.cfg.AppID {
		return Callback{}, errRejected
	}
	if t.cfg.TenantKey != "" && e.TenantKey != t.cfg.TenantKey {
		return Callback{}, errRejected
	}
	if e.OpenID == "" || e.ChatID == "" || e.MessageID == "" {
		return Callback{}, errRejected
	}
	reference, action, ok := buttonAction(e.ActionValue)
	if !ok {
		return Callback{}, errRejected
	}
	return Callback{
		Identity: Identity{
			TenantKey: e.TenantKey,
			AppID:     e.AppID,
			OpenID:    e.OpenID,
			ChatID:    e.ChatID,
			MessageID: e.MessageID,
		},
		Card:   Card{Reference: reference},
		Action: action,
	}, nil
}

// buttonAction reads the pressed button's value: the opaque card reference
// and one of the two actions. A value that carries anything else — another
// action, or no reference — is not one of this transport's cards.
func buttonAction(value map[string]any) (string, Action, bool) {
	if value == nil {
		return "", "", false
	}
	reference, _ := value["reference"].(string)
	if reference == "" {
		return "", "", false
	}
	raw, _ := value["action"].(string)
	action := Action(raw)
	if !action.Valid() {
		return "", "", false
	}
	return reference, action, true
}

// process runs one accepted card action to its end: the decision service
// decides it, and the card is updated with what became of it. The action is
// bounded by the configured timeout, so one slow check cannot hold a
// handler forever. An unresolved action — the decision service returned an
// error — updates nothing: the record stays claimed, nothing is sent again,
// and only a later verification or reconciliation settles it.
func (t *Transport) process(ctx context.Context, cb Callback) {
	ctx, cancel := context.WithTimeout(ctx, t.cfg.ActionTimeout)
	defer cancel()
	res, err := t.cfg.Decisions.HandleAction(ctx, cb)
	if err != nil {
		return
	}
	t.postResult(ctx, cb.Card.Reference, res)
}

// postResult shows what became of a click on the card it was clicked on.
// Results that change what the card stands for — decided, already decided
// elsewhere, expired — are written onto the card everyone shares. Results
// that concern only the person who clicked, or that decided nothing, leave
// the card alone.
func (t *Transport) postResult(ctx context.Context, reference string, res Result) {
	switch res.Status {
	case StatusDecided, StatusDuplicate, StatusSuperseded, StatusExpired:
	case StatusUnknown, StatusDenied, StatusInvalid:
		return
	}
	// A result that fails to show is not re-decided for it: the record
	// already holds the outcome, and the next click answers from the
	// record and updates the card again.
	_ = t.UpdateCard(ctx, reference, t.displayFor(ctx, reference), res)
}

// UpdateCard replaces the card of reference with what became of it, from
// the result a decision or a reconciliation recorded. It reports an error
// when the card was never confirmed sent or Feishu rejected the update; a
// caller that reconciles cards logs it and tries again on the next change
// of the run, and never decides anything again for it.
func (t *Transport) UpdateCard(ctx context.Context, reference string, display CardDisplay, res Result) error {
	switch res.Status {
	case StatusDecided, StatusDuplicate, StatusSuperseded, StatusExpired:
	case StatusUnknown, StatusDenied, StatusInvalid:
		return nil
	}
	messageID, err := t.cfg.Cards.SentMessage(ctx, reference)
	if err != nil || messageID == "" {
		if err == nil {
			err = ErrNotFound
		}
		return fmt.Errorf("update the card: read the sent message: %w", err)
	}
	cardJSON, err := resultCardJSON(display, res)
	if err != nil {
		return err
	}
	return t.patchCard(ctx, messageID, cardJSON)
}

// SendApprovalCard issues the card for one waiting instance, sends it to
// the target chat, and records the message it went out in, which makes the
// card clickable. When the waiting instance already has a live card, it is
// not sent again: one wait carries one card, wherever the restart happened.
func (t *Transport) SendApprovalCard(ctx context.Context, w WaitingInstance, display CardDisplay) error {
	return t.issueCard(ctx, w, display, func(reference string) (string, error) {
		return approvalCardJSON(reference, display)
	})
}

// SendWebDecisionCard issues the card for one waiting instance whose
// approval must be decided in the web UI: it names what waits and why, and
// carries no buttons. One wait carries one card, as for a card with
// buttons, and the card is closed when the wait ends.
func (t *Transport) SendWebDecisionCard(ctx context.Context, w WaitingInstance, display CardDisplay, reason string) error {
	return t.issueCard(ctx, w, display, func(string) (string, error) {
		return webDecisionCardJSON(display, reason)
	})
}

// issueCard issues the card of one waiting instance, renders it, sends it,
// and records the message it went out in.
func (t *Transport) issueCard(ctx context.Context, w WaitingInstance, display CardDisplay, render func(reference string) (string, error)) error {
	if !w.Target.complete() || w.ID == "" {
		return errors.New("send the approval card: the waiting instance needs workflow, run, attempt, step, and an ID")
	}
	scope := DefaultScope(t.cfg.AppID, t.cfg.TenantKey, t.cfg.ChatID, string(t.cfg.Domain))
	if t.cfg.Resolve != nil {
		selected, err := t.cfg.Resolve(ctx, w.Target)
		if err != nil {
			return err
		}
		if selected.AppID != scope.AppID || selected.TenantKey != scope.TenantKey || selected.Platform != scope.Platform {
			return errRejected
		}
		scope = selected
	}
	if !scope.complete() {
		return errors.New("send the approval card: the transport needs a tenant, an app, and a chat")
	}
	card, err := t.cfg.Issuer.Issue(ctx, scope, w, t.cfg.CardValidity)
	if err != nil {
		return fmt.Errorf("send the approval card: %w", err)
	}
	live, err := t.cfg.Cards.SentMessage(ctx, card.Reference)
	switch {
	case err == nil && live != "":
		return nil
	case err != nil && !errors.Is(err, ErrNotFound):
		return fmt.Errorf("send the approval card: read the sent message: %w", err)
	}
	cardJSON, err := render(card.Reference)
	if err != nil {
		return fmt.Errorf("send the approval card: %w", err)
	}
	messageID, err := t.sendCard(ctx, scope, card.Reference, cardJSON)
	if err != nil {
		return fmt.Errorf("send the approval card: %w", err)
	}
	if err := t.cfg.Cards.MarkSent(ctx, card.Reference, messageID); err != nil {
		// The card went out, but its message was not recorded, so the card
		// can never be clicked and sending again would stack a second
		// copy. Leave it and report.
		return fmt.Errorf("send the approval card: record the sent message: %w", err)
	}
	t.remember(card.Reference, display)
	return nil
}

// maxRememberedDisplays bounds how many cards' content the transport keeps
// in memory. When it is full, the oldest entries go, and the result card of
// an evicted card is rendered from the store's binding instead.
const maxRememberedDisplays = 1024

// remember keeps what a card sent in this process showed, so its result
// card names the workflow and step again.
func (t *Transport) remember(reference string, d CardDisplay) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if _, ok := t.sent[reference]; !ok {
		t.sentOrder = append(t.sentOrder, reference)
	}
	t.sent[reference] = d
	for len(t.sentOrder) > maxRememberedDisplays {
		delete(t.sent, t.sentOrder[0])
		t.sentOrder = t.sentOrder[1:]
	}
}

// displayFor rebuilds what a card showed: from what this process sent when
// it knows, from the store's binding otherwise.
func (t *Transport) displayFor(ctx context.Context, reference string) CardDisplay {
	t.mu.Lock()
	d, ok := t.sent[reference]
	t.mu.Unlock()
	if ok {
		return d
	}
	d = CardDisplay{Title: defaultCardTitle}
	if b, err := t.cfg.Cards.Binding(ctx, reference); err == nil {
		if t.cfg.StoredDisplay != nil {
			return t.cfg.StoredDisplay(b.Waiting)
		}
		d.Workflow = b.Waiting.Target.DAGName
		d.Step = b.Waiting.Target.StepName
	}
	return d
}

// sendCard sends one card at the configured pace and returns the message it
// became.
func (t *Transport) sendCard(ctx context.Context, scope Scope, reference, cardJSON string) (string, error) {
	var messageID string
	err := t.withSendRetries(ctx, func(ctx context.Context) error {
		var id string
		var err error
		if client, ok := t.msgs.(interface {
			SendBoundCard(context.Context, Scope, string, string) (string, error)
		}); ok {
			id, err = client.SendBoundCard(ctx, scope, reference, cardJSON)
		} else if scope.OpenID != "" {
			client, ok := t.msgs.(interface {
				SendMessage(context.Context, string, string, string, string) (string, error)
			})
			if !ok {
				return errRejected
			}
			id, err = client.SendMessage(ctx, "open_id", scope.OpenID, "interactive", cardJSON)
		} else {
			id, err = t.msgs.SendCard(ctx, scope.ChatID, cardJSON)
		}
		if err != nil {
			return err
		}
		messageID = id
		return nil
	})
	if err != nil {
		return "", fmt.Errorf("send the card: %w", err)
	}
	if messageID == "" {
		return "", errors.New("send the card: Feishu returned no message ID")
	}
	return messageID, nil
}

// patchCard updates one card at the configured pace.
func (t *Transport) patchCard(ctx context.Context, messageID, cardJSON string) error {
	if err := t.withSendRetries(ctx, func(ctx context.Context) error {
		return t.msgs.PatchCard(ctx, messageID, cardJSON)
	}); err != nil {
		return fmt.Errorf("update the card: %w", err)
	}
	return nil
}

// withSendRetries runs one card send or update with bounded tries. Only
// transient failures are tried again — a paced-out rate limit, a network
// failure — and only the send or update is: a decision is never retried, so
// a failed card update can never decide an approval twice.
func (t *Transport) withSendRetries(ctx context.Context, op func(context.Context) error) error {
	var err error
	for attempt := 0; attempt < t.cfg.SendAttempts; attempt++ {
		if attempt > 0 {
			if sleepErr := t.sleep(ctx, sendBackoff(attempt)); sleepErr != nil {
				return sleepErr
			}
		}
		if waitErr := t.limiter.wait(ctx); waitErr != nil {
			return waitErr
		}
		err = op(ctx)
		if err == nil {
			return nil
		}
		if !transientSendError(err) {
			return err
		}
	}
	return err
}

// sendBackoff is the wait before the next try of a send or update that
// failed transiently. It doubles and never grows past its cap.
func sendBackoff(attempt int) time.Duration {
	backoff := sendRetryBackoff << (attempt - 1)
	if backoff > maxSendRetryBackoff || backoff <= 0 {
		return maxSendRetryBackoff
	}
	return backoff
}

// transientSendError reports whether the same card send or update may
// succeed later. Failures the message adapter marks transient — rate
// limits, timeouts, network errors — are retried; a message Feishu
// rejected is not.
func transientSendError(err error) bool {
	var apiErr *apiError
	return errors.As(err, &apiErr) && apiErr.Transient
}

// apiError is a Feishu API failure the message adapter reports. Code is the
// error code Feishu answered with, zero when the call never got that far.
// Its text is safe to log and never carries credentials.
type apiError struct {
	// Code is the Feishu error code, zero when the API did not answer.
	Code int
	// Msg is what Feishu said, or a plain word for a failure before it.
	Msg string
	// Transient says whether the same call may succeed later.
	Transient bool
}

func (e *apiError) Error() string {
	msg := e.Msg
	if msg == "" {
		msg = "the call to Feishu failed"
	}
	if e.Code == 0 {
		return "feishu api call failed: " + msg
	}
	return fmt.Sprintf("feishu api call failed: code %d, msg %q", e.Code, msg)
}

// sleepContext waits d, or until ctx ends, whichever comes first.
func sleepContext(ctx context.Context, d time.Duration) error {
	if d <= 0 {
		return ctx.Err()
	}
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-timer.C:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// rateLimiter paces the transport's card sends and updates with a token
// bucket. Feishu rate limits the IM API per app and per chat; sending at a
// pace of our own costs less than learning the limit from rejections.
type rateLimiter struct {
	mu     sync.Mutex
	rate   float64
	burst  float64
	tokens float64
	last   time.Time
	now    func() time.Time
	sleep  func(context.Context, time.Duration) error
}

func newRateLimiter(rate float64, burst int, now func() time.Time, sleep func(context.Context, time.Duration) error) *rateLimiter {
	return &rateLimiter{
		rate:   rate,
		burst:  float64(burst),
		tokens: float64(burst),
		last:   now(),
		now:    now,
		sleep:  sleep,
	}
}

// wait blocks until one token is due or ctx ends.
func (l *rateLimiter) wait(ctx context.Context) error {
	for {
		l.mu.Lock()
		now := l.now()
		if !now.Before(l.last) {
			l.tokens = min(l.burst, l.tokens+now.Sub(l.last).Seconds()*l.rate)
			l.last = now
		}
		if l.tokens >= 1 {
			l.tokens--
			l.mu.Unlock()
			return nil
		}
		need := time.Duration((1 - l.tokens) / l.rate * float64(time.Second))
		l.mu.Unlock()
		if err := l.sleep(ctx, need); err != nil {
			return err
		}
	}
}
