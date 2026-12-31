// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package cloudconn

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/dagucloud/dagu/v2/internal/connection"
	"github.com/dagucloud/dagu/v2/internal/license"
)

// A token request carries the server's credentials, and the provider,
// account, resource, scopes, and lifetime asked for.
func TestToken(t *testing.T) {
	t.Parallel()
	var got map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, tokenPath, r.URL.Path)
		assert.Equal(t, "Bearer secret", r.Header.Get("Authorization"))
		require.NoError(t, json.NewDecoder(r.Body).Decode(&got))
		_, _ = w.Write([]byte(`{"access_token":"ghs-1","expires_in":3600,"scopes":["contents:read"],"account":"acme","account_id":"42"}`))
	}))
	t.Cleanup(server.Close)

	token, err := newTestClient(server.URL).Token(t.Context(), TokenRequest{
		Provider: connection.ProviderGitHub, AccountID: "42", Resource: "acme/dags",
		Scopes: []string{"contents:read"}, MinTTL: 5 * time.Minute,
	})
	require.NoError(t, err)
	assert.Equal(t, Token{AccessToken: "ghs-1", ExpiresIn: 3600, Scopes: []string{"contents:read"}, Account: "acme", AccountID: "42"}, token)
	assert.Equal(t, map[string]any{
		"license_id": "lic-1", "server_id": "srv-1", "provider": "github", "account_id": "42",
		"resource": "acme/dags", "scopes": []any{"contents:read"}, "min_ttl": float64(300),
	}, got)
}

// A refusal keeps the status and message without suggesting a console link,
// and a server without Dagu Cloud asks nothing.
func TestRefusal(t *testing.T) {
	t.Parallel()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNotFound)
		_, _ = w.Write([]byte(`{"code":"not_connected","message":"no such GitHub account","connect_url":"https://console.dagu.sh/settings/github"}`))
	}))
	t.Cleanup(server.Close)

	_, err := newTestClient(server.URL).Token(t.Context(), TokenRequest{Provider: connection.ProviderGitHub, AccountID: "42", Resource: "acme/dags"})
	refusal, ok := err.(*RefusalError)
	require.True(t, ok, "got %v", err)
	assert.Equal(t, CodeNotConnected, refusal.Code)
	assert.True(t, refusal.AccountGone())
	assert.Contains(t, refusal.Error(), "no such GitHub account")
	assert.NotContains(t, refusal.Error(), "https://console.dagu.sh/settings/github")

	_, err = New(nil).Token(t.Context(), TokenRequest{Provider: connection.ProviderGitHub, AccountID: "42", Resource: "acme/dags"})
	assert.ErrorIs(t, err, ErrNotConnected)
}

func newTestClient(cloudURL string) *Client {
	return New(func() (license.CloudCredentials, bool) {
		return license.CloudCredentials{CloudURL: cloudURL, LicenseID: "lic-1", ServerID: "srv-1", HeartbeatSecret: "secret"}, true
	})
}
