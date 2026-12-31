// SPDX-License-Identifier: GPL-3.0-or-later

package auth

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/coreos/go-oidc"
	"github.com/dagucloud/dagu/v2/internal/audit"
	model "github.com/dagucloud/dagu/v2/internal/auth"
	authservice "github.com/dagucloud/dagu/v2/internal/service/auth"
	"github.com/dagucloud/dagu/v2/internal/service/frontend/api/pathutil"
	"golang.org/x/oauth2"
)

// PersonalLogin accepts explicit local bindings and OIDC RBAC grants.
type PersonalLogin struct {
	AccessRevision int64
	AuditService   *audit.Service
	cfg            personalConfig
	sessions       personalSessions
	loginPath      string
	mu             sync.Mutex
	provider       *oidc.Provider
	client         *http.Client
}

// Issuer identifies the provider authorized for these personal sign-ins.
func (p *PersonalLogin) Issuer() string { return p.cfg.Issuer }

type PersonalGrant struct {
	Permissions []string   `json:"permissions,omitempty"`
	Kind        string     `json:"kind"`
	Name        string     `json:"name"`
	Role        model.Role `json:"role"`
}

type personalConfig struct {
	Grants       []PersonalGrant   `json:"grants,omitempty"`
	Issuer       string            `json:"issuer"`
	ClientID     string            `json:"client_id"`
	ClientSecret string            `json:"client_secret"`
	Redirect     string            `json:"redirect_uri"`
	Accounts     map[string]string `json:"accounts"`
}

type personalSessions interface {
	ProvisionPersonalOIDC(ctx context.Context, issuer, subject, hint string, role model.Role, grant model.OIDCApproval) (*model.User, error)
	RevokePersonalOIDC(ctx context.Context, issuer, subject string) error
	GetUser(context.Context, string) (*model.User, error)
	GenerateToken(*model.User) (*authservice.TokenResult, error)
}

func httpsEndpoint(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && u.Scheme == "https" && u.Hostname() != "" && u.User == nil && u.Fragment == ""
}

// LoadPersonalLogin reads a server-only file. Do not expose the secret in DAG variables.
func LoadPersonalLogin(file, base string, svc personalSessions) (*PersonalLogin, error) {
	data, err := os.ReadFile(file)
	if err != nil {
		return nil, errors.New("cannot read personal OIDC settings")
	}
	return NewPersonalLogin(data, base, svc)
}

// NewPersonalLogin validates an in-memory configuration without a plaintext file.
func NewPersonalLogin(data []byte, base string, svc personalSessions) (*PersonalLogin, error) {
	var cfg personalConfig
	if json.Unmarshal(data, &cfg) != nil || !httpsEndpoint(cfg.Issuer) || strings.Contains(cfg.Issuer, "?") || !httpsEndpoint(cfg.Redirect) || cfg.ClientID == "" || cfg.ClientSecret == "" || len(cfg.Accounts) == 0 && len(cfg.Grants) == 0 {
		return nil, errors.New("invalid personal OIDC settings")
	}
	u, _ := url.Parse(cfg.Redirect)
	if u.RequestURI() != pathutil.BuildPublicEndpointPath(base, "personal-oidc/callback") {
		return nil, errors.New("personal OIDC redirect URI must match the callback path")
	}
	if err := ValidatePersonalPolicy(cfg.Grants, cfg.Accounts); err != nil {
		return nil, err
	}
	return &PersonalLogin{cfg: cfg, sessions: svc, loginPath: pathutil.BuildPublicEndpointPath(base, "login"),
		client: &http.Client{Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
	}, nil
}

// ValidatePersonalPolicy checks rule syntax independently of provider credentials.
func ValidatePersonalPolicy(grants []PersonalGrant, accounts map[string]string) error {
	seen := make(map[[2]string]bool)
	for _, g := range grants {
		key := [2]string{g.Kind, g.Name}
		if (g.Kind != "user" && g.Kind != "group") || g.Name == "" || g.Name != strings.TrimSpace(g.Name) || !g.Role.Valid() || seen[key] {
			return errors.New("invalid or duplicate OIDC grant")
		}
		seen[key] = true
	}
	for subject, id := range accounts {
		if strings.TrimSpace(subject) == "" || strings.TrimSpace(id) == "" {
			return errors.New("empty personal OIDC account binding")
		}
	}
	return nil
}

// Discover lazily so an unavailable provider cannot block local password login.
func (p *PersonalLogin) discover(ctx context.Context) (*oidc.Provider, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.provider == nil {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		// go-oidc v2 retains this context for future JWKS refreshes.
		provider, err := oidc.NewProvider(oidc.ClientContext(context.Background(), p.client), p.cfg.Issuer)
		if err != nil {
			return nil, err
		}
		ep := provider.Endpoint()
		var meta struct {
			Keys string `json:"jwks_uri"`
		}
		if provider.Claims(&meta) != nil || !httpsEndpoint(meta.Keys) || !httpsEndpoint(ep.AuthURL) || !httpsEndpoint(ep.TokenURL) {
			return nil, errors.New("invalid personal OIDC discovery endpoints")
		}
		p.provider = provider
	}
	return p.provider, nil
}

func (p *PersonalLogin) oauth(provider *oidc.Provider) *oauth2.Config {
	return &oauth2.Config{ClientID: p.cfg.ClientID, ClientSecret: p.cfg.ClientSecret, RedirectURL: p.cfg.Redirect, Endpoint: provider.Endpoint(), Scopes: []string{oidc.ScopeOpenID, "profile", "email"}}
}

const personalCookie = "__Host-dagu-personal-oidc"

func personalHeaders(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
}

func (p *PersonalLogin) fail(w http.ResponseWriter, r *http.Request) {
	auditOIDCLogin(p.AuditService, r, "personal_oidc", nil)
	http.Redirect(w, r, p.loginPath+"?error=OpenID+Connect+login+failed", http.StatusSeeOther)
}

// Start begins an authorization code flow with S256 PKCE.
func (p *PersonalLogin) Start(w http.ResponseWriter, r *http.Request) {
	personalHeaders(w)
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	provider, err := p.discover(ctx)
	if err != nil {
		p.fail(w, r)
		return
	}
	state, nonce, verifier := oauth2.GenerateVerifier(), oauth2.GenerateVerifier(), oauth2.GenerateVerifier()
	http.SetCookie(w, &http.Cookie{Name: personalCookie, Value: state + "." + nonce + "." + verifier, Path: "/", Secure: true, HttpOnly: true, SameSite: http.SameSiteLaxMode, MaxAge: 300})
	http.Redirect(w, r, p.oauth(provider).AuthCodeURL(state, oidc.Nonce(nonce), oauth2.S256ChallengeOption(verifier)), http.StatusFound)
}

// Callback authorizes with verified subjects and groups only.
func (p *PersonalLogin) Callback(w http.ResponseWriter, r *http.Request) {
	personalHeaders(w)
	http.SetCookie(w, &http.Cookie{Name: personalCookie, Path: "/", Secure: true, HttpOnly: true, SameSite: http.SameSiteLaxMode, MaxAge: -1})
	session := p.session(r)
	if session == "" {
		p.fail(w, r)
		return
	}
	http.Redirect(w, r, p.loginPath+"#token="+url.QueryEscape(session), http.StatusSeeOther)
}

func (p *PersonalLogin) session(r *http.Request) string {
	cookie, err := r.Cookie(personalCookie)
	if err != nil {
		return ""
	}
	parts := strings.Split(cookie.Value, ".")
	q := r.URL.Query()
	if len(parts) != 3 || parts[0] == "" || parts[1] == "" || parts[2] == "" || len(q["state"]) != 1 || q.Get("state") != parts[0] || len(q["code"]) != 1 || q.Get("code") == "" || q.Has("error") {
		return ""
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	provider, err := p.discover(ctx)
	if err != nil {
		return ""
	}
	tok, err := p.oauth(provider).Exchange(oidc.ClientContext(ctx, p.client), q.Get("code"), oauth2.VerifierOption(parts[2]))
	if err != nil {
		return ""
	}
	raw, _ := tok.Extra("id_token").(string)
	id, err := provider.Verifier(&oidc.Config{ClientID: p.cfg.ClientID}).Verify(ctx, raw)
	if err != nil || id.Nonce != parts[1] || id.Issuer != p.cfg.Issuer {
		return ""
	}
	var claims struct {
		AuthorizedParty string `json:"azp"`
	}
	if id.Claims(&claims) != nil || (len(id.Audience) > 1 || claims.AuthorizedParty != "") && claims.AuthorizedParty != p.cfg.ClientID {
		return ""
	}
	if strings.TrimSpace(id.Subject) == "" {
		return ""
	}
	var user *model.User
	if uid, bound := p.cfg.Accounts[id.Subject]; bound {
		user, err = p.sessions.GetUser(ctx, uid)
		if err != nil {
			user = nil
		}
	}
	decision := EvaluatePersonalPolicy(p.cfg.Grants, p.cfg.Accounts, id.Subject, personalGroups(id), user)
	role := decision.Role
	if decision.Bound || !role.Valid() {
		// A local binding or a lost grant retires the previous SSO login.
		if err := p.sessions.RevokePersonalOIDC(ctx, id.Issuer, id.Subject); err != nil || !role.Valid() {
			return ""
		}
	} else {
		var profile struct {
			Username string `json:"preferred_username"`
		}
		if err = id.Claims(&profile); err == nil {
			grant := model.OIDCApproval{AccessRevision: p.AccessRevision}
			if len(decision.Permissions) == 0 {
				grant.Email = personalVerifiedEmail(id)
			}
			user, err = p.sessions.ProvisionPersonalOIDC(ctx, id.Issuer, id.Subject, profile.Username, role, grant)
		}
		if err != nil || user == nil || user.IsDisabled || user.Role != role {
			// A failed update must not leave an earlier mailbox authorized.
			_ = p.sessions.RevokePersonalOIDC(ctx, id.Issuer, id.Subject)
			return ""
		}
	}
	copyUser := *user
	copyUser.OpsPermissions = decision.Permissions
	copyUser.OpsRevision = p.AccessRevision
	result, err := p.sessions.GenerateToken(&copyUser)
	if err != nil || result.Token == "" {
		return ""
	}
	auditOIDCLogin(p.AuditService, r, "personal_oidc", user)
	return result.Token
}

// A missing or malformed email claim clears approval access without preventing
// sign-in. A display name resembling an email cannot establish ownership.
func personalVerifiedEmail(id *oidc.IDToken) string {
	var claims struct {
		Email    string `json:"email"`
		Verified bool   `json:"email_verified"`
	}
	if id.Claims(&claims) != nil || !claims.Verified || !model.ValidOIDCEmail(claims.Email) {
		return ""
	}
	return claims.Email
}

// Read the verified groups once. Any malformed entry invalidates group grants.
func personalGroups(id *oidc.IDToken) []string {
	var claims struct {
		Groups []string `json:"groups"`
	}
	if id.Claims(&claims) != nil {
		return nil
	}
	for _, group := range claims.Groups {
		if strings.TrimSpace(group) == "" {
			return nil
		}
	}
	return claims.Groups
}

// CheckDiscovery verifies the issuer and HTTPS endpoints before saving.
func (p *PersonalLogin) CheckDiscovery(ctx context.Context) error {
	_, err := p.discover(ctx)
	return err
}

// PersonalDecision identifies the contributing rule indexes, even for a
// conflicting binding. Only a valid Role authorizes sign-in.
type PersonalDecision struct {
	Bound       bool       `json:"bound"`
	Rules       []int      `json:"rules,omitempty"`
	Role        model.Role `json:"role,omitempty"`
	Permissions []string   `json:"permissions,omitempty"`
	Denial      string     `json:"denial,omitempty"`
}

// EvaluatePersonalPolicy is shared by verified sign-in and read-only draft
// preview. local must be the current user for an explicit binding, if any.
func EvaluatePersonalPolicy(grants []PersonalGrant, accounts map[string]string, subject string, groups []string, local *model.User) PersonalDecision {
	grant, rules := personalGrantFor(grants, subject, groups)
	uid, bound := accounts[subject]
	d := PersonalDecision{Bound: bound, Rules: rules}
	switch {
	case bound && (local == nil || local.ID != uid || local.IsDisabled || !local.CanUsePassword() || !local.Role.Valid()):
		d.Denial = "invalidBinding"
	case bound && local.CustomRoleID != "" && len(grants) == 0:
		// An explicit binding follows the password account's permissions.
		permissions, _, err := authservice.ResolveLocalRole(local.CustomRoleID)
		if err != nil || local.Role != model.RoleViewer {
			d.Denial = "invalidBinding"
		} else {
			d.Role, d.Permissions = local.Role, permissions
		}
	case bound && len(grants) == 0:
		d.Role = local.Role
	case !grant.Role.Valid():
		d.Denial = "unmatched"
	// A local binding cannot bypass an active role policy or elevate the grant.
	case bound && (local.CustomRoleID != "" || len(grant.Permissions) > 0 || local.Role != grant.Role):
		d.Denial = "bindingConflict"
	default:
		d.Role, d.Permissions = grant.Role, grant.Permissions
	}
	return d
}

// A direct subject rule replaces group grants. Multiple custom group roles
// contribute their union. A matching built-in role grants its native access.
func personalGrantFor(grants []PersonalGrant, subject string, groups []string) (PersonalGrant, []int) {
	var best PersonalGrant
	var bestIndex int
	var custom []int
	var permissions []string
	for i, g := range grants {
		if g.Kind == "user" && subject == g.Name {
			return g, []int{i}
		}
		if g.Kind != "group" || !slices.Contains(groups, g.Name) {
			continue
		}
		if len(g.Permissions) == 0 {
			if g.Role.Outranks(best.Role) {
				best, bestIndex = g, i
			}
		} else {
			custom = append(custom, i)
			for _, perm := range g.Permissions {
				if !slices.Contains(permissions, perm) {
					permissions = append(permissions, perm)
				}
			}
		}
	}
	if best.Role.Valid() {
		return best, []int{bestIndex}
	}
	if len(permissions) == 0 {
		return PersonalGrant{}, nil
	}
	return PersonalGrant{Role: model.RoleViewer, Permissions: permissions}, custom
}
