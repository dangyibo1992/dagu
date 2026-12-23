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
	model "github.com/dagucloud/dagu/v2/internal/auth"
	authservice "github.com/dagucloud/dagu/v2/internal/service/auth"
	"github.com/dagucloud/dagu/v2/internal/service/frontend/api/pathutil"
	"golang.org/x/oauth2"
)

// PersonalLogin accepts explicit local bindings and OIDC RBAC grants,
// optionally only for members of configured groups.
type PersonalLogin struct {
	AccessRevision int64
	cfg            personalConfig
	sessions       personalSessions
	loginPath      string
	mu             sync.Mutex
	provider       *oidc.Provider
	client         *http.Client
}

type PersonalGrant struct {
	Permissions []string   `json:"permissions,omitempty"`
	Kind        string     `json:"kind"`
	Name        string     `json:"name"`
	Role        model.Role `json:"role"`
}

type personalConfig struct {
	Grants        []PersonalGrant   `json:"grants,omitempty"`
	Issuer        string            `json:"issuer"`
	ClientID      string            `json:"client_id"`
	ClientSecret  string            `json:"client_secret"`
	Redirect      string            `json:"redirect_uri"`
	AllowedGroups []string          `json:"allowedGroups"`
	Accounts      map[string]string `json:"accounts"`
}

type personalSessions interface {
	ProvisionPersonalOIDC(context.Context, string, string, string, model.Role) (*model.User, error)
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
	seen := make(map[[2]string]bool)
	for _, g := range cfg.Grants {
		key := [2]string{g.Kind, g.Name}
		if (g.Kind != "user" && g.Kind != "group") || g.Name == "" || g.Name != strings.TrimSpace(g.Name) || !g.Role.Valid() || seen[key] {
			return nil, errors.New("invalid or duplicate OIDC grant")
		}
		seen[key] = true
	}
	for subject, id := range cfg.Accounts {
		if strings.TrimSpace(subject) == "" || strings.TrimSpace(id) == "" {
			return nil, errors.New("empty personal OIDC account binding")
		}
	}
	// An empty list would otherwise read as no restriction.
	var settings map[string]json.RawMessage
	if err := json.Unmarshal(data, &settings); err != nil {
		return nil, err
	}
	if _, present := settings["allowedGroups"]; present && len(cfg.AllowedGroups) == 0 {
		return nil, errors.New("empty personal OIDC allowedGroups")
	}
	for _, group := range cfg.AllowedGroups {
		if strings.TrimSpace(group) == "" {
			return nil, errors.New("blank personal OIDC allowed group")
		}
	}
	return &PersonalLogin{cfg: cfg, sessions: svc, loginPath: pathutil.BuildPublicEndpointPath(base, "login"),
		client: &http.Client{Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
	}, nil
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
	return &oauth2.Config{ClientID: p.cfg.ClientID, ClientSecret: p.cfg.ClientSecret, RedirectURL: p.cfg.Redirect, Endpoint: provider.Endpoint(), Scopes: []string{oidc.ScopeOpenID, "profile"}}
}

const personalCookie = "__Host-dagu-personal-oidc"

func personalHeaders(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
}

func (p *PersonalLogin) fail(w http.ResponseWriter, r *http.Request) {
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
	if len(p.cfg.AllowedGroups) > 0 && !personalGroupAllowed(id, p.cfg.AllowedGroups) {
		return ""
	}
	if strings.TrimSpace(id.Subject) == "" {
		return ""
	}
	grant := p.roleFor(id)
	role := grant.Role
	var user *model.User
	if uid, bound := p.cfg.Accounts[id.Subject]; bound {
		user, err = p.sessions.GetUser(ctx, uid)
		if err != nil || user == nil || user.ID != uid || user.IsDisabled || !user.CanUsePassword() || !user.Role.Valid() {
			return ""
		}
		// A legacy binding cannot bypass an active role policy or elevate the grant.
		if len(grant.Permissions) > 0 || len(p.cfg.Grants) > 0 && user.Role != role {
			return ""
		}
	} else {
		if !role.Valid() {
			return ""
		}
		var profile struct {
			Username string `json:"preferred_username"`
		}
		if id.Claims(&profile) != nil {
			return ""
		}
		user, err = p.sessions.ProvisionPersonalOIDC(ctx, id.Issuer, id.Subject, profile.Username, role)
		if err != nil || user == nil || user.IsDisabled || user.Role != role {
			return ""
		}
	}
	copyUser := *user
	copyUser.OpsPermissions = grant.Permissions
	copyUser.OpsRevision = p.AccessRevision
	result, err := p.sessions.GenerateToken(&copyUser)
	if err != nil {
		return ""
	}
	return result.Token
}

// personalGroupAllowed checks only the verified ID token's groups claim, which must
// be an array of strings sharing an exact entry with allowed. Anything else fails closed.
func personalGroupAllowed(id *oidc.IDToken, allowed []string) bool {
	var claims map[string]json.RawMessage
	if id.Claims(&claims) != nil {
		return false
	}
	var groups []*string
	if json.Unmarshal(claims["groups"], &groups) != nil {
		return false
	}
	matched := false
	for _, group := range groups {
		if group == nil || strings.TrimSpace(*group) == "" {
			return false
		}
		matched = matched || slices.Contains(allowed, *group)
	}
	return matched
}

// CheckDiscovery verifies the issuer and HTTPS endpoints before saving.
func (p *PersonalLogin) CheckDiscovery(ctx context.Context) error {
	_, err := p.discover(ctx)
	return err
}

// A direct subject rule replaces group grants. Multiple custom group roles
// contribute their union. A matching built-in role grants its native access.
func (p *PersonalLogin) roleFor(id *oidc.IDToken) PersonalGrant {
	var best PersonalGrant
	var permissions []string
	for _, g := range p.cfg.Grants {
		if g.Kind == "user" && id.Subject == g.Name {
			return g
		}
		if g.Kind != "group" || !personalGroupAllowed(id, []string{g.Name}) {
			continue
		}
		if len(g.Permissions) == 0 {
			if g.Role.Outranks(best.Role) {
				best = g
			}
		} else {
			for _, perm := range g.Permissions {
				if !slices.Contains(permissions, perm) {
					permissions = append(permissions, perm)
				}
			}
		}
	}
	if best.Role.Valid() || len(permissions) == 0 {
		return best
	}
	return PersonalGrant{Role: model.RoleViewer, Permissions: permissions}
}
