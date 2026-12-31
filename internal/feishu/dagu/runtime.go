// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package dagu

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"sync/atomic"
	"time"

	"github.com/dagucloud/dagu/v2/internal/eventstore"
	"github.com/dagucloud/dagu/v2/internal/feishu"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
)

// Connection states of the Feishu integration as administrators see them.
const (
	// StateStopped is the state before the runtime runs and after it
	// stopped.
	StateStopped = "stopped"
	// StateOff is the state while the integration is enabled but its
	// settings do not validate.
	StateOff = "off"
	// StateUnavailable is the state while the server lacks what the
	// integration needs.
	StateUnavailable = "unavailable"
	// StateConnecting is the state while the long connection is started.
	StateConnecting = "connecting"
	// StateConnected is the state while the long connection runs.
	StateConnected = "connected"
	// StateReconnecting is the state after the long connection returned and
	// before it is up again.
	StateReconnecting = "reconnecting"
)

// Defaults of the runtime when the configuration names no value.
const (
	// DefaultStopTimeout bounds how long Stop waits for the transport to
	// finish the card actions it accepted.
	DefaultStopTimeout = 10 * time.Second
)

// CardSubmit is what a long connection does with one card action event.
type CardSubmit func(ctx context.Context, e feishu.CardEvent) (feishu.CardActionReply, error)

// Config wires the runtime to Dagu and to the Feishu adapters. The
// adapters default to the official SDK ones; tests inject fakes.
type Config struct {
	AcceptLogin   LoginPolicy
	Project       ProjectResolver
	ApprovalScope func(context.Context, feishu.Target, opssettings.FeishuSettings) (feishu.Scope, error)
	// API applies step decisions and checks the matched users' rights.
	API StepDecider
	// Runs reads the runs and Users the stored users.
	Runs  Runs
	Users Users
	// Events is the run event store. Nil means the server records no run
	// events, so the runtime reports itself unavailable and does not start.
	Events *eventstore.Service
	// StorePath is the file of the card store.
	StorePath string
	// Settings returns the Feishu settings in force. Nil reads the
	// operations settings.
	Settings Settings
	// PublicURL is the web UI's address, or empty.
	PublicURL func() string
	// Domain is the official Feishu endpoint of the tenant. The default
	// is feishu.DomainFeishu.
	Domain feishu.Domain

	// LookupEmail resolves the operator using the app's contact directory.
	LookupEmail EmailLookup
	// Probe checks the app credentials. Nil uses feishu.Probe.
	Probe func(ctx context.Context, appID, appSecret string, domain feishu.Domain) error
	// Messages builds the Feishu IM API. Nil uses feishu.NewSDKMessages.
	Messages func(appID, appSecret string, domain feishu.Domain) feishu.MessageAPI
	// Connection builds the Feishu long connection. Nil uses
	// feishu.NewSDKConnection.
	Connection func(appID, appSecret string, domain feishu.Domain, submit CardSubmit) (feishu.LongConnection, error)

	// PollInterval and PurgeInterval tune the monitor. Zero means the
	// monitor's defaults.
	PollInterval  time.Duration
	PurgeInterval time.Duration
	// CardValidity is how long a card stays usable. Zero means
	// feishu.DefaultCardValidity.
	CardValidity time.Duration
	// StopTimeout bounds how long Stop waits for accepted card actions.
	// Zero means DefaultStopTimeout.
	StopTimeout time.Duration

	// Watch reports every committed change of the operations settings.
	// Nil uses opssettings.Watch.
	Watch func(fn func(opssettings.Change)) (stop func())
	// Logger logs the runtime's failures. Nil means the default logger.
	Logger *slog.Logger
	// Now tells the runtime the time. Nil means the system clock.
	Now func() time.Time
}

// Runtime runs the Feishu approval integration for the server: it follows
// the operations settings, runs the long connection and the card monitor
// while the integration is enabled, restarts them when the app or the chat
// changes, and stops them when it is disabled. It is independent of the
// approvals that come from Dagu Cloud: nothing here asks that service, and
// a Feishu connection that is down leaves the web UI untouched, because the
// web UI never depends on it.
type Runtime struct {
	cfg           Config
	log           *slog.Logger
	store         feishu.Store
	source        *Source
	routesChanged chan struct{}

	// settings is the settings in force, or the error that says they
	// cannot be used. The watcher keeps it current.
	settings atomic.Pointer[settingsSnapshot]

	status atomic.Pointer[opssettings.FeishuStatus]

	mu         sync.Mutex
	transport  transportStopper
	monitor    *monitorHandle
	cancel     context.CancelFunc
	connection string // app and chat the transport serves
}

type settingsSnapshot struct {
	settings opssettings.FeishuSettings
	err      error
}

type monitorHandle struct {
	cancel context.CancelFunc
	done   <-chan struct{}
}

type transportStopper interface {
	Stop(context.Context) error
}

// New opens the card store and builds the runtime. Nothing connects until
// Run.
func New(cfg Config) (*Runtime, error) {
	switch {
	case cfg.API == nil:
		return nil, errors.New("the Feishu runtime needs the API")
	case cfg.Runs == nil:
		return nil, errors.New("the Feishu runtime needs the DAG-run repository")
	case cfg.Users == nil:
		return nil, errors.New("the Feishu runtime needs the user directory")
	case cfg.StorePath == "":
		return nil, errors.New("the Feishu runtime needs the card store path")
	}
	if cfg.Settings == nil {
		cfg.Settings = LoadSettings
	}
	if cfg.Domain == "" {
		cfg.Domain = feishu.DomainFeishu
	}
	if cfg.Logger == nil {
		cfg.Logger = slog.Default()
	}
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	if cfg.StopTimeout <= 0 {
		cfg.StopTimeout = DefaultStopTimeout
	}
	store, err := feishu.NewFileStore(cfg.StorePath)
	if err != nil {
		return nil, fmt.Errorf("open the Feishu card store: %w", err)
	}
	r := &Runtime{cfg: cfg, log: cfg.Logger, store: store, routesChanged: make(chan struct{}, 1)}
	if cfg.LookupEmail == nil {
		cfg.LookupEmail = func(ctx context.Context, s opssettings.FeishuSettings, openID string) (string, error) {
			email, err := feishu.OperatorEmail(ctx, s.AppID, s.AppSecret, r.domain(s), openID)
			if err != nil {
				if errors.Is(err, feishu.ErrUnbound) {
					r.log.Warn("Feishu approval denied: no active operator with a readable email")
				} else {
					r.log.Warn("Feishu contact lookup failed. Check application permissions and directory visibility.")
				}
			}
			return email, err
		}
	}
	r.source = &Source{Routed: true, AcceptLogin: cfg.AcceptLogin, LookupEmail: cfg.LookupEmail, Runs: cfg.Runs, Users: cfg.Users, API: cfg.API, Settings: r.current, Project: cfg.Project}
	r.status.Store(&opssettings.FeishuStatus{State: StateStopped})
	return r, nil
}

// Status reports the connection state to administrators. It never carries
// the app secret, a token, or anything a card shows.
func (r *Runtime) Status() opssettings.FeishuStatus { return *r.status.Load() }

// current returns the settings the watcher last read.
func (r *Runtime) current() (opssettings.FeishuSettings, error) {
	s := r.settings.Load()
	if s == nil {
		return opssettings.FeishuSettings{}, errors.New("the Feishu settings were not read")
	}
	return s.settings, s.err
}

// Probe checks the credentials of a settings draft with Feishu. It sends
// no message, and its error names neither the secret nor Feishu's words.
func (r *Runtime) Probe(ctx context.Context, s opssettings.FeishuSettings) error {
	probe := r.cfg.Probe
	if probe == nil {
		probe = feishu.Probe
	}
	return probe(ctx, s.AppID, s.AppSecret, r.domain(s))
}

// Run runs the integration until ctx ends. It reads the settings at start
// and after every change to them, and starts, restarts, or stops the
// connection and the monitor accordingly. A failure to connect is logged
// and reported in the status; it never stops Run.
func (r *Runtime) Run(ctx context.Context) {
	watch := r.cfg.Watch
	if watch == nil {
		watch = opssettings.Watch
	}
	changes := make(chan struct{}, 1)
	stopWatch := watch(func(change opssettings.Change) {
		if change.Kind != opssettings.FeishuKind {
			return
		}
		r.readSettings()
		select {
		case changes <- struct{}{}:
		default:
		}
	})
	defer stopWatch()
	r.readSettings()
	r.apply(ctx)

	for {
		select {
		case <-ctx.Done():
			r.halt(context.WithoutCancel(ctx))
			return
		case <-changes:
			r.apply(ctx)
		}
	}
}

// readSettings reads the settings into the snapshot the sources answer
// from.
func (r *Runtime) readSettings() {
	s, err := r.cfg.Settings()
	r.settings.Store(&settingsSnapshot{settings: s, err: err})
}

// apply starts, restarts, or stops the connection and the monitor for the
// settings in force.
func (r *Runtime) apply(ctx context.Context) {
	s, err := r.current()
	if err != nil {
		r.halt(ctx)
		r.status.Store(&opssettings.FeishuStatus{State: StateOff, Detail: "The Feishu settings do not validate; fix them in Operations settings."})
		return
	}
	if r.cfg.Events == nil {
		r.halt(ctx)
		if ctx.Err() != nil {
			return
		}
		r.status.Store(&opssettings.FeishuStatus{State: StateUnavailable, Detail: "This server records no run events, so it cannot send approval cards."})
		return
	}
	// Routes and SSO account changes take effect without reconnecting.
	target := connectionKey(s, r.domain(s))
	r.mu.Lock()
	running := r.transport != nil && r.connection == target
	r.mu.Unlock()
	if running {
		select {
		case r.routesChanged <- struct{}{}:
		default:
		}
		return
	}
	r.halt(ctx)
	if err := r.start(ctx, s); err != nil {
		r.log.Warn("Failed to start the Feishu approval integration", slog.String("error", err.Error()))
		r.status.Store(&opssettings.FeishuStatus{State: StateOff, Detail: "The Feishu connection could not start; check the server log."})
	}
}

// start builds and starts the transport and the monitor for the settings.
func (r *Runtime) start(parent context.Context, s opssettings.FeishuSettings) error {
	ctx, cancel := context.WithCancel(parent)
	resolve := func(call context.Context, t feishu.Target) (feishu.Scope, error) {
		latest, err := r.current()
		chat, allowed := latest.ApprovalChat(t.Project, t.ProjectID, t.DAGName, t.StepName)
		if err != nil || ctx.Err() != nil || connectionKey(latest, r.domain(latest)) != connectionKey(s, r.domain(s)) || !allowed {
			return feishu.Scope{}, nil
		}
		latest.Platform = string(r.domain(latest))
		scope := r.cfg.ApprovalScope
		if t.ProjectID != "" || t.Project != "" {
			p, err := r.cfg.Project.lookup(call, t.Project, t.ProjectID)
			if err != nil {
				return feishu.Scope{}, err
			}
			scope = p.ApprovalScope
		}
		if scope != nil {
			return scope(call, t, latest)
		}
		return feishu.DefaultScope(latest.AppID, chat, latest.Platform), nil
	}
	decisions, err := feishu.NewDecisionService(feishu.Config{
		Active: func(call context.Context, b feishu.Binding) bool {
			scope, err := resolve(call, b.Waiting.Target)
			if err != nil || scope != b.Scope {
				return false
			}
			current, err := r.store.LatestBinding(call, b.Waiting.ID)
			return err == nil && current.Reference == b.Reference
		},
		Approvals:    r.source,
		Directory:    r.source,
		Permissions:  r.source,
		Decider:      &Decider{API: r.cfg.API, Project: r.cfg.Project},
		Store:        r.store,
		Now:          r.cfg.Now,
		CardValidity: r.cfg.CardValidity,
	})
	if err != nil {
		cancel()
		return err
	}
	var transport *feishu.Transport
	connection, err := r.newConnection(s, func(ctx context.Context, e feishu.CardEvent) (feishu.CardActionReply, error) {
		return transport.HandleCardAction(ctx, e)
	})
	if err != nil {
		cancel()
		return err
	}
	transport, err = feishu.NewTransport(feishu.TransportConfig{
		StoredDisplay: func(w feishu.WaitingInstance) feishu.CardDisplay {
			return reviewDisplay("", w, r.cfg.PublicURL, r.cfg.Project != nil)
		},
		Resolve:      resolve,
		AppID:        s.AppID,
		AppSecret:    s.AppSecret,
		ChatID:       s.ChatID,
		CardValidity: r.cfg.CardValidity,
		Domain:       r.domain(s),
		Decisions:    decisions,
		Issuer:       decisions,
		Cards:        r.store,
		MessageAPI:   r.messages(s),
		Connection:   &observedConnection{LongConnection: connection, state: func(up bool) { r.connectionState(ctx, up) }},
		Now:          r.cfg.Now,
	})
	if err != nil {
		cancel()
		return err
	}
	r.status.Store(&opssettings.FeishuStatus{State: StateConnecting, Detail: "Connecting to Feishu."})
	if err := transport.Start(ctx); err != nil {
		cancel()
		return err
	}
	base := MonitorConfig{
		projectsEnabled: r.cfg.Project != nil,
		Resolve:         resolve,
		Events:          r.cfg.Events,
		Waits:           r.source,
		Cards:           feishu.ProjectStore(r.store, "", ""),
		Sender:          transport,
		Settings: func() (opssettings.FeishuSettings, error) {
			latest, err := r.current()
			if err != nil || connectionKey(latest, r.domain(latest)) != connectionKey(s, r.domain(s)) {
				return opssettings.FeishuSettings{}, errors.New("Feishu connection settings changed")
			}
			return latest, nil
		},
		PublicURL:     r.cfg.PublicURL,
		PollInterval:  r.cfg.PollInterval,
		PurgeInterval: r.cfg.PurgeInterval,
		Logger:        r.log,
		Now:           r.cfg.Now,
	}
	monitor, err := NewMonitor(base)
	if err != nil {
		_ = transport.Stop(context.WithoutCancel(ctx))
		cancel()
		return err
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		r.runMonitors(ctx, monitor, base)
	}()

	r.mu.Lock()
	r.transport, r.monitor, r.cancel = transport, &monitorHandle{cancel: cancel, done: done}, cancel
	r.connection = connectionKey(s, r.domain(s))
	r.mu.Unlock()
	r.log.Info("Feishu approvals started", slog.String("app_id", s.AppID))
	return nil
}

func (r *Runtime) messages(s opssettings.FeishuSettings) feishu.MessageAPI {
	if r.cfg.Messages != nil {
		return r.cfg.Messages(s.AppID, s.AppSecret, r.domain(s))
	}
	return feishu.NewSDKMessages(s.AppID, s.AppSecret, r.domain(s))
}

func (r *Runtime) newConnection(s opssettings.FeishuSettings, submit CardSubmit) (feishu.LongConnection, error) {
	if r.cfg.Connection != nil {
		return r.cfg.Connection(s.AppID, s.AppSecret, r.domain(s), submit)
	}
	return feishu.NewSDKConnection(s.AppID, s.AppSecret, r.domain(s), submit)
}

// connectionKey names what a running connection serves: everything a
// change of which needs a new connection.
func connectionKey(s opssettings.FeishuSettings, domain feishu.Domain) string {
	return s.AppID + "\x00" + s.ChatID + "\x00" + s.AppSecret + "\x00" + string(domain)
}

// connectionState records whether the long connection is running.
func (r *Runtime) connectionState(ctx context.Context, running bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if ctx.Err() != nil {
		return
	}
	if running {
		r.status.Store(&opssettings.FeishuStatus{State: StateConnected, Detail: "Long connection to Feishu is running."})
		return
	}
	r.status.Store(&opssettings.FeishuStatus{State: StateReconnecting, Detail: "The long connection to Feishu dropped; reconnecting."})
}

// halt stops the monitor and the transport, waiting for the card actions
// the transport accepted or until ctx ends.
func (r *Runtime) halt(ctx context.Context) {
	defer r.status.Store(&opssettings.FeishuStatus{State: StateStopped})
	r.mu.Lock()
	transport, monitor, cancel := r.transport, r.monitor, r.cancel
	r.transport, r.monitor, r.cancel, r.connection = nil, nil, nil, ""
	if cancel != nil {
		cancel()
	}
	r.mu.Unlock()
	if cancel == nil {
		return
	}
	if r.cfg.StopTimeout > 0 {
		bounded, stop := context.WithTimeout(ctx, r.cfg.StopTimeout)
		defer stop()
		ctx = bounded
	}
	if monitor != nil {
		select {
		case <-monitor.done:
		case <-ctx.Done():
		}
	}
	if transport != nil {
		stopCtx, stopCancel := context.WithTimeout(ctx, r.cfg.StopTimeout)
		defer stopCancel()
		if err := transport.Stop(stopCtx); err != nil {
			r.log.Warn("Feishu approval transport did not stop in time", slog.String("error", err.Error()))
		}
	}
}

// Stop halts the integration. Run keeps running to follow the settings;
// cancel its context to end it.
func (r *Runtime) Stop(ctx context.Context) { r.halt(ctx) }

// observedConnection tells the runtime when the long connection runs.
type observedConnection struct {
	feishu.LongConnection
	state func(running bool)
}

func (c *observedConnection) Start(ctx context.Context) error {
	defer c.state(false)
	if conn, ok := c.LongConnection.(interface {
		StartObserved(context.Context, func(bool)) error
	}); ok {
		return conn.StartObserved(ctx, c.state)
	}
	c.state(true)
	return c.LongConnection.Start(ctx)
}

func (r *Runtime) domain(s opssettings.FeishuSettings) feishu.Domain {
	if s.Platform != "" {
		return feishu.Domain(s.Platform)
	}
	return r.cfg.Domain
}
