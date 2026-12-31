// SPDX-License-Identifier: GPL-3.0-or-later

package auth

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/audit"
	model "github.com/dagucloud/dagu/v2/internal/auth"
	db "github.com/dagucloud/dagu/v2/internal/persis/store"
	"github.com/dagucloud/dagu/v2/internal/persis/testutil"
	authservice "github.com/dagucloud/dagu/v2/internal/service/auth"
	"github.com/golang-jwt/jwt/v5"
	"github.com/stretchr/testify/require"
	"golang.org/x/oauth2"
	jose "gopkg.in/go-jose/go-jose.v2"
)

type personalStore struct {
	model.UserStore
	user *model.User
}

func (s *personalStore) GetByID(_ context.Context, id string) (*model.User, error) {
	if id != s.user.ID {
		return nil, model.ErrUserNotFound
	}
	return s.user, nil
}

func (s *personalStore) GetByOIDCIdentity(context.Context, string, string) (*model.User, error) {
	return nil, model.ErrOIDCIdentityNotFound
}

func TestPersonalLogin(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	require.NoError(t, err)
	mux := http.NewServeMux()
	server := httptest.NewTLSServer(mux)
	defer server.Close()
	mux.HandleFunc("/.well-known/openid-configuration", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]string{"issuer": server.URL, "authorization_endpoint": server.URL + "/authorize", "token_endpoint": server.URL + "/token", "jwks_uri": server.URL + "/keys"})
	})
	mux.HandleFunc("/keys", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(jose.JSONWebKeySet{Keys: []jose.JSONWebKey{{Key: &key.PublicKey, KeyID: "one"}}})
	})
	// Groups claims issued for the cases that carry one; other cases omit the claim.
	groups := map[string]any{
		"group member":      []string{"users", "dagu-admins"},
		"group unmapped":    []string{"dagu-admins"},
		"group other":       []string{"legacy-only"},
		"group wrong case":  []string{"Dagu-Admins"},
		"group empty":       []string{},
		"group not array":   "dagu-admins",
		"group null":        []any{"dagu-admins", nil},
		"group not strings": []any{"dagu-admins", 1},
	}
	mux.HandleFunc("/token", func(w http.ResponseWriter, r *http.Request) {
		code, err := url.ParseQuery(r.FormValue("code"))
		if err != nil || code.Get("challenge") != oauth2.S256ChallengeFromVerifier(r.FormValue("code_verifier")) {
			http.Error(w, "bad PKCE", 400)
			return
		}
		claims := jwt.MapClaims{"preferred_username": "alice+ops@example.org", "iss": server.URL, "aud": "test-client", "sub": "approved", "exp": time.Now().Add(time.Minute).Unix(), "nonce": code.Get("nonce")}
		if value, ok := groups[code.Get("case")]; ok {
			claims["groups"] = value
		}
		switch code.Get("case") {
		case "group member":
			claims["email"], claims["email_verified"] = "verified@example.org", true
		case "changed email":
			claims["email"], claims["email_verified"] = "changed@example.org", true
		case "unverified":
			claims["email"], claims["email_verified"] = "verified@example.org", false
		case "missing verification":
			claims["email"] = "verified@example.org"
		case "invalid verification":
			claims["email"], claims["email_verified"] = "verified@example.org", "true"
		case "invalid email":
			claims["email"], claims["email_verified"] = "Alice <alice@example.org>", true
		case "missing email":
			claims["email_verified"] = true
		case "wrong nonce":
			claims["nonce"] = "wrong"
		case "wrong subject", "group unmapped":
			claims["sub"] = "other"
		case "wrong audience":
			claims["aud"] = "other"
		case "expired":
			claims["exp"] = 1
		case "wrong issuer":
			claims["iss"] = "https://other.example"
		}
		token := jwt.NewWithClaims(jwt.SigningMethodRS256, claims)
		token.Header["kid"] = "one"
		signed, err := token.SignedString(key)
		if err != nil {
			t.Error(err)
			return
		}
		if code.Get("case") == "invalid signature" {
			signed = signed[:strings.LastIndexByte(signed, '.')+1] + "AA"
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"access_token": "test", "id_token": signed, "token_type": "Bearer"})
	})
	file := filepath.Join(t.TempDir(), "settings.json")
	cfg := personalConfig{Issuer: server.URL, ClientID: "test-client", ClientSecret: "test-secret", Redirect: "https://app.example/base/personal-oidc/callback", Accounts: map[string]string{"approved": "local-id"}}
	store := &personalStore{user: &model.User{ID: "local-id", Username: "alice", Role: model.RoleAdmin}}
	secret, err := model.NewTokenSecret(make([]byte, 32))
	require.NoError(t, err)
	svc := authservice.New(store, authservice.Config{TokenSecret: secret})
	write := func(t *testing.T) {
		t.Helper()
		// A retired filter in an existing file must neither deny nor grant access.
		data, err := json.Marshal(struct {
			personalConfig
			Legacy []string `json:"allowedGroups"`
		}{cfg, []string{"legacy-only"}})
		require.NoError(t, err)
		require.NoError(t, os.WriteFile(file, data, 0600))
	}
	open := func(t *testing.T, base string) *PersonalLogin {
		t.Helper()
		login, err := LoadPersonalLogin(file, base, svc)
		require.NoError(t, err)
		login.client = server.Client()
		return login
	}
	// signIn runs one authorization code flow and returns the redirect to the
	// login page.
	signIn := func(t *testing.T, login *PersonalLogin, name string) *url.URL {
		t.Helper()
		store.user.IsDisabled = name == "disabled"
		start := httptest.NewRecorder()
		login.Start(start, httptest.NewRequest("GET", "/", nil))
		require.Equal(t, 302, start.Code)
		location, err := start.Result().Location()
		require.NoError(t, err)
		params := location.Query()
		require.Contains(t, strings.Fields(params.Get("scope")), "email")
		require.Equal(t, "S256", params.Get("code_challenge_method"))
		require.Equal(t, cfg.Redirect, params.Get("redirect_uri"))
		state := params.Get("state")
		if name == "wrong state" {
			state = "bad"
		}
		code := url.Values{"case": {name}, "nonce": {params.Get("nonce")}, "challenge": {params.Get("code_challenge")}}
		request := httptest.NewRequest("GET", cfg.Redirect+"?state="+state+"&code="+url.QueryEscape(code.Encode()), nil)
		if name != "missing cookie" {
			request.AddCookie(start.Result().Cookies()[0])
		}
		result := httptest.NewRecorder()
		login.Callback(result, request)
		require.Equal(t, 303, result.Code)
		require.Negative(t, result.Result().Cookies()[0].MaxAge)
		loc, err := result.Result().Location()
		require.NoError(t, err)
		require.Equal(t, "/base/login", loc.Path)
		return loc
	}
	// A denial redirects with the generic error. A success carries a session
	// for the mapped local account.
	signedIn := func(t *testing.T, loc *url.URL, want bool) {
		t.Helper()
		if !want {
			require.Empty(t, loc.Fragment)
			require.NotEmpty(t, loc.Query().Get("error"))
			return
		}
		fragment, err := url.ParseQuery(loc.Fragment)
		require.NoError(t, err)
		user, err := svc.GetUserFromToken(t.Context(), fragment.Get("token"))
		require.NoError(t, err)
		require.Equal(t, store.user.ID, user.ID)
	}

	write(t)
	_, err = LoadPersonalLogin(file, "/wrong", svc)
	require.Error(t, err)
	login := open(t, "/base")
	for _, name := range []string{"ok", "wrong state", "wrong subject", "wrong nonce", "wrong issuer", "wrong audience", "expired", "disabled", "missing cookie"} {
		t.Run(name, func(t *testing.T) {
			signedIn(t, signIn(t, login, name), name == "ok")
		})
	}
	signedIn(t, signIn(t, login, "group unmapped"), false)

	t.Run("audit", func(t *testing.T) {
		t.Cleanup(func() { store.user.IsDisabled = false })
		login := open(t, "/base")
		log := &oidcAuditStore{err: errors.New("audit storage unavailable")}
		login.AuditService = audit.New(log)
		signedIn(t, signIn(t, login, "group member"), true)
		requireOIDCAudit(t, log.entries, "personal_oidc", store.user)
		for _, name := range []string{"wrong state", "wrong nonce", "wrong subject", "disabled"} {
			log.entries = nil
			signedIn(t, signIn(t, login, name), false)
			requireOIDCAudit(t, log.entries, "personal_oidc", nil)
		}
	})

	t.Run("approval identity", func(t *testing.T) {
		original := cfg
		defer func() { cfg = original }()
		ctx := t.Context()
		users, err := db.NewUserStore(testutil.NewMemoryBackend().Collection("users"))
		require.NoError(t, err)
		require.NoError(t, users.Create(ctx, store.user))
		sessions := authservice.New(users, authservice.Config{TokenSecret: secret})
		cfg.Accounts = nil
		cfg.Grants = []PersonalGrant{{Kind: "user", Name: "approved", Role: model.RoleOperator}}
		write(t)
		login := open(t, "/base")
		login.sessions = sessions
		login.AccessRevision = 7
		check := func(name string, ok bool, email string) string {
			t.Helper()
			loc := signIn(t, login, name)
			fragment, err := url.ParseQuery(loc.Fragment)
			require.NoError(t, err)
			require.Equal(t, ok, fragment.Get("token") != "", name)
			u, err := users.GetByOIDCIdentity(ctx, server.URL, "approved")
			require.NoError(t, err)
			require.Equal(t, email, u.OIDCApproval.Email, name)
			if email != "" {
				require.Equal(t, login.AccessRevision, u.OIDCApproval.AccessRevision)
				require.Greater(t, u.OIDCApproval.ExpiresAt, time.Now().Unix())
			}
			return fragment.Get("token")
		}
		check("group member", true, "verified@example.org")
		check("changed email", true, "changed@example.org")
		for _, name := range []string{"wrong nonce", "wrong issuer", "wrong audience", "expired", "invalid signature"} {
			check(name, false, "changed@example.org")
		}
		for _, name := range []string{"unverified", "missing verification", "invalid verification", "invalid email", "missing email", "no groups"} {
			check(name, true, "")
			check("group member", true, "verified@example.org")
		}
		// File-based grants have no settings revision. Losing the group
		// must still retire both the approval identity and the web token.
		login.AccessRevision = 0
		login.cfg.Grants = []PersonalGrant{{Kind: "group", Name: "dagu-admins", Role: model.RoleOperator}}
		for range 2 {
			token := check("group member", true, "verified@example.org")
			_, err := sessions.GetUserFromToken(ctx, token)
			require.NoError(t, err)
			check("group other", false, "")
			_, err = sessions.GetUserFromToken(ctx, token)
			require.Error(t, err)
		}
		check("group member", true, "verified@example.org")
		login.cfg.Grants = []PersonalGrant{{Kind: "group", Name: "dagu-admins", Role: model.RoleViewer, Permissions: []string{"execute"}}}
		check("group member", true, "")
		// A scoped viewer cannot be provisioned as a global operator.
		u, err := users.GetByOIDCIdentity(ctx, server.URL, "approved")
		require.NoError(t, err)
		scoped := &model.WorkspaceAccess{Grants: []model.WorkspaceGrant{{Workspace: "ops", Role: model.RoleOperator}}}
		_, err = users.Patch(ctx, u.ID, model.UserPatch{WorkspaceAccess: scoped})
		require.NoError(t, err)
		viewer := []PersonalGrant{{Kind: "user", Name: "approved", Role: model.RoleViewer}}
		login.cfg.Grants = viewer
		check("group member", true, "verified@example.org")
		login.cfg.Grants = cfg.Grants
		check("changed email", false, "")
		login.cfg.Grants = viewer
		check("group member", true, "verified@example.org")
		login.cfg.Grants, login.cfg.Accounts = nil, original.Accounts
		check("group member", true, "")
	})

	t.Run("provision only matching identities", func(t *testing.T) {
		users, err := db.NewUserStore(testutil.NewMemoryBackend().Collection("users"))
		require.NoError(t, err)
		sessions := authservice.New(users, authservice.Config{TokenSecret: secret})
		cfg.Accounts = nil
		cfg.Grants = []PersonalGrant{{Kind: "group", Name: "dagu-admins", Role: model.RoleDeveloper}, {Kind: "group", Name: "users", Role: model.RoleOperator}}
		write(t)
		login := open(t, "/base")
		login.sessions = sessions
		ctx := t.Context()
		for _, name := range []string{"no groups", "group empty", "group other", "group not array", "group wrong case", "group not strings", "wrong audience", "group null"} {
			signedIn(t, signIn(t, login, name), false)
		}
		count, err := users.Count(ctx)
		require.NoError(t, err)
		require.Zero(t, count)
		tokenFor := func(name string) string {
			loc := signIn(t, login, name)
			fragment, err := url.ParseQuery(loc.Fragment)
			require.NoError(t, err)
			require.NotEmpty(t, fragment.Get("token"))
			return fragment.Get("token")
		}
		first := tokenFor("group member")
		u, err := sessions.GetUserFromToken(ctx, first)
		require.NoError(t, err)
		require.Equal(t, model.RoleDeveloper, u.Role)
		require.Equal(t, "alice+ops@example.org", u.Username)
		require.True(t, u.IsOIDCUser())
		require.Empty(t, u.PasswordHash)
		cfg.Grants = append(cfg.Grants, PersonalGrant{Kind: "user", Name: "approved", Role: model.RoleViewer})
		write(t)
		login = open(t, "/base")
		login.sessions = sessions
		for _, name := range []string{"group member", "no groups"} {
			next, err := sessions.GetUserFromToken(ctx, tokenFor(name))
			require.NoError(t, err)
			require.Equal(t, u.ID, next.ID)
			require.Equal(t, model.RoleViewer, next.Role)
		}
		_, err = sessions.GetUserFromToken(ctx, first)
		require.Error(t, err)
		count, err = users.Count(ctx)
		require.NoError(t, err)
		require.EqualValues(t, 1, count)
		cfg.Grants = []PersonalGrant{
			{Kind: "group", Name: "dagu-admins", Role: model.RoleViewer, Permissions: []string{"edit"}},
			{Kind: "group", Name: "users", Role: model.RoleViewer, Permissions: []string{"users"}},
		}
		write(t)
		login = open(t, "/base")
		login.sessions = sessions
		scoped := tokenFor("group member")
		_, err = sessions.GetUserFromToken(ctx, scoped)
		require.Error(t, err)
		principal, err := sessions.GetUserFromToken(model.WithOpsPermissions(ctx), scoped)
		require.NoError(t, err)
		require.ElementsMatch(t, []string{"edit", "users"}, principal.OpsPermissions)
		require.Empty(t, principal.OIDCApproval.Email)
		require.Error(t, sessions.SetSSODisabled(ctx, u.ID, u.ID, true))
		require.NoError(t, sessions.SetSSODisabled(ctx, "other", u.ID, true))
		_, err = sessions.GetUserFromToken(model.WithOpsPermissions(ctx), scoped)
		require.Error(t, err)
		require.NoError(t, sessions.SetSSODisabled(ctx, "other", u.ID, false))
		_, err = sessions.GetUserFromToken(model.WithOpsPermissions(ctx), scoped)
		require.Error(t, err)
		disabled := true
		_, err = users.Patch(ctx, u.ID, model.UserPatch{IsDisabled: &disabled})
		require.NoError(t, err)
		signedIn(t, signIn(t, login, "group member"), false)
	})
}
