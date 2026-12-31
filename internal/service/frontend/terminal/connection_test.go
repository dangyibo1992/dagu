// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package terminal

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/dagucloud/dagu/v2/internal/audit"
	"github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type submissionRecorder struct {
	audit.Store
	entries []*audit.Entry
}

func (s *submissionRecorder) Append(_ context.Context, entry *audit.Entry) error {
	s.entries = append(s.entries, entry)
	return nil
}

func TestTerminalSubmissionMetadata(t *testing.T) {
	t.Parallel()
	c := Connection{ID: "session", User: &auth.User{ID: "1", Username: "alice"}}
	store := &submissionRecorder{}
	service := audit.New(store)
	c.trackCommandInput(service, []byte("x\b\rdiscard\x03\n\x1b[A\r"))
	require.Empty(t, store.entries)
	c.trackCommandInput(service, []byte("private"))
	c.trackCommandInput(service, []byte(" password\r\n"))
	require.Len(t, store.entries, 1)
	assert.Equal(t, "received", store.entries[0].Result)
	assert.JSONEq(t, `{"connection_id":"session"}`, store.entries[0].Details)
	assert.Zero(t, c.inputLength)
}

func TestMergeSessionContext_CancelsWhenEitherContextEnds(t *testing.T) {
	t.Parallel()

	t.Run("RequestContext", func(t *testing.T) {
		requestCtx, cancelRequest := context.WithCancel(context.Background())
		managerCtx := t.Context()

		ctx, cancel := mergeSessionContext(requestCtx, managerCtx)
		defer cancel()

		cancelRequest()
		waitForContextDone(t, ctx)
	})

	t.Run("ManagerContext", func(t *testing.T) {
		requestCtx := t.Context()
		managerCtx, cancelManager := context.WithCancel(context.Background())

		ctx, cancel := mergeSessionContext(requestCtx, managerCtx)
		defer cancel()

		cancelManager()
		waitForContextDone(t, ctx)
	})
}

func TestConnection_ClassifyWebSocketError(t *testing.T) {
	t.Parallel()

	t.Run("Shutdown", func(t *testing.T) {
		ctx, cancel := context.WithCancel(context.Background())
		cancel()

		event := classifyWebSocketEvent(ctx, context.Canceled, websocketOpRead)
		assert.Equal(t, terminalEndReasonShutdown, event.reason)
		assert.NoError(t, event.err)
	})

	t.Run("ClientClose", func(t *testing.T) {
		event := classifyWebSocketEvent(context.Background(), websocket.CloseError{
			Code: websocket.StatusNormalClosure,
		}, websocketOpRead)
		assert.Equal(t, terminalEndReasonClientClose, event.reason)
		assert.NoError(t, event.err)
	})

	t.Run("Disconnect", func(t *testing.T) {
		event := classifyWebSocketEvent(context.Background(), errors.New("network drop"), websocketOpRead)
		assert.Equal(t, terminalEndReasonDisconnect, event.reason)
		assert.NoError(t, event.err)
	})
}

func TestConnection_ClassifyWebSocketWriteError(t *testing.T) {
	t.Parallel()

	t.Run("ExpectedDisconnect", func(t *testing.T) {
		event := classifyWebSocketEvent(context.Background(), net.ErrClosed, websocketOpWrite)
		assert.Equal(t, terminalEndReasonDisconnect, event.reason)
		assert.NoError(t, event.err)
	})

	t.Run("CloseFrame", func(t *testing.T) {
		event := classifyWebSocketEvent(context.Background(), websocket.CloseError{
			Code: websocket.StatusAbnormalClosure,
		}, websocketOpWrite)
		assert.Equal(t, terminalEndReasonDisconnect, event.reason)
		assert.NoError(t, event.err)
	})

	t.Run("UnexpectedWriteError", func(t *testing.T) {
		errBoom := errors.New("boom")
		event := classifyWebSocketEvent(context.Background(), errBoom, websocketOpWrite)
		assert.Equal(t, terminalEndReasonDisconnect, event.reason)
		require.Error(t, event.err)
		assert.ErrorIs(t, event.err, errBoom)
	})

	t.Run("EOF", func(t *testing.T) {
		event := classifyWebSocketEvent(context.Background(), io.EOF, websocketOpWrite)
		assert.Equal(t, terminalEndReasonDisconnect, event.reason)
		assert.NoError(t, event.err)
	})
}

func TestConnection_ShouldSuppressPTYReadErrorOnCanceledContext(t *testing.T) {
	t.Parallel()

	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	conn := &Connection{}
	assert.True(t, conn.shouldSuppressPTYReadError(ctx, os.ErrDeadlineExceeded, make(chan struct{})))
}

func TestConnection_InterruptTransportUsesExpectedWebSocketCloseMode(t *testing.T) {
	t.Parallel()

	t.Run("Graceful", func(t *testing.T) {
		fake := &fakeWebSocketConn{}
		conn := &Connection{Conn: fake}

		conn.interruptTransport(true)

		assert.Equal(t, 1, fake.closeCalls)
		assert.Equal(t, 0, fake.closeNowCalls)
		assert.Equal(t, websocket.StatusNormalClosure, fake.closeStatus)
		assert.Equal(t, "connection closed", fake.closeReason)
	})

	t.Run("Forced", func(t *testing.T) {
		fake := &fakeWebSocketConn{}
		conn := &Connection{Conn: fake}

		conn.interruptTransport(false)

		assert.Equal(t, 0, fake.closeCalls)
		assert.Equal(t, 1, fake.closeNowCalls)
	})
}

func TestConnection_ForceKillDoesNotBypassCleanup(t *testing.T) {
	t.Parallel()

	fake := &fakeWebSocketConn{}
	conn := &Connection{Conn: fake}

	var ioWG sync.WaitGroup
	processDone := make(chan struct{})
	close(processDone)

	_, cancel := context.WithCancel(context.Background())
	conn.ForceKill()
	require.NoError(t, conn.cleanup(cancel, &ioWG, processDone, false))

	assert.Equal(t, 2, fake.closeNowCalls)
	assert.True(t, conn.isClosing())
}

// A shell that fails to start sends the error to the client, then closes
// the socket with an error status.
func TestConnection_RunStartFailure(t *testing.T) {
	t.Parallel()

	fake := &fakeWebSocketConn{}
	conn := &Connection{
		Conn:  fake,
		Shell: filepath.Join(t.TempDir(), "missing-shell"),
		User:  &auth.User{},
	}

	require.Error(t, conn.Run(context.Background(), nil))

	require.Len(t, fake.writes, 1)
	var msg Message
	require.NoError(t, json.Unmarshal(fake.writes[0], &msg))
	assert.Equal(t, MessageTypeError, msg.Type)
	assert.Contains(t, msg.Data, "Failed to start shell:")
	assert.Equal(t, 1, fake.writesAtClose, "error must be sent before the close frame")

	assert.Equal(t, 1, fake.closeCalls)
	assert.Equal(t, websocket.StatusInternalError, fake.closeStatus)
	assert.Equal(t, "failed to start shell", fake.closeReason)
}

func waitForContextDone(t *testing.T, ctx context.Context) {
	t.Helper()

	select {
	case <-ctx.Done():
	case <-time.After(time.Second):
		t.Fatal("context was not cancelled")
	}
}

type fakeWebSocketConn struct {
	closeCalls    int
	closeNowCalls int
	closeStatus   websocket.StatusCode
	closeReason   string
	writes        [][]byte
	writesAtClose int
}

func (f *fakeWebSocketConn) Read(context.Context) (websocket.MessageType, []byte, error) {
	return websocket.MessageText, nil, errors.New("unexpected read")
}

func (f *fakeWebSocketConn) Write(_ context.Context, _ websocket.MessageType, p []byte) error {
	f.writes = append(f.writes, p)
	return nil
}

func (f *fakeWebSocketConn) Close(status websocket.StatusCode, reason string) error {
	f.closeCalls++
	f.closeStatus = status
	f.closeReason = reason
	f.writesAtClose = len(f.writes)
	return nil
}

func (f *fakeWebSocketConn) CloseNow() error {
	f.closeNowCalls++
	return nil
}
