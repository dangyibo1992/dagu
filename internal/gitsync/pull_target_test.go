// SPDX-License-Identifier: GPL-3.0-or-later
package gitsync

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestPullTarget(t *testing.T) {
	cfg := &Config{Repository: "example.com/org/repo", Branch: "main"}
	ctx := WithPullTarget(t.Context(), cfg.PullTarget())
	cfg.Path = "different"
	svc := &serviceImpl{cfg: cfg}
	_, err := svc.Pull(ctx)
	require.EqualError(t, err, "git sync target changed")
}
