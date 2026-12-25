// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package frontend

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/dagucloud/dagu/v2/internal/gitsync"
	"github.com/dagucloud/dagu/v2/internal/project"
)

// A project sync that does not run reports its repository without
// credentials and its error with credentials redacted, while safe text
// stays exact.
func TestProjectSyncStatusRedactsCredentials(t *testing.T) {
	t.Parallel()

	const repo = "https://ci:s3cret@git.example.com/ops.git"
	const token = "tok-raw-123"
	proj := project.Project{ID: "p1", Name: "ops"}
	settings := &gitsync.Config{
		Enabled:    true,
		Repository: repo,
		Branch:     "main",
		Auth:       gitsync.AuthConfig{Type: gitsync.AuthTypeToken, Token: token},
	}
	tests := []struct {
		name    string
		message string
		secrets []string
	}{
		{
			name:    "safe conflict text",
			message: `validation error for path: "ops" overlaps with project "other"`,
		},
		{
			name:    "credentials in conflict text",
			message: `validation error for path: "ops" overlaps with ` + repo + " token " + token,
			secrets: []string{"ci:s3cret", token},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			syncs := &projectSyncs{
				running: map[string]*projectSync{
					proj.ID: {err: &gitsync.ValidationError{Field: "path", Message: tt.message}},
				},
				settings: map[string]*gitsync.Config{proj.ID: settings},
			}
			status, err := (projectSyncService{syncs: syncs, project: proj}).GetStatus(t.Context())
			require.NoError(t, err)
			assert.True(t, status.Enabled)
			assert.Equal(t, gitsync.SummaryError, status.Summary)
			assert.Equal(t, "https://git.example.com/ops.git", status.Repository)
			assert.Equal(t, "main", status.Branch)
			require.NotNil(t, status.LastError)
			if len(tt.secrets) == 0 {
				assert.Equal(t, "validation error for path: "+tt.message, *status.LastError)
				return
			}
			for _, secret := range tt.secrets {
				assert.NotContains(t, *status.LastError, secret)
			}
			assert.Contains(t, *status.LastError, "REDACTED")
		})
	}
}

// A project whose git sync is off reports no repository or error.
func TestProjectSyncStatusDisabled(t *testing.T) {
	t.Parallel()

	proj := project.Project{ID: "p1", Name: "ops"}
	syncs := &projectSyncs{
		running: map[string]*projectSync{
			proj.ID: {},
		},
		settings: map[string]*gitsync.Config{
			proj.ID: {Enabled: false, Repository: "https://git.example.com/ops.git"},
		},
	}
	status, err := (projectSyncService{syncs: syncs, project: proj}).GetStatus(t.Context())
	require.NoError(t, err)
	assert.False(t, status.Enabled)
	assert.Empty(t, status.Repository)
	assert.Nil(t, status.LastError)
}
