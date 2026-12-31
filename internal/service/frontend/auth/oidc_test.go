// Copyright The Dagu Authors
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
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/audit"
	model "github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/license"
	"github.com/dagucloud/dagu/v2/internal/persis/store"
	"github.com/dagucloud/dagu/v2/internal/persis/testutil"
	authservice "github.com/dagucloud/dagu/v2/internal/service/auth"
	"github.com/dagucloud/dagu/v2/internal/service/oidcprovision"
	"github.com/golang-jwt/jwt/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/oauth2"
	jose "gopkg.in/go-jose/go-jose.v2"
)

type oidcAuditStore struct {
	audit.Store
	entries []*audit.Entry
	err     error
}

func (s *oidcAuditStore) Append(_ context.Context, entry *audit.Entry) error {
	s.entries = append(s.entries, entry)
	return s.err
}

func requireOIDCAudit(t *testing.T, entries []*audit.Entry, method string, user *model.User) {
	t.Helper()
	require.Len(t, entries, 1)
	entry := entries[0]
	require.Equal(t, audit.CategoryUser, entry.Category)
	require.Equal(t, "ui", entry.Source)
	require.Equal(t, "oidc", entry.CredentialType)
	require.Equal(t, "192.0.2.1", entry.IPAddress)
	require.JSONEq(t, `{"method":"`+method+`"}`, entry.Details)
	if user == nil {
		require.Equal(t, "login_failed", entry.Action)
		require.Equal(t, "failed", entry.Result)
		require.Empty(t, entry.UserID)
		require.Empty(t, entry.Username)
		return
	}
	require.Equal(t, "login", entry.Action)
	require.Equal(t, "succeeded", entry.Result)
	require.Equal(t, user.ID, entry.UserID)
	require.Equal(t, user.Username, entry.Username)
}

func TestOIDCProviderErrorAudit(t *testing.T) {
	log := &oidcAuditStore{}
	cfg := &BuiltinOIDCConfig{
		AuditService:         audit.New(log),
		InitialSetupComplete: func(context.Context) (bool, error) { return true, nil },
	}
	req := httptest.NewRequest(http.MethodGet, "/oidc-callback?state=state&error=denied&error_description=private-message", nil)
	req.AddCookie(&http.Cookie{Name: cookieState, Value: "state"})
	BuiltinOIDCCallbackHandler(cfg).ServeHTTP(httptest.NewRecorder(), req)
	requireOIDCAudit(t, log.entries, "oidc", nil)
	data, err := json.Marshal(log.entries)
	require.NoError(t, err)
	require.NotContains(t, string(data), "private-message")
}

func TestBuiltinOIDCHandlersRequireInitialSetup(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		path    string
		handler func(*BuiltinOIDCConfig) http.HandlerFunc
	}{
		{name: "login", path: "/dagu/oidc-login", handler: BuiltinOIDCLoginHandler},
		{name: "callback", path: "/dagu/oidc-callback", handler: BuiltinOIDCCallbackHandler},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			cfg := &BuiltinOIDCConfig{
				LoginBasePath: "/dagu",
				InitialSetupComplete: func(context.Context) (bool, error) {
					return false, nil
				},
			}
			recorder := httptest.NewRecorder()

			tt.handler(cfg).ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, tt.path, nil))

			assert.Equal(t, http.StatusFound, recorder.Code)
			assert.Equal(t, "/dagu/setup", recorder.Header().Get("Location"))
		})
	}
}

func TestBuiltinOIDCLoginHandlerFailsClosedWhenSetupCheckFails(t *testing.T) {
	t.Parallel()

	cfg := &BuiltinOIDCConfig{
		LoginBasePath: "/dagu",
		InitialSetupComplete: func(context.Context) (bool, error) {
			return false, errors.New("storage unavailable")
		},
	}
	recorder := httptest.NewRecorder()

	BuiltinOIDCLoginHandler(cfg).ServeHTTP(
		recorder,
		httptest.NewRequest(http.MethodGet, "/dagu/oidc-login", nil),
	)

	assert.Equal(t, http.StatusFound, recorder.Code)
	assert.Equal(t, "/dagu/setup", recorder.Header().Get("Location"))
}

func TestBuiltinOIDCLoginHandlerAllowsCompletedSetup(t *testing.T) {
	t.Parallel()

	cfg := &BuiltinOIDCConfig{
		OAuth2Config: &oauth2.Config{
			Endpoint: oauth2.Endpoint{AuthURL: "https://idp.example.com/authorize"},
		},
		LoginBasePath: "/dagu",
		InitialSetupComplete: func(context.Context) (bool, error) {
			return true, nil
		},
	}
	recorder := httptest.NewRecorder()

	BuiltinOIDCLoginHandler(cfg).ServeHTTP(
		recorder,
		httptest.NewRequest(http.MethodGet, "/dagu/oidc-login", nil),
	)

	assert.Equal(t, http.StatusFound, recorder.Code)
	assert.Contains(t, recorder.Header().Get("Location"), "https://idp.example.com/authorize?")
}

func TestBuiltinOIDCCallbackHandlerAllowsCompletedSetup(t *testing.T) {
	t.Parallel()

	cfg := &BuiltinOIDCConfig{
		LoginBasePath: "/dagu",
		InitialSetupComplete: func(context.Context) (bool, error) {
			return true, nil
		},
	}
	recorder := httptest.NewRecorder()

	BuiltinOIDCCallbackHandler(cfg).ServeHTTP(
		recorder,
		httptest.NewRequest(http.MethodGet, "/dagu/oidc-callback", nil),
	)

	assert.Equal(t, http.StatusFound, recorder.Code)
	assert.Contains(t, recorder.Header().Get("Location"), "/dagu/login?error=Authentication+failed")
}

type noBuiltinSSO struct{ license.Checker }

func (noBuiltinSSO) IsFeatureEnabled(string) bool { return false }

func TestBuiltinOIDCApproval(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	require.NoError(t, err)
	mux := http.NewServeMux()
	server := httptest.NewServer(mux)
	defer server.Close()
	mux.HandleFunc("/.well-known/openid-configuration", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]string{
			"issuer": server.URL, "authorization_endpoint": server.URL + "/authorize",
			"token_endpoint": server.URL + "/token", "jwks_uri": server.URL + "/keys",
			"userinfo_endpoint": server.URL + "/userinfo",
		})
	})
	mux.HandleFunc("/keys", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(jose.JSONWebKeySet{Keys: []jose.JSONWebKey{{Key: &key.PublicKey, KeyID: "one"}}})
	})
	mux.HandleFunc("/token", func(w http.ResponseWriter, r *http.Request) {
		code := r.FormValue("code")
		claims := jwt.MapClaims{
			"iss": server.URL, "aud": "test", "sub": "alice", "nonce": "nonce", "exp": time.Now().Add(time.Minute).Unix(),
			"email": "alice@example.org", "email_verified": code != "unverified",
		}
		token := jwt.NewWithClaims(jwt.SigningMethodRS256, claims)
		token.Header["kid"] = "one"
		signed, err := token.SignedString(key)
		if err != nil {
			t.Error(err)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"access_token": code, "id_token": signed, "token_type": "Bearer"})
	})
	mux.HandleFunc("/userinfo", func(w http.ResponseWriter, r *http.Request) {
		info := map[string]any{"sub": "alice"}
		switch r.Header.Get("Authorization") {
		case "Bearer mismatch":
			info["sub"] = "other"
		case "Bearer changed":
			info["email"], info["email_verified"] = "new@example.org", true
		case "Bearer missing":
			info["email"] = "new@example.org"
		case "Bearer invalid":
			info["email"], info["email_verified"] = "not an address@example.org", true
		case "Bearer denied":
			info["email"], info["email_verified"] = "alice@other.org", true
		}
		_ = json.NewEncoder(w).Encode(info)
	})

	users, err := store.NewUserStore(testutil.NewMemoryBackend().Collection("users"))
	require.NoError(t, err)
	secret, err := model.NewTokenSecret(make([]byte, 32))
	require.NoError(t, err)
	service := authservice.New(users, authservice.Config{TokenSecret: secret})
	provision, err := oidcprovision.New(users, oidcprovision.Config{
		Issuer: server.URL, AutoSignup: true, DefaultRole: model.RoleOperator, AllowedDomains: []string{"example.org"},
	})
	require.NoError(t, err)
	cfg, err := InitBuiltinOIDCConfig(t.Context(), config.AuthOIDC{
		Issuer: server.URL, ClientID: "test", ClientSecret: "secret", ClientURL: "https://app.example.org",
	}, service, provision, "/")
	require.NoError(t, err)
	cfg.InitialSetupComplete = func(context.Context) (bool, error) { return true, nil }
	require.False(t, (*BuiltinOIDCConfig)(nil).AllowsApprovalIssuer(server.URL))
	require.False(t, cfg.AllowsApprovalIssuer("https://other.example.org"))
	require.True(t, cfg.AllowsApprovalIssuer(server.URL))
	cfg.LicenseChecker = noBuiltinSSO{}
	require.False(t, cfg.AllowsApprovalIssuer(server.URL))
	cfg.LicenseChecker = nil
	login := func(code string, allowed bool, expected string) {
		t.Helper()
		log := &oidcAuditStore{}
		cfg.AuditService = audit.New(log)
		request := httptest.NewRequest(http.MethodGet, "/oidc-callback?state=state&code="+code, nil)
		request.AddCookie(&http.Cookie{Name: cookieState, Value: "state"})
		request.AddCookie(&http.Cookie{Name: cookieNonce, Value: "nonce"})
		result := httptest.NewRecorder()
		BuiltinOIDCCallbackHandler(cfg).ServeHTTP(result, request)
		location, err := result.Result().Location()
		require.NoError(t, err)
		require.Equal(t, allowed, location.Fragment != "", code)
		user, err := users.GetByOIDCIdentity(t.Context(), server.URL, "alice")
		require.NoError(t, err)
		if allowed {
			requireOIDCAudit(t, log.entries, "oidc", user)
		} else {
			requireOIDCAudit(t, log.entries, "oidc", nil)
		}
		require.Equal(t, expected, user.OIDCApproval.Email, code)
		if expected != "" {
			require.True(t, user.OIDCApproval.Builtin)
			require.Greater(t, user.OIDCApproval.ExpiresAt, time.Now().Unix())
		}
	}
	login("token", true, "alice@example.org")
	login("mismatch", false, "alice@example.org")
	login("changed", true, "new@example.org")
	login("missing", true, "")
	login("token", true, "alice@example.org")
	login("unverified", true, "")
	login("token", true, "alice@example.org")
	login("invalid", true, "")
	login("changed", true, "new@example.org")
	login("denied", false, "")
}
