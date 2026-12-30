// SPDX-License-Identifier: GPL-3.0-or-later
package gitsync

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestPullTarget(t *testing.T) {
	cfg := &Config{Repository: "example.com/org/repo", Branch: "main"}
	ctx := WithPullTarget(t.Context(), cfg.PullTarget())
	cfg.Path = "different"
	svc := &serviceImpl{cfg: cfg}
	_, err := svc.Pull(ctx)
	require.EqualError(t, err, "git sync target changed")
	ctx = WithPullTarget(t.Context(), cfg.PullTarget(), func() bool { return false })
	_, err = svc.Pull(ctx)
	require.EqualError(t, err, "git sync pull no longer authorized")
}

func TestPullTargetDuringSync(t *testing.T) {
	svc := &serviceImpl{cfg: &Config{Enabled: true, Repository: "example.com/org/repo", Branch: "main"}}
	svc.mu.Lock()
	defer svc.mu.Unlock()
	done := make(chan *Config, 1)
	go func() {
		cfg, _ := svc.GetConfig(t.Context())
		done <- cfg
	}()
	select {
	case got := <-done:
		require.Equal(t, svc.cfg, got)
		require.NotSame(t, svc.cfg, got)
	case <-time.After(2 * time.Second):
		t.Fatal("reading the webhook target waited for a pull to finish")
	}
}
