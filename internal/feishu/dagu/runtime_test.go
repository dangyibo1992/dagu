// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package dagu

import (
	"context"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/opssettings"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type recordingTransport struct {
	calls  atomic.Int32
	ctxErr atomic.Value
}

func (t *recordingTransport) Stop(ctx context.Context) error {
	t.calls.Add(1)
	t.ctxErr.Store(ctx.Err())
	return nil
}

// A monitor that does not finish must not prevent transport cleanup.
func TestStopAfterMonitorTimeout(t *testing.T) {
	t.Parallel()

	transport := &recordingTransport{}
	var cancelled atomic.Bool
	r := &Runtime{
		transport: transport,
		monitor:   &monitorHandle{done: make(chan struct{})},
		cancel:    func() { cancelled.Store(true) },
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()

	done := make(chan struct{})
	go func() {
		defer close(done)
		r.Stop(ctx)
	}()

	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("Stop did not return after its context expired")
	}
	assert.True(t, cancelled.Load())
	assert.Equal(t, int32(1), transport.calls.Load())
	assert.ErrorIs(t, transport.ctxErr.Load().(error), context.DeadlineExceeded)
	assert.Equal(t, StateStopped, r.Status().State)
}

func TestRunCancelWithoutEvents(t *testing.T) {
	f := newFixture(t)
	watchStopped := make(chan struct{})
	r, err := New(Config{
		API:       f.api,
		Runs:      f.runs,
		Users:     f.auth,
		StorePath: filepath.Join(t.TempDir(), "cards.json"),
		Settings: func() (opssettings.FeishuSettings, error) {
			return opssettings.FeishuSettings{}, nil
		},
		Watch: func(func(opssettings.Change)) func() {
			return func() { close(watchStopped) }
		},
	})
	require.NoError(t, err)

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		r.Run(ctx)
	}()
	require.Eventually(t, func() bool {
		return r.Status().State == StateUnavailable
	}, time.Second, time.Millisecond)

	cancel()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("Run did not return after cancellation")
	}
	select {
	case <-watchStopped:
	default:
		t.Fatal("Run returned without stopping the settings watcher")
	}
	assert.Equal(t, StateStopped, r.Status().State)
}

func TestLateConnectionStateCannotOverwriteCurrentStatus(t *testing.T) {
	r := &Runtime{}
	old, cancel := context.WithCancel(t.Context())
	r.cancel = cancel
	r.connectionState(old, true)
	require.Equal(t, StateConnected, r.Status().State)
	r.Stop(t.Context())
	r.connectionState(old, true)
	require.Equal(t, StateStopped, r.Status().State)
	r.connectionState(t.Context(), true)
	r.connectionState(old, false)
	require.Equal(t, StateConnected, r.Status().State)
}
