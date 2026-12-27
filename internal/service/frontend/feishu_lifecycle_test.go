// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package frontend

import (
	"context"
	"errors"
	"net"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	feishudagu "github.com/dagucloud/dagu/v2/internal/feishu/dagu"
	persisfile "github.com/dagucloud/dagu/v2/internal/persis/file"
	authservice "github.com/dagucloud/dagu/v2/internal/service/auth"
	apiv1 "github.com/dagucloud/dagu/v2/internal/service/frontend/api/v1"
	"github.com/go-chi/chi/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func feishuServerSetup(t *testing.T, cfg *config.Config) ServerConfig {
	t.Helper()
	root := t.TempDir()
	if cfg.Paths.DataDir == "" {
		cfg.Paths.DataDir = filepath.Join(root, "data")
	}
	cfg.Paths.UsersDir = filepath.Join(root, "users")
	cfg.Paths.DAGRunsDir = filepath.Join(root, "dag-runs")
	cfg.Server.Auth.Mode = config.AuthModeBuiltin
	cfg.Server.Auth.Builtin.Token.Secret = "test-secret-for-jwt-signing"
	cfg.Server.Auth.Builtin.Token.TTL = 24 * time.Hour

	users, err := persisfile.NewServerStores(cfg).UserStore()
	require.NoError(t, err)
	tokenSecret, err := auth.NewTokenSecretFromString(cfg.Server.Auth.Builtin.Token.Secret)
	require.NoError(t, err)
	auth := authservice.New(users, authservice.Config{
		TokenSecret: tokenSecret,
		TokenTTL:    cfg.Server.Auth.Builtin.Token.TTL,
	})
	return ServerConfig{
		Context:          t.Context(),
		Config:           cfg,
		DAGRunRepository: persisfile.NewDAGRunRepository(cfg),
		Stores: Stores{
			AuthService: auth,
			UserStore:   users,
		},
	}
}

func newFeishuTestServer(t *testing.T, cfg *config.Config, opts ...ServerOption) *Server {
	t.Helper()
	srv, err := NewServer(feishuServerSetup(t, cfg), opts...)
	require.NoError(t, err)
	return srv
}

func TestInitFeishuRequiresDependencies(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name   string
		remove func(*Server, *config.Config)
	}{
		{name: "Auth", remove: func(srv *Server, _ *config.Config) { srv.authService = nil }},
		{name: "API", remove: func(srv *Server, _ *config.Config) { srv.apiV1 = nil }},
		{name: "Runs", remove: func(srv *Server, _ *config.Config) { srv.dagRunRepository = nil }},
		{name: "DataDir", remove: func(_ *Server, cfg *config.Config) { cfg.Paths.DataDir = "" }},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cfg := newServeConfig()
			setup := feishuServerSetup(t, cfg)
			dataDir := cfg.Paths.DataDir
			srv := &Server{
				authService:      setup.Stores.AuthService,
				apiV1:            &apiv1.API{},
				dagRunRepository: setup.DAGRunRepository,
			}
			tt.remove(srv, cfg)

			require.NoError(t, srv.initFeishu(cfg))
			assert.Nil(t, srv.feishu)
			assert.NoDirExists(t, filepath.Join(dataDir, "feishu"))
		})
	}
}

func TestNewServerInstallsFeishu(t *testing.T) {
	t.Parallel()

	cfg := newServeConfig()
	srv := newFeishuTestServer(t, cfg)
	require.NotNil(t, srv.feishu)
	parseSharedSpec(t, srv)
	require.NoError(t, srv.setupRoutes(t.Context(), chi.NewRouter()))
	require.NotNil(t, srv.operations)
	assert.Same(t, srv.feishu, srv.operations.feishu)
	assert.DirExists(t, filepath.Join(cfg.Paths.DataDir, "feishu"))
}

func TestNewServerReadsFeishuCardsFromDataDir(t *testing.T) {
	t.Parallel()

	cfg := newServeConfig()
	setup := feishuServerSetup(t, cfg)
	cardsPath := filepath.Join(cfg.Paths.DataDir, "feishu", "cards.json")
	require.NoError(t, os.MkdirAll(filepath.Dir(cardsPath), 0o700))
	require.NoError(t, os.WriteFile(cardsPath, []byte("{"), 0o600))

	_, err := NewServer(setup)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "initialize Feishu approvals")
	assert.Contains(t, err.Error(), cardsPath)
}

func TestStopFeishuConcurrent(t *testing.T) {
	t.Parallel()

	runCtx, cancelRun := context.WithCancel(context.Background())
	done := make(chan struct{})
	var cancels atomic.Int32
	srv := &Server{
		feishuCancel: func() {
			cancels.Add(1)
			cancelRun()
		},
		feishuDone: done,
	}
	go func() {
		<-runCtx.Done()
		close(done)
	}()

	const callers = 8
	start := make(chan struct{})
	errs := make(chan error, callers)
	var wg sync.WaitGroup
	for range callers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			ctx, cancel := context.WithTimeout(context.Background(), time.Second)
			defer cancel()
			errs <- srv.stopFeishu(ctx)
		}()
	}
	close(start)
	wg.Wait()
	close(errs)
	for err := range errs {
		require.NoError(t, err)
	}
	assert.Equal(t, int32(callers), cancels.Load())
}

func TestShutdownStuckFeishuStillStopsHTTP(t *testing.T) {
	t.Parallel()

	srv := &Server{
		feishuCancel: func() {},
		feishuDone:   make(chan struct{}),
	}
	httpErr := errors.New("http shutdown failed")
	var calls []string
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()

	started := time.Now()
	err := runShutdownSequence(ctx, shutdownActions{
		stopFeishu: func(ctx context.Context) error {
			calls = append(calls, "feishu")
			return srv.stopFeishu(ctx)
		},
		shutdownHTTP: func(context.Context) error {
			calls = append(calls, "http")
			return httpErr
		},
	})
	require.ErrorIs(t, err, context.DeadlineExceeded)
	require.ErrorIs(t, err, httpErr)
	assert.ErrorContains(t, err, "stop Feishu approvals")
	assert.Equal(t, []string{"feishu", "http"}, calls)
	assert.Less(t, time.Since(started), time.Second)
}

func TestServeFailureDoesNotStartFeishu(t *testing.T) {
	t.Parallel()

	held, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	t.Cleanup(func() { _ = held.Close() })
	cfg := newServeConfig()
	cfg.Server.Port = held.Addr().(*net.TCPAddr).Port
	srv := newFeishuTestServer(t, cfg)
	parseSharedSpec(t, srv)

	require.Error(t, srv.Serve(t.Context()))
	assert.Nil(t, srv.feishuCancel)
	assert.Nil(t, srv.feishuDone)
}

func TestHeadlessServeStartsAndStopsFeishu(t *testing.T) {
	t.Parallel()

	listener, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	ready := make(chan struct{}, 1)
	cfg := newServeConfig()
	cfg.Server.Headless = true
	srv := newFeishuTestServer(t, cfg,
		WithListener(listener),
		WithOnReady(func(string) { ready <- struct{}{} }),
	)
	parseSharedSpec(t, srv)
	require.Nil(t, srv.operations)
	require.NotNil(t, srv.feishu)

	ctx, cancel := context.WithCancel(context.Background())
	serveDone := make(chan error, 1)
	go func() { serveDone <- srv.Serve(ctx) }()
	select {
	case <-ready:
	case <-time.After(5 * time.Second):
		t.Fatal("server did not become ready")
	}
	require.Eventually(t, func() bool {
		return srv.feishu.Status().State == feishudagu.StateOff
	}, time.Second, time.Millisecond)

	cancel()
	select {
	case err := <-serveDone:
		require.NoError(t, err)
	case <-time.After(2 * time.Second):
		t.Fatal("server did not stop after cancellation")
	}
	select {
	case <-srv.feishuDone:
	default:
		t.Fatal("Serve returned before the Feishu runtime stopped")
	}
}
