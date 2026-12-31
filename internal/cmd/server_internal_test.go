// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package cmd

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/cloudreport"
	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/eventstore"
	"github.com/dagucloud/dagu/v2/internal/license"
	"github.com/dagucloud/dagu/v2/internal/persis"
	"github.com/dagucloud/dagu/v2/internal/service/resource"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestStartupBanner(t *testing.T) {
	const url = "http://localhost:8080/dagu"
	for _, setup := range []bool{true, false} {
		var out strings.Builder
		banner := startupBanner{version: "v2.1.0", url: url, dagsDir: "/srv/dags", setupRequired: setup}
		banner.write(&out)

		assert.Contains(t, out.String(), "Dagu v2.1.0 is ready")
		assert.Contains(t, out.String(), "Web UI:  "+url+"\n")
		assert.Contains(t, out.String(), "DAGs:    /srv/dags")
		if setup {
			assert.Contains(t, out.String(), "create the admin account at "+url+"/setup")
		} else {
			assert.NotContains(t, out.String(), "Setup:")
		}
		assert.NotContains(t, out.String(), "/license")
		assert.NotContains(t, out.String(), "Alerts:")
	}
}

// The banner reflects both terminal switches and the authentication mode.
func TestTunnelTerminal(t *testing.T) {
	tests := []struct {
		name          string
		mode          config.AuthMode
		hostShell     bool
		allowTerminal bool
		want          string
	}{
		{name: "NoBuiltinAuth", mode: config.AuthModeBasic, hostShell: true, allowTerminal: true, want: "Disabled"},
		{name: "Defaults", mode: config.AuthModeBuiltin, want: "Disabled"},
		{name: "HostShellNotThroughTunnel", mode: config.AuthModeBuiltin, hostShell: true, want: "Disabled"},
		{name: "AllowTerminalWithoutHostShell", mode: config.AuthModeBuiltin, allowTerminal: true, want: "Disabled"},
		{name: "HostShellThroughTunnel", mode: config.AuthModeBuiltin, hostShell: true, allowTerminal: true, want: "Enabled"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cfg := &config.Config{}
			cfg.Server.Auth.Mode = tt.mode
			cfg.Server.Terminal.Enabled = tt.hostShell
			cfg.Tunnel.AllowTerminal = tt.allowTerminal
			assert.Equal(t, tt.want, tunnelTerminal(cfg))
		})
	}
}

func TestStopLocalAgentSessionCleanupHonorsShutdownContext(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	done := make(chan struct{})
	result := make(chan error, 1)
	go func() {
		result <- stopLocalAgentSessionCleanup(ctx, func() {}, done, nil)
	}()

	// The bound only ends a cleanup that ignores the context; a loaded
	// runner can take far longer than a few milliseconds to run the call.
	select {
	case err := <-result:
		require.ErrorIs(t, err, context.Canceled)
	case <-time.After(10 * time.Second):
		close(done)
		<-result
		t.Fatal("agent session cleanup did not honor the shutdown context")
	}
}

// The reporter runs whenever a license manager does: so that an
// administrator can choose a level later, and, when configuration fixes off,
// so that Dagu Console can be told once that the server no longer reports.
func TestStartCloudReport(t *testing.T) {
	newContext := func(report config.ReportLevel) *Context {
		cfg := &config.Config{Cloud: config.CloudConfig{Report: report}}
		cfg.Paths.DataDir = t.TempDir()
		return &Context{Context: t.Context(), Config: cfg, LicenseManager: license.NewTestManager()}
	}

	for _, level := range []config.ReportLevel{"", config.ReportOff, config.ReportHealth, config.ReportRuns} {
		t.Run("level "+string(level), func(t *testing.T) {
			ctx := newContext(level)
			reporter := startCloudReport(ctx, newCloudReportMonitoring(ctx), newCloudAccess(ctx), resource.NewService(ctx.Config), cloudreport.Audit{}, nil)
			require.NotNil(t, reporter)
			reporter.Stop()
		})
	}

	t.Run("no license manager", func(t *testing.T) {
		ctx := newContext("")
		ctx.LicenseManager = nil
		monitoring := newCloudReportMonitoring(ctx)
		require.Nil(t, monitoring)
		require.Nil(t, newCloudAccess(ctx))
		require.Nil(t, startCloudReport(ctx, monitoring, nil, nil, cloudreport.Audit{}, nil))
	})
}

// The audit shipper starts only at a level that sends, with local audit on
// and a license manager; otherwise nothing reads the audit files.
func TestStartCloudAudit(t *testing.T) {
	newContext := func(level config.AuditLevel) *Context {
		cfg := &config.Config{Cloud: config.CloudConfig{Audit: level}}
		cfg.Server.Audit.Enabled = true
		cfg.Paths.DataDir = t.TempDir()
		cfg.Paths.AdminLogsDir = t.TempDir()
		return &Context{Context: t.Context(), Config: cfg, LicenseManager: license.NewConnectedTestManager(license.FeatureAudit)}
	}
	stateFile := func(ctx *Context) string {
		return filepath.Join(ctx.Config.Paths.DataDir, "cloud", "audit-state.json")
	}

	t.Run("sends", func(t *testing.T) {
		ctx := newContext(config.AuditChanges)
		shipper := startCloudAudit(ctx, nil)
		require.NotNil(t, shipper)
		defer shipper.Stop()
		require.Eventually(t, func() bool {
			_, err := os.Stat(stateFile(ctx))
			return err == nil
		}, 5*time.Second, 10*time.Millisecond, "the shipper saves where it starts")
	})

	for name, ctx := range map[string]*Context{
		"unset": newContext(""),
		"off":   newContext(config.AuditOff),
		"audit off": func() *Context {
			ctx := newContext(config.AuditAll)
			ctx.Config.Server.Audit.Enabled = false
			return ctx
		}(),
		"no license": func() *Context { ctx := newContext(config.AuditAll); ctx.LicenseManager = nil; return ctx }(),
	} {
		t.Run(name, func(t *testing.T) {
			require.Nil(t, startCloudAudit(ctx, nil))
			_, err := os.Stat(filepath.Dir(stateFile(ctx)))
			require.ErrorIs(t, err, os.ErrNotExist)
		})
	}
}

// recordingShipper records how the command ended the audit shipper.
type recordingShipper struct {
	ended            chan string
	sendUntil, endBy time.Time
}

func (s *recordingShipper) Drain(sendUntil, endBy time.Time) {
	s.sendUntil, s.endBy = sendUntil, endBy
	s.ended <- "drain"
}

func (s *recordingShipper) Stop() { s.ended <- "stop" }

func (*recordingShipper) Backlog(context.Context) (int64, time.Time, bool) {
	return 0, time.Time{}, false
}

// A stop signal drains the audit shipper for the timeout, once the web server
// has stopped or half the send time has passed; anything else stops it at
// once.
func TestWatchCloudAudit(t *testing.T) {
	signal := func(cancel context.CancelCauseFunc) { cancel(shutdownSignalError{signal: syscall.SIGTERM}) }
	// short leaves 20ms to send, so the drain starts 10ms after the signal.
	short := cloudAuditGapTime + 20*time.Millisecond
	watch := func(t *testing.T, webStopped <-chan struct{}, timeout time.Duration) (*recordingShipper, context.CancelCauseFunc, func()) {
		ctx, cancel := context.WithCancelCause(t.Context())
		shipper := &recordingShipper{ended: make(chan string, 1)}
		return shipper, cancel, watchCloudAudit(ctx, webStopped, shipper, timeout)
	}

	t.Run("signal, then the web server stops", func(t *testing.T) {
		webStopped, onWebStopped := closedOnce()
		shipper, cancel, wait := watch(t, webStopped, time.Hour)

		before := time.Now()
		signal(cancel)
		onWebStopped()
		wait()

		assert.Equal(t, "drain", <-shipper.ended)
		assert.Less(t, time.Since(before), time.Second)
		assert.WithinRange(t, shipper.endBy.Add(-time.Hour), before, time.Now())
		assert.Equal(t, cloudAuditGapTime, shipper.endBy.Sub(shipper.sendUntil))
	})

	t.Run("signal, and the web server takes too long", func(t *testing.T) {
		webStopped, _ := closedOnce()
		shipper, cancel, wait := watch(t, webStopped, short)

		signal(cancel)
		wait()

		assert.Equal(t, "drain", <-shipper.ended)
	})

	t.Run("no signal", func(t *testing.T) {
		shipper, cancel, wait := watch(t, nil, short)

		cancel(nil)
		wait()

		assert.Equal(t, "stop", <-shipper.ended)
	})

	t.Run("signal with no time to drain", func(t *testing.T) {
		shipper, cancel, wait := watch(t, nil, 0)

		signal(cancel)
		wait()

		assert.Equal(t, "stop", <-shipper.ended)
	})
}

// The event store and the run history are prepared at every level: an
// administrator can choose runs at any time, and a reporter below runs
// discards where runs stopped being reported.
func TestCloudReportEvents(t *testing.T) {
	runs := persis.NewDAGRunRepository(nil, nil, persis.DAGRunRepositoryOptions{})
	newContext := func(report config.ReportLevel) *Context {
		cfg := &config.Config{Cloud: config.CloudConfig{Report: report}}
		cfg.Paths.DataDir = t.TempDir()
		return &Context{
			Context:     t.Context(),
			Config:      cfg,
			event:       eventstore.New(nil),
			Persistence: Persistence{DAGRunRepository: runs},
		}
	}

	for _, level := range []config.ReportLevel{config.ReportRuns, "", config.ReportHealth, config.ReportOff} {
		events := cloudReportEvents(newContext(level))
		require.NotNil(t, events.Reader)
		require.Equal(t, runs, events.Statuses)
	}
}
