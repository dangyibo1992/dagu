// SPDX-License-Identifier: GPL-3.0-or-later
package auth

import (
	"context"
	"errors"
	"net/mail"
	"regexp"
	"strings"
	"time"

	"github.com/dagucloud/dagu/v2/internal/auth"
)

var unsafeOIDCName = regexp.MustCompile("[^a-zA-Z0-9._-]+")

// ProvisionPersonalOIDC uses only the verified issuer and subject as identity.
// A username is a display hint, never a lookup key for linking accounts.
func (s *Service) ProvisionPersonalOIDC(ctx context.Context, issuer, subject, hint string, role auth.Role, grant auth.OIDCApproval) (*auth.User, error) {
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
		grant = s.approvalGrant(grant.Email, grant.AccessRevision, false)
		if u.Role != role || u.OIDCApproval != grant {
			patch := auth.UserPatch{OIDCApproval: &grant}
			if u.Role != role {
				if err = auth.ValidateAccess(role, u.WorkspaceAccess, u.ProjectGrants); err != nil {
					return err
				}
				// Invalidate sessions minted for a different role. OIDC users have no password.
				empty := ""
				patch.Role, patch.PasswordHash = &role, &empty
			}
			if err = held(); err != nil {
				return err
			}
			u, err = s.store.Patch(ctx, u.ID, patch)
			if err != nil {
				return err
			}
			if u.IsDisabled {
				return ErrUserDisabled
			}
		}
		// Migrate generated names only. A conflicting mailbox never links identities.
		if canAdoptMailbox(u, hint) {
			if err = held(); err != nil {
				return err
			}
			renamed, renameErr := s.store.Patch(ctx, u.ID, auth.UserPatch{Username: &hint})
			if renameErr == nil {
				u = renamed
			} else if !errors.Is(renameErr, auth.ErrUserAlreadyExists) {
				return renameErr
			}
		}
		user = u
		return nil
	})
	return user, err
}

func canAdoptMailbox(u *auth.User, hint string) bool {
	if len(u.ID) < 8 || len(hint) > 254 || strings.Contains(u.Username, "@") {
		return false
	}
	if !strings.HasPrefix(u.Username, "sso-") || !strings.HasSuffix(u.Username, "-"+u.ID[:8]) {
		return false
	}
	addr, err := mail.ParseAddress(hint)
	return err == nil && addr.Address == hint
}

// Approval evidence never outlives the local session that established it.
func (s *Service) approvalGrant(email string, revision int64, builtin bool) auth.OIDCApproval {
	if !auth.ValidOIDCEmail(email) {
		return auth.OIDCApproval{}
	}
	return auth.OIDCApproval{Email: email, AccessRevision: revision, Builtin: builtin, ExpiresAt: time.Now().Add(s.config.TokenTTL).Unix()}
}

// RefreshBuiltinOIDC records the verified address of the signed-in subject.
func (s *Service) RefreshBuiltinOIDC(ctx context.Context, user *auth.User, verifiedEmail string) error {
	if user == nil || !user.IsOIDCUser() || user.OIDCIssuer == "" || user.OIDCSubject == "" {
		return ErrInvalidToken
	}
	return s.userLock.Do(ctx, func(held func() error) error {
		u, err := s.store.GetByOIDCIdentity(ctx, user.OIDCIssuer, user.OIDCSubject)
		if err != nil {
			return err
		}
		if !u.IsOIDCUser() || u.ID != user.ID || u.IsDisabled || u.Role != user.Role {
			return ErrInvalidToken
		}
		grant := s.approvalGrant(verifiedEmail, 0, true)
		if grant == u.OIDCApproval {
			return nil
		}
		if err = held(); err != nil {
			return err
		}
		_, err = s.store.Patch(ctx, u.ID, auth.UserPatch{OIDCApproval: &grant})
		return err
	})
}

// RevokePersonalOIDC invalidates previous sessions and card access when a
// verified identity no longer qualifies. Local bindings are never modified.
func (s *Service) RevokePersonalOIDC(ctx context.Context, issuer, subject string) error {
	return s.userLock.Do(ctx, func(held func() error) error {
		u, err := s.store.GetByOIDCIdentity(ctx, issuer, subject)
		if errors.Is(err, auth.ErrOIDCIdentityNotFound) {
			return nil
		}
		if err != nil {
			return err
		}
		if !u.IsOIDCUser() || u.OIDCIssuer != issuer || u.OIDCSubject != subject {
			return ErrInvalidToken
		}
		if err = held(); err != nil {
			return err
		}
		empty := ""
		_, err = s.store.Patch(ctx, u.ID, auth.UserPatch{OIDCApproval: &auth.OIDCApproval{}, PasswordHash: &empty})
		return err
	})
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
