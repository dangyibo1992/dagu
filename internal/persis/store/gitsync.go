// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package store

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"strings"

	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/cmn/crypto"
	"github.com/dagucloud/dagu/v2/internal/gitsync"
	"github.com/dagucloud/dagu/v2/internal/persis"
)

const (
	gitSyncRecordID = "config"
	gitSourcePrefix = "sources/"
)

var (
	errGitSyncNoEncryptor = errors.New("git sync store: the server's encryption key is unavailable")
	// errGitSyncURLCredentials is a validation error, so the API answers it
	// as a bad request.
	errGitSyncURLCredentials = &gitsync.ValidationError{
		Field:   "repository",
		Message: "the repository URL carries credentials, which would be stored in plain text; remove them from the URL and set the token or SSH key instead",
	}
)

// GitSyncStore keeps a project's git sync settings. Its token, SSH key, and
// SSH key passphrase are stored encrypted with the server's key.
type GitSyncStore struct {
	rec *SingleRecord[gitSyncRecord]
	enc *crypto.Encryptor
}

// A marker reserves the mount after detaching it or removing its YAML entry.
type gitSourceRecord struct {
	Managed  bool           `json:"managed,omitempty"`
	Detached bool           `json:"detached,omitempty"`
	Config   *gitSyncRecord `json:"config,omitempty"`
}

// gitSyncRecord is the stored form of a gitsync.Config.
type gitSyncRecord struct {
	Enabled       bool   `json:"enabled"`
	Repository    string `json:"repository"`
	Branch        string `json:"branch"`
	Path          string `json:"path,omitempty"`
	PushEnabled   bool   `json:"pushEnabled,omitempty"`
	InventoryPath string `json:"inventoryPath,omitempty"`
	BindingID     string `json:"bindingId,omitempty"`

	AuthType         string `json:"authType,omitempty"`
	AuthConnection   string `json:"authConnection,omitempty"`
	TokenEnc         string `json:"tokenEnc,omitempty"`
	SSHKeyEnc        string `json:"sshKeyEnc,omitempty"`
	SSHPassphraseEnc string `json:"sshPassphraseEnc,omitempty"`

	AutoSyncEnabled   bool `json:"autoSyncEnabled,omitempty"`
	AutoSyncOnStartup bool `json:"autoSyncOnStartup,omitempty"`
	AutoSyncInterval  int  `json:"autoSyncInterval,omitempty"`

	AuthorName  string `json:"authorName,omitempty"`
	AuthorEmail string `json:"authorEmail,omitempty"`
}

// NewGitSyncStore returns the git sync settings kept in col, whose
// credentials enc encrypts. A nil enc refuses settings with credentials,
// and keeps stored settings that hold credentials as they are.
func NewGitSyncStore(col persis.Collection, enc *crypto.Encryptor) *GitSyncStore {
	return &GitSyncStore{rec: NewSingleRecord[gitSyncRecord](col, gitSyncRecordID), enc: enc}
}

// Get returns the stored settings, or nil when none are stored. When a
// credential cannot be decrypted, it returns the settings without that
// credential along with the error, so the repository and path stay known.
func (s *GitSyncStore) Get(ctx context.Context) (*gitsync.Config, error) {
	var rec gitSyncRecord
	found, err := s.rec.Load(ctx, &rec)
	if err != nil {
		return nil, fmt.Errorf("git sync store: load: %w", err)
	}
	if !found {
		return nil, nil
	}
	return s.decode(&rec)
}

func (s *GitSyncStore) decode(rec *gitSyncRecord) (*gitsync.Config, error) {
	cfg := &gitsync.Config{
		Enabled:       rec.Enabled,
		Repository:    rec.Repository,
		Branch:        rec.Branch,
		Path:          rec.Path,
		PushEnabled:   rec.PushEnabled,
		InventoryPath: rec.InventoryPath,
		BindingID:     rec.BindingID,
		Auth:          gitsync.AuthConfig{Type: rec.AuthType, Connection: rec.AuthConnection},
		AutoSync: gitsync.AutoSyncConfig{
			Enabled:   rec.AutoSyncEnabled,
			OnStartup: rec.AutoSyncOnStartup,
			Interval:  rec.AutoSyncInterval,
		},
		Commit: gitsync.CommitConfig{AuthorName: rec.AuthorName, AuthorEmail: rec.AuthorEmail},
	}
	var errs []error
	for _, field := range []struct {
		enc string
		dst *string
	}{
		{rec.TokenEnc, &cfg.Auth.Token},
		{rec.SSHKeyEnc, &cfg.Auth.SSHKey},
		{rec.SSHPassphraseEnc, &cfg.Auth.SSHPassphrase},
	} {
		var err error
		if *field.dst, err = s.decrypt(field.enc); err != nil {
			errs = append(errs, err)
		}
	}
	if len(errs) > 0 {
		return cfg, fmt.Errorf("git sync store: decrypt credentials: %w", errors.Join(errs...))
	}
	return cfg, nil
}

// Save replaces the stored settings with cfg. SSHKeyPath is not stored: a
// project's SSH key is kept in the store, not read from the server's disk.
// It refuses a repository URL that carries credentials, which would be
// stored in plain text: user information in an HTTP or HTTPS URL, which
// may be a token, or a password in any other URL.
func (s *GitSyncStore) Save(ctx context.Context, cfg *gitsync.Config) error {
	rec, err := s.encode(cfg)
	if err != nil {
		return err
	}
	if s.enc == nil {
		// A save without the key must not erase unreadable credentials.
		var stored gitSyncRecord
		found, err := s.rec.Load(ctx, &stored)
		if err != nil {
			return fmt.Errorf("git sync store: load: %w", err)
		}
		if found && stored.hasCredentials() {
			return errGitSyncNoEncryptor
		}
	}
	if err := s.rec.Save(ctx, rec); err != nil {
		return fmt.Errorf("git sync store: save: %w", err)
	}
	return nil
}

func (rec *gitSyncRecord) hasCredentials() bool {
	return rec != nil && (rec.TokenEnc != "" || rec.SSHKeyEnc != "" || rec.SSHPassphraseEnc != "")
}

// Sources returns all additional repositories and reservations. A failed
// read must never leave the primary sync with a partial list of exclusions.
func (s *GitSyncStore) Sources(ctx context.Context) ([]gitsync.Source, error) {
	records, err := listAllStrict(ctx, s.rec.col, persis.ListQuery{Prefix: gitSourcePrefix})
	if err != nil {
		return nil, fmt.Errorf("git sync store: list sources: %w", err)
	}
	sources := make([]gitsync.Source, 0, len(records))
	for _, record := range records {
		id := strings.TrimPrefix(record.ID, gitSourcePrefix)
		var rec gitSourceRecord
		if !config.ValidGitSourceID(id) || persis.Decode(record, &rec) != nil ||
			(rec.Managed && rec.Detached) || ((rec.Managed || rec.Detached) != (rec.Config == nil)) {
			return nil, fmt.Errorf("git sync store: source %q: %w", id, ErrCorrupt)
		}
		source := gitsync.Source{ID: id, Mount: "repos/" + id, Managed: rec.Managed}
		if rec.Config != nil {
			source.Config, err = s.decode(rec.Config)
			if err != nil {
				return nil, fmt.Errorf("git sync store: source %q: %w", id, err)
			}
		}
		sources = append(sources, source)
	}
	return sources, nil
}

// SaveSource replaces one additional repository. YAML-managed sources and
// detached mounts (nil Config) store only the reservation, never credentials.
func (s *GitSyncStore) SaveSource(ctx context.Context, source gitsync.Source) error {
	if !config.ValidGitSourceID(source.ID) {
		return &gitsync.ValidationError{Field: "id", Message: "invalid source ID"}
	}
	if source.Mount != "" && source.Mount != "repos/"+source.ID {
		return &gitsync.ValidationError{Field: "mount", Message: "mount must match the source ID"}
	}
	target := NewSingleRecord[gitSourceRecord](s.rec.col, gitSourcePrefix+source.ID)
	if s.enc == nil {
		var stored gitSourceRecord
		found, err := target.Load(ctx, &stored)
		if err != nil {
			return fmt.Errorf("git sync store: load source: %w", err)
		}
		if found && stored.Config.hasCredentials() {
			return errGitSyncNoEncryptor
		}
	}
	rec := gitSourceRecord{Managed: source.Managed, Detached: !source.Managed && source.Config == nil}
	if !source.Managed && source.Config != nil {
		if strings.ContainsAny(source.Config.Repository, "?#") {
			return &gitsync.ValidationError{Field: "repository", Message: "remove the query and fragment from the repository URL"}
		}
		var err error
		rec.Config, err = s.encode(source.Config)
		if err != nil {
			return err
		}
	}
	if err := target.Save(ctx, &rec); err != nil {
		return fmt.Errorf("git sync store: save source: %w", err)
	}
	return nil
}

func (s *GitSyncStore) encode(cfg *gitsync.Config) (*gitSyncRecord, error) {
	repo := cfg.Repository
	scpLike := gitsync.IsSCPLike(repo)
	if !strings.Contains(repo, "://") && !scpLike {
		// A clone takes a URL without a scheme as an HTTPS one.
		repo = "https://" + repo
	}
	u, parseErr := url.Parse(repo)
	isHTTP := strings.HasPrefix(strings.ToLower(repo), "http://") || strings.HasPrefix(strings.ToLower(repo), "https://")
	switch {
	case scpLike:
		// An scp-like URL names an SSH user and no password.
	case parseErr != nil:
		// Credentials need an @; a URL that does not parse, such as a
		// local Windows path taken as one, carries none without it.
		if strings.Contains(repo, "@") {
			return nil, errGitSyncURLCredentials
		}
	case u.User == nil:
	case isHTTP:
		return nil, errGitSyncURLCredentials
	default:
		if _, ok := u.User.Password(); ok {
			return nil, errGitSyncURLCredentials
		}
	}
	rec := &gitSyncRecord{
		Enabled:           cfg.Enabled,
		Repository:        cfg.Repository,
		Branch:            cfg.Branch,
		Path:              cfg.Path,
		PushEnabled:       cfg.PushEnabled,
		InventoryPath:     cfg.InventoryPath,
		BindingID:         cfg.BindingID,
		AuthType:          cfg.Auth.Type,
		AuthConnection:    cfg.Auth.Connection,
		AutoSyncEnabled:   cfg.AutoSync.Enabled,
		AutoSyncOnStartup: cfg.AutoSync.OnStartup,
		AutoSyncInterval:  cfg.AutoSync.Interval,
		AuthorName:        cfg.Commit.AuthorName,
		AuthorEmail:       cfg.Commit.AuthorEmail,
	}
	var err error
	for _, field := range []struct {
		plain string
		dst   *string
	}{
		{cfg.Auth.Token, &rec.TokenEnc},
		{cfg.Auth.SSHKey, &rec.SSHKeyEnc},
		{cfg.Auth.SSHPassphrase, &rec.SSHPassphraseEnc},
	} {
		if *field.dst, err = s.encrypt(field.plain); err != nil {
			return nil, fmt.Errorf("git sync store: encrypt credentials: %w", err)
		}
	}
	return rec, nil
}

func (s *GitSyncStore) encrypt(value string) (string, error) {
	if value == "" {
		return "", nil
	}
	if s.enc == nil {
		return "", errGitSyncNoEncryptor
	}
	return s.enc.Encrypt(value)
}

func (s *GitSyncStore) decrypt(value string) (string, error) {
	if value == "" {
		return "", nil
	}
	if s.enc == nil {
		return "", errGitSyncNoEncryptor
	}
	return s.enc.Decrypt(value)
}
