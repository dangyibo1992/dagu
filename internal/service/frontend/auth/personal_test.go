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
	mux.HandleFunc("/token", func(w http.ResponseWriter, r *http.Request) {
		code, err := url.ParseQuery(r.FormValue("code"))
		if err != nil || code.Get("challenge") != oauth2.S256ChallengeFromVerifier(r.FormValue("code_verifier")) {
			http.Error(w, "bad PKCE", 400)
			return
		}
		claims := jwt.MapClaims{"iss": server.URL, "aud": "test-client", "sub": "approved", "exp": time.Now().Add(time.Minute).Unix(), "nonce": code.Get("nonce")}
		switch code.Get("case") {
		case "wrong nonce":
			claims["nonce"] = "wrong"
		case "wrong subject":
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
	data, err := json.Marshal(cfg)
	require.NoError(t, err)
	require.NoError(t, os.WriteFile(file, data, 0600))
	store := &personalStore{user: &model.User{ID: "local-id", Username: "alice", Role: model.RoleAdmin}}
	secret, err := model.NewTokenSecret(make([]byte, 32))
	require.NoError(t, err)
	svc := authservice.New(store, authservice.Config{TokenSecret: secret})
	_, err = LoadPersonalLogin(file, "/wrong", svc)
	require.Error(t, err)
	login, err := LoadPersonalLogin(file, "/base", svc)
	require.NoError(t, err)
	login.client = server.Client()
	for _, name := range []string{"ok", "wrong state", "wrong subject", "wrong nonce", "wrong issuer", "wrong audience", "expired", "disabled", "missing cookie"} {
		t.Run(name, func(t *testing.T) {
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
			if name != "ok" {
				require.Empty(t, loc.Fragment)
				require.NotEmpty(t, loc.Query().Get("error"))
				return
			}
			fragment, err := url.ParseQuery(loc.Fragment)
			require.NoError(t, err)
			user, err := svc.GetUserFromToken(t.Context(), fragment.Get("token"))
			require.NoError(t, err)
			require.Equal(t, store.user.ID, user.ID)
		})
	}
}
