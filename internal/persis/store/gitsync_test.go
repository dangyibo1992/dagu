// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package store_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/dagucloud/dagu/v2/internal/cmn/crypto"
	"github.com/dagucloud/dagu/v2/internal/gitsync"
	"github.com/dagucloud/dagu/v2/internal/persis"
	"github.com/dagucloud/dagu/v2/internal/persis/file"
	"github.com/dagucloud/dagu/v2/internal/persis/store"
)

func TestGitSyncSources(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	col := file.NewCollection(t.TempDir())
	key := newTestEncryptor(t)
	s := store.NewGitSyncStore(col, key)
	main := &gitsync.Config{Repository: "github.com/acme/main", Branch: "master"}
	require.NoError(t, s.Save(ctx, main))
	got, err := s.Sources(ctx)
	require.NoError(t, err)
	require.Empty(t, got)

	ops := gitsync.Source{
		ID: "ops", Mount: "repos/ops",
		Config: &gitsync.Config{
			Enabled: true, Repository: "github.com/acme/ops", Branch: "main", Path: "dags",
			Auth: gitsync.AuthConfig{
				Type: gitsync.AuthTypeSSH, Token: "ops-token", SSHKey: "ops-private-key", SSHPassphrase: "ops-pass",
			},
			AutoSync: gitsync.AutoSyncConfig{Enabled: true, OnStartup: true, Interval: 600},
		},
	}
	managed := gitsync.Source{ID: "cloud", Mount: "repos/cloud", Managed: true,
		Config: &gitsync.Config{Repository: "github.com/acme/yaml", Auth: gitsync.AuthConfig{Token: "yaml-token"}}}
	require.NoError(t, s.SaveSource(ctx, ops))
	require.NoError(t, s.SaveSource(ctx, managed))
	managed.Config = nil
	s = store.NewGitSyncStore(col, key)
	got, err = s.Sources(ctx)
	require.NoError(t, err)
	assert.ElementsMatch(t, []gitsync.Source{ops, managed}, got)

	page, err := col.List(ctx, persis.ListQuery{})
	require.NoError(t, err)
	require.Len(t, page.Records, 3)
	for _, rec := range page.Records {
		for _, secret := range []string{"ops-token", "ops-private-key", "ops-pass", "github.com/acme/yaml", "yaml-token"} {
			assert.NotContains(t, string(rec.Data), secret)
		}
	}

	ops.Config = nil
	locked := store.NewGitSyncStore(col, nil)
	require.Error(t, locked.SaveSource(ctx, ops))
	got, err = locked.Sources(ctx)
	require.Error(t, err)
	require.Empty(t, got)
	require.NoError(t, s.SaveSource(ctx, ops))
	got, err = locked.Sources(ctx)
	require.NoError(t, err)
	assert.ElementsMatch(t, []gitsync.Source{ops, managed}, got)
	primary, err := s.Get(ctx)
	require.NoError(t, err)
	assert.Equal(t, main, primary)
}

func TestGitSyncSourceValidation(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	col := file.NewCollection(t.TempDir())
	s := store.NewGitSyncStore(col, newTestEncryptor(t))
	for _, source := range []gitsync.Source{
		{ID: "default"},
		{ID: "../config"},
		{ID: "foo", Mount: "repos/bar"},
		{ID: "foo", Config: &gitsync.Config{Repository: "https://secret@github.com/acme/ops"}},
		{ID: "foo", Config: &gitsync.Config{Repository: "https://github.com/acme/ops?access_token=secret"}},
		{ID: "foo", Config: &gitsync.Config{Repository: "github.com/acme/ops#token=secret"}},
	} {
		err := s.SaveSource(ctx, source)
		var validation *gitsync.ValidationError
		require.ErrorAs(t, err, &validation)
		require.NotContains(t, err.Error(), "secret")
	}
	records, err := col.List(ctx, persis.ListQuery{})
	require.NoError(t, err)
	require.Empty(t, records.Records)
}

func TestGitSyncSourceCorruption(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	col := file.NewCollection(t.TempDir())
	s := store.NewGitSyncStore(col, newTestEncryptor(t))
	require.NoError(t, s.SaveSource(ctx, gitsync.Source{ID: "ops"}))
	require.NoError(t, col.Put(ctx, &persis.Record{ID: "sources/cloud", Data: []byte(`{"config":false}`)}))
	got, err := s.Sources(ctx)
	require.ErrorIs(t, err, store.ErrCorrupt)
	require.Empty(t, got)
}

func TestGitSyncStore(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	s := store.NewGitSyncStore(file.NewCollection(dir), newTestEncryptor(t))

	got, err := s.Get(t.Context())
	require.NoError(t, err)
	assert.Nil(t, got, "nothing stored yet")

	want := &gitsync.Config{
		Enabled:     true,
		Repository:  "github.com/acme/dags",
		Branch:      "main",
		Path:        "teams/ops",
		PushEnabled: true,
		Auth: gitsync.AuthConfig{
			Type:          gitsync.AuthTypeSSH,
			Token:         "token-plain-value",
			SSHKey:        "ssh-key-plain-value",
			SSHPassphrase: "passphrase-plain-value",
		},
		AutoSync: gitsync.AutoSyncConfig{Enabled: true, OnStartup: true, Interval: 300},
		Commit:   gitsync.CommitConfig{AuthorName: "Ops", AuthorEmail: "ops@example.com"},
	}
	require.NoError(t, s.Save(t.Context(), want))

	got, err = s.Get(t.Context())
	require.NoError(t, err)
	assert.Equal(t, want, got)

	// The credentials are never on disk in plain text.
	files, err := filepath.Glob(filepath.Join(dir, "*.json"))
	require.NoError(t, err)
	require.NotEmpty(t, files)
	for _, f := range files {
		data, err := os.ReadFile(f)
		require.NoError(t, err)
		for _, secret := range []string{"token-plain-value", "ssh-key-plain-value", "passphrase-plain-value"} {
			assert.False(t, strings.Contains(string(data), secret), "%s holds %s", f, secret)
		}
	}
}

// Settings whose credentials another key encrypted still name their
// repository and path.
func TestGitSyncStoreOtherKey(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	saved := &gitsync.Config{
		Enabled: true, Repository: "github.com/acme/dags", Branch: "main", Path: "ops",
		Auth: gitsync.AuthConfig{Type: gitsync.AuthTypeToken, Token: "secret"},
	}
	require.NoError(t, store.NewGitSyncStore(file.NewCollection(dir), newTestEncryptor(t)).Save(t.Context(), saved))

	other, err := crypto.NewEncryptor("another-key")
	require.NoError(t, err)
	got, err := store.NewGitSyncStore(file.NewCollection(dir), other).Get(t.Context())
	require.Error(t, err)
	require.NotNil(t, got)
	assert.Equal(t, "github.com/acme/dags", got.Repository)
	assert.Equal(t, "ops", got.Path)
	assert.Empty(t, got.Auth.Token)
}

// Without the key, settings without credentials still save, and stored
// credentials, which cannot be read, are kept: no save replaces them.
func TestGitSyncStoreWithoutKey(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	s := store.NewGitSyncStore(file.NewCollection(dir), nil)
	err := s.Save(t.Context(), &gitsync.Config{Enabled: true, Auth: gitsync.AuthConfig{Type: gitsync.AuthTypeToken, Token: "t"}})
	require.Error(t, err)
	require.NoError(t, s.Save(t.Context(), &gitsync.Config{Enabled: true, Repository: "github.com/acme/dags"}))

	keyed := store.NewGitSyncStore(file.NewCollection(dir), newTestEncryptor(t))
	require.NoError(t, keyed.Save(t.Context(), &gitsync.Config{
		Enabled: true, Repository: "github.com/acme/dags",
		Auth: gitsync.AuthConfig{Type: gitsync.AuthTypeToken, Token: "secret"},
	}))
	require.Error(t, s.Save(t.Context(), &gitsync.Config{Repository: "github.com/acme/dags", Auth: gitsync.AuthConfig{Type: gitsync.AuthTypeToken}}))
	got, err := keyed.Get(t.Context())
	require.NoError(t, err)
	assert.True(t, got.Enabled)
	assert.Equal(t, "secret", got.Auth.Token)
}

// A repository URL that carries credentials is refused, since the URL is
// stored in plain text.
func TestGitSyncStoreRefusesURLCredentials(t *testing.T) {
	t.Parallel()
	s := store.NewGitSyncStore(file.NewCollection(t.TempDir()), newTestEncryptor(t))
	for _, repo := range []string{"https://user:secret@github.com/acme/dags.git", "https://token@github.com/acme/dags.git", "user:secret@github.com/acme/dags", "https://user:%zz@github.com/acme/dags", "x:dummy@github.com/acme/dags", "ssh://git:secret@github.com/acme/dags.git", "ssh://git:sec/ret@github.com/acme/dags.git", "secret@git.example.com:8443/acme/dags", "secret@git.example.com:/acme/dags"} {
		err := s.Save(t.Context(), &gitsync.Config{Enabled: true, Repository: repo})
		var validation *gitsync.ValidationError
		require.ErrorAs(t, err, &validation, repo)
		require.NotContains(t, err.Error(), "secret", "the error never repeats the URL")
	}
	require.NoError(t, s.Save(t.Context(), &gitsync.Config{Enabled: true, Repository: "git@github.com:acme/dags.git"}))
	require.NoError(t, s.Save(t.Context(), &gitsync.Config{Enabled: true, Repository: "ssh://git@github.com/acme/dags.git"}))
	require.NoError(t, s.Save(t.Context(), &gitsync.Config{Enabled: true, Repository: "deploy@git.example.com:acme/dags.git"}))
	require.NoError(t, s.Save(t.Context(), &gitsync.Config{Enabled: true, Repository: "file:///srv/git/dags.git"}))
	require.NoError(t, s.Save(t.Context(), &gitsync.Config{Enabled: true, Repository: `C:\repos\dags`}), "a local path is no URL")
}
