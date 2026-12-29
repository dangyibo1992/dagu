// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package file_test

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/dagucloud/dagu/v2/internal/cmn/gitmount"
	persisfile "github.com/dagucloud/dagu/v2/internal/persis/file"
	"github.com/dagucloud/dagu/v2/internal/project"
	"github.com/stretchr/testify/require"
)

func TestProjectGitMounts(t *testing.T) {
	ctx := t.Context()
	cfg := projectStoresConfig(t, true)
	cfg.Paths.AltDAGsDir = filepath.Join(t.TempDir(), "library")
	server := persisfile.NewServerStores(cfg)
	for _, name := range []string{project.DefaultName, "weather"} {
		stores, err := persisfile.NewProjectStores(ctx, cfg, server, project.Project{Name: name}, persisfile.ProjectStoreOptions{})
		require.NoError(t, err)
		state := stores.Paths.StateDir
		if name == project.DefaultName {
			state = cfg.Paths.DataDir
		}
		for _, root := range []string{stores.Paths.DAGsDir, cfg.Paths.AltDAGsDir} {
			dir := filepath.Join(root, "repos", "infra")
			require.NoError(t, os.MkdirAll(dir, 0o750))
			require.NoError(t, os.WriteFile(filepath.Join(dir, "nightly.yaml"), []byte("steps:\n  - run: echo test\n"), 0o600))
		}
		_, err = stores.DAGRepository.GetMetadata(ctx, "nightly")
		require.Error(t, err)
		require.NoError(t, gitmount.Set(state, "infra", true))
		_, err = stores.DAGRepository.GetMetadata(ctx, "nightly")
		require.NoError(t, err)
		library, err := stores.LibraryDAGRepository()
		require.NoError(t, err)
		_, err = library.GetMetadata(ctx, "nightly")
		require.Error(t, err)
	}
}
