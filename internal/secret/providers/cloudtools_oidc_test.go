// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package providers

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	secretref "github.com/dagucloud/dagu/v2/internal/secret/ref"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func testOIDCClient(t *testing.T, h http.HandlerFunc) *cloudtoolsOIDCClient {
	t.Helper()
	server := httptest.NewTLSServer(h)
	t.Cleanup(server.Close)
	path := filepath.Join(t.TempDir(), "token")
	require.NoError(t, os.WriteFile(path, []byte("projected-one"), 0600))
	return &cloudtoolsOIDCClient{origin: server.URL + "/", tokenPath: path, transport: server.Client().Transport}
}

func oidcTestGrant(ttl time.Duration) string {
	return fmt.Sprintf(`{"credentials":[{"account":"sandbox","platform":"aws","credentials":{"accessKeyId":"access","secretAccessKey":"private","sessionToken":"session","expiration":"%s"},"region":"cn","source":"irsa","assumedRole":"RoleReadOnlyAll"}],"grant":{"role":"RoleReadOnlyAll"},"errors":[],"summary":{"failed":0}}`, time.Now().Add(ttl).UTC().Format(time.RFC3339))
}
func oidcTestRef(field string) secretref.Ref {
	return secretref.Ref{Provider: secretref.ProviderCloudToolsOIDC, Key: "sandbox", Options: map[string]string{"field": field, "role": "RoleReadOnlyAll"}}
}

func TestCloudToolsOIDCDiscoveryAndRotation(t *testing.T) {
	var calls atomic.Int32
	c := testOIDCClient(t, func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.Method == "GET" {
			assert.Equal(t, "/api/sts/available-roles/", r.URL.Path)
			assert.Equal(t, "Bearer projected-one", r.Header.Get("Authorization"))
			fmt.Fprint(w, `{"roles":[{"id":"RoleReadOnlyAll","name":"Read","maxDurationSeconds":3600,"trust":["omit"]}]}`)
			return
		}
		assert.Equal(t, "POST", r.Method)
		assert.Equal(t, "/api/sts/assume-role-with-oidc/", r.URL.Path)
		assert.Equal(t, "Bearer projected-two", r.Header.Get("Authorization"))
		var body map[string]any
		assert.NoError(t, json.NewDecoder(r.Body).Decode(&body))
		assert.Equal(t, map[string]any{"names": []any{"sandbox"}, "role": "RoleReadOnlyAll"}, body)
		fmt.Fprint(w, oidcTestGrant(time.Hour))
	})
	roles, err := c.roles(t.Context())
	require.NoError(t, err)
	require.Equal(t, []CloudToolsRole{{ID: "RoleReadOnlyAll", Name: "Read", MaxDurationSeconds: 3600}}, roles)
	require.NoError(t, os.WriteFile(c.tokenPath, []byte("projected-two\n"), 0600))
	r := &cloudtoolsOIDCResolver{client: c}
	refs := []secretref.Ref{oidcTestRef("ak"), oidcTestRef("sk"), oidcTestRef("securityToken")}
	values, err := r.ResolveBatch(t.Context(), refs)
	require.NoError(t, err)
	require.Equal(t, []string{"access", "private", "session"}, values)
	require.Equal(t, int32(2), calls.Load())
	require.Equal(t, "RoleReadOnlyAll", refs[0].Options["role"])
	refs[1].Options["role"] = "other"
	_, err = r.ResolveBatch(t.Context(), refs)
	require.Error(t, err)
	require.Equal(t, int32(2), calls.Load())
}

func TestCloudToolsOIDCTagged(t *testing.T) {
	c := testOIDCClient(t, func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		assert.NoError(t, json.NewDecoder(r.Body).Decode(&body))
		assert.Equal(t, "RoleReadOnlyAll", body["role"])
		assert.Equal(t, map[string]any{"tags": map[string]any{"purpose": []any{"image"}}, "platforms": []any{"aws"}}, body["filter"])
		fmt.Fprint(w, oidcTestGrant(time.Hour))
	})
	r := &cloudtoolsOIDCResolver{client: c}
	ref := oidcTestRef("")
	ref.Key = "image"
	ref.Options["tag"] = "purpose"
	ref.Options["platform"] = "aws"
	ref.Options["min_ttl_seconds"] = "600"
	raw, err := r.Resolve(t.Context(), ref)
	require.NoError(t, err)
	var fields map[string]string
	require.NoError(t, json.Unmarshal([]byte(raw), &fields))
	require.Equal(t, "sandbox", fields["name"])
	require.NotEmpty(t, fields["expiresAt"])
	require.Equal(t, "session", fields["securityToken"])
	require.NotContains(t, fields, "accountId")
	ref.Options["min_ttl_seconds"] = "7200"
	_, err = r.Resolve(t.Context(), ref)
	require.ErrorContains(t, err, "lifetime")
}

func TestCloudToolsOIDCRejectsBadGrant(t *testing.T) {
	good := oidcTestGrant(time.Hour)
	for _, response := range []string{
		oidcTestGrant(-time.Hour),
		strings.Replace(good, "sandbox", "another", 1),
		strings.Replace(good, "RoleReadOnlyAll", "other", 1),
		strings.Replace(good, `"role":"RoleReadOnlyAll"`, `"role":"other"`, 1),
		strings.Replace(good, `"session"`, `""`, 1),
		strings.Replace(good, `"errors":[]`, `"errors":["private"]`, 1),
		`{"results":[]}`,
	} {
		c := testOIDCClient(t, func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, response) })
		_, err := (&cloudtoolsOIDCResolver{client: c}).Resolve(t.Context(), oidcTestRef(""))
		require.Error(t, err)
		require.NotContains(t, err.Error(), "private")
	}
}

func TestCloudToolsOIDCIsolation(t *testing.T) {
	for _, raw := range []string{"http://example.org", "https://user@example.org", "https://example.org/a", "https://example.org?x=y", "https://example.org/#fragment"} {
		_, err := CloudToolsOIDCOrigin(raw)
		require.Error(t, err)
	}
	c := testOIDCClient(t, func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, "/api/sts/available-roles/", r.URL.Path)
		http.Redirect(w, r, "/bad", http.StatusTemporaryRedirect)
	})
	_, err := c.roles(t.Context())
	require.ErrorContains(t, err, "redirect")
	t.Setenv("DAGU_OPS_DIR", "")
	t.Setenv("DAGU_CLOUDTOOLS_URL", c.origin)
	t.Setenv("DAGU_CLOUDTOOLS_TOKEN_FILE", c.tokenPath)
	r := NewRegistry().Get(secretref.ProviderCloudToolsOIDC)
	require.NotNil(t, r)
	_, err = r.Resolve(t.Context(), oidcTestRef(""))
	require.ErrorContains(t, err, "not configured")
	ref := oidcTestRef("ak")
	ref.Options["url"] = "https://example.org"
	require.Error(t, r.Validate(ref))
}
