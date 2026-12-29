// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package gitmount

import (
	"os"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestSet(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	require.Error(t, Set(dir, "../escape", true))
	require.Error(t, Set(dir, "default", true))
	require.NoError(t, Set(dir, "infra", true))
	require.NoError(t, Set(dir, "audit", true))
	require.NoError(t, Set(dir, "infra", false))
	sources, err := Read(dir)
	require.NoError(t, err)
	require.Equal(t, map[string]bool{"infra": false, "audit": true}, sources)
	require.NoError(t, os.WriteFile(Path(dir), []byte(`{"../escape": true}`), 0o600))
	require.Error(t, Set(dir, "infra", true))
}
