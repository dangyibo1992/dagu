// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package cmd

import (
	"path/filepath"
	"strings"
	"testing"

	"github.com/dagucloud/dagu/v2/internal/upgrade"
	"github.com/stretchr/testify/require"
)

func TestUpgradeManualOnly(t *testing.T) {
	home := filepath.Join(t.TempDir(), "profile")
	t.Setenv("DAGU_HOME", home)
	for _, args := range [][]string{
		{}, {"--check"}, {"--dry-run"}, {"--version", "v9.9.9"},
		{"--force", "--yes", "--backup", "--pre-release"}, {"-f", "-v", "v1.0.0"},
	} {
		t.Run(strings.Join(args, "_"), func(t *testing.T) {
			cmd := Upgrade()
			cmd.SilenceErrors = true
			cmd.SetArgs(args)
			require.ErrorContains(t, cmd.Execute(), upgrade.ManualUpdateReason)
			require.NoDirExists(t, home, "a refused upgrade must not open a profile")
		})
	}
}

func TestUpgradeHelpDescribesManualDeployment(t *testing.T) {
	cmd := Upgrade()
	var out strings.Builder
	cmd.SetOut(&out)
	cmd.SetArgs([]string{"--help"})
	require.NoError(t, cmd.Execute())
	require.Contains(t, out.String(), upgrade.ManualUpdateReason)
	require.NotContains(t, out.String(), "--force")
	require.NotContains(t, out.String(), "GitHub")
}
