// SPDX-License-Identifier: GPL-3.0-or-later

package auth

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"testing"
	"time"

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
		"group other":       []string{"users"},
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
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"access_token": "test", "id_token": signed, "token_type": "Bearer"})
	})
	file := filepath.Join(t.TempDir(), "settings.json")
	cfg := personalConfig{Issuer: server.URL, ClientID: "test-client", ClientSecret: "test-secret", Redirect: "https://app.example/base/personal-oidc/callback", Accounts: map[string]string{"approved": "local-id"}}
	store := &personalStore{user: &model.User{ID: "local-id", Username: "alice", Role: model.RoleAdmin}}
	secret, err := model.NewTokenSecret(make([]byte, 32))
	require.NoError(t, err)
	svc := authservice.New(store, authservice.Config{TokenSecret: secret})
	// write stores the settings with the given groups. A nil list leaves the key
	// out, as in files written before allowedGroups existed.
	write := func(t *testing.T, list []string) {
		t.Helper()
		cfg.AllowedGroups = list
		data, err := json.Marshal(cfg)
		require.NoError(t, err)
		if list == nil {
			var old map[string]json.RawMessage
			require.NoError(t, json.Unmarshal(data, &old))
			delete(old, "allowedGroups")
			data, err = json.Marshal(old)
			require.NoError(t, err)
		}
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

	write(t, nil)
	_, err = LoadPersonalLogin(file, "/wrong", svc)
	require.Error(t, err)
	login := open(t, "/base")
	for _, name := range []string{"ok", "wrong state", "wrong subject", "wrong nonce", "wrong issuer", "wrong audience", "expired", "disabled", "missing cookie"} {
		t.Run(name, func(t *testing.T) {
			signedIn(t, signIn(t, login, name), name == "ok")
		})
	}
	t.Run("null groups setting", func(t *testing.T) {
		cfg.AllowedGroups = nil
		data, err := json.Marshal(cfg)
		require.NoError(t, err)
		require.NoError(t, os.WriteFile(file, data, 0600))
		_, err = LoadPersonalLogin(file, "/base", svc)
		require.Error(t, err)
	})
	for name, list := range map[string][]string{"empty groups": {}, "blank group": {"dagu-admins", " "}} {
		t.Run(name, func(t *testing.T) {
			write(t, list)
			_, err := LoadPersonalLogin(file, "/base", svc)
			require.Error(t, err)
		})
	}
	// With allowedGroups set, one exact group match admits the identity, which
	// must still map to an account. A missing or malformed claim fails closed.
	write(t, []string{"auditors", "dagu-admins"})
	login = open(t, "/base")
	for _, name := range []string{"group member", "group unmapped", "no groups", "group other", "group wrong case", "group empty", "group not array", "group null", "group not strings"} {
		t.Run(name, func(t *testing.T) {
			signedIn(t, signIn(t, login, name), name == "group member")
		})
	}

	t.Run("provision only matching identities", func(t *testing.T) {
		users, err := db.NewUserStore(testutil.NewMemoryBackend().Collection("users"))
		require.NoError(t, err)
		sessions := authservice.New(users, authservice.Config{TokenSecret: secret})
		cfg.Accounts = nil
		cfg.Grants = []PersonalGrant{{Kind: "group", Name: "dagu-admins", Role: model.RoleDeveloper}, {Kind: "group", Name: "users", Role: model.RoleOperator}}
		write(t, nil)
		login := open(t, "/base")
		login.sessions = sessions
		ctx := t.Context()
		for _, name := range []string{"no groups", "group wrong case", "group not strings", "wrong audience", "group null"} {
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
		write(t, nil)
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
		write(t, nil)
		login = open(t, "/base")
		login.sessions = sessions
		scoped := tokenFor("group member")
		_, err = sessions.GetUserFromToken(ctx, scoped)
		require.Error(t, err)
		principal, err := sessions.GetUserFromToken(model.WithOpsPermissions(ctx), scoped)
		require.NoError(t, err)
		require.ElementsMatch(t, []string{"edit", "users"}, principal.OpsPermissions)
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
