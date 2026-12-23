// SPDX-License-Identifier: GPL-3.0-or-later
package auth

import (
	"context"
	"errors"
	"regexp"
	"strings"

	"github.com/dagucloud/dagu/v2/internal/auth"
)

var unsafeOIDCName = regexp.MustCompile("[^a-zA-Z0-9._-]+")

// ProvisionPersonalOIDC uses only the verified issuer and subject as identity.
// A username is a display hint, never a lookup key for linking accounts.
func (s *Service) ProvisionPersonalOIDC(ctx context.Context, issuer, subject, hint string, role auth.Role) (*auth.User, error) {
	if !role.Valid() || issuer == "" || strings.TrimSpace(subject) == "" {
		return nil, auth.ErrInvalidRole
	}
	var user *auth.User
	err := s.userLock.Do(ctx, func(held func() error) error {
		u, err := s.store.GetByOIDCIdentity(ctx, issuer, subject)
		if errors.Is(err, auth.ErrOIDCIdentityNotFound) {
			name := strings.Trim(unsafeOIDCName.ReplaceAllString(hint, "-"), "-_.")
			if len(name) > 40 {
				name = name[:40]
			}
			if name == "" {
				name = "user"
			}
			u = auth.NewUser("", "", role)
			u.Username = "sso-" + name + "-" + u.ID[:8]
			u.AuthProvider = auth.AuthProviderOIDC
			u.OIDCIssuer = issuer
			u.OIDCSubject = subject
			if err = held(); err != nil {
				return err
			}
			if err = s.store.Create(ctx, u); err != nil {
				if !errors.Is(err, auth.ErrOIDCIdentityAlreadyExists) {
					return err
				}
				u, err = s.store.GetByOIDCIdentity(ctx, issuer, subject)
			}
		}
		if err != nil {
			return err
		}
		if u == nil || !u.IsOIDCUser() || u.OIDCIssuer != issuer || u.OIDCSubject != subject {
			return ErrInvalidToken
		}
		if u.IsDisabled {
			return ErrUserDisabled
		}
		if u.Role != role {
			if err = auth.ValidateAccess(role, u.WorkspaceAccess, u.ProjectGrants); err != nil {
				return err
			}
			if err = held(); err != nil {
				return err
			}
			empty := ""
			// Invalidate sessions minted for a different role. OIDC users have no password.
			u, err = s.store.Patch(ctx, u.ID, auth.UserPatch{Role: &role, PasswordHash: &empty})
			if err != nil {
				return err
			}
			if u.IsDisabled {
				return ErrUserDisabled
			}
		}
		user = u
		return nil
	})
	return user, err
}

// SetSSODisabled does not delegate role, credential or administrator management.
func (s *Service) SetSSODisabled(ctx context.Context, actorID, targetID string, disabled bool) error {
	return s.userLock.Do(ctx, func(held func() error) error {
		u, err := s.store.GetByID(ctx, targetID)
		if err != nil || u == nil || !u.IsOIDCUser() || u.ID == actorID || u.Role.IsAdmin() {
			return ErrInvalidToken
		}
		if err = held(); err != nil {
			return err
		}
		empty := ""
		_, err = s.store.Patch(ctx, targetID, auth.UserPatch{IsDisabled: &disabled, PasswordHash: &empty})
		return err
	})
}
