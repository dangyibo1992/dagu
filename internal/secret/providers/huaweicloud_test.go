// SPDX-License-Identifier: GPL-3.0-or-later
package providers

import (
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/dagucloud/dagu/v2/internal/opssettings"
	secretref "github.com/dagucloud/dagu/v2/internal/secret/ref"
	"github.com/stretchr/testify/require"
)

type mockIAM func(*http.Request) (*http.Response, error)

func (m mockIAM) RoundTrip(req *http.Request) (*http.Response, error) { return m(req) }

func TestHuaweiCloudProvider(t *testing.T) {
	dir := t.TempDir()
	key := filepath.Join(dir, "key")
	require.NoError(t, os.WriteFile(key, []byte(strings.Repeat("x", 48)), 0600))
	t.Setenv("DAGU_OPS_DIR", dir)
	t.Setenv("DAGU_OPS_KEY_FILE", key)
	v := opssettings.Item{Kind: huaweiProvider, Enabled: true, Fields: map[string]string{"name": "acct"}, Secrets: map[string]string{"ak": "exampleAK", "sk": "exampleSK"}}
	_, err := opssettings.Commit(0, "admin", "save", v)
	require.NoError(t, err)
	status := 200
	payload := `{"domains":[{"name":"acct","id":"domain","enabled":true}]}`
	calls := 0
	r := huaweiResolver{transport: mockIAM(func(req *http.Request) (*http.Response, error) {
		calls++
		require.Equal(t, "GET", req.Method)
		require.Equal(t, "application/json;charset=utf8", req.Header.Get("Content-Type"))
		require.Equal(t, "https://iam.myhuaweicloud.com/v3/auth/domains", req.URL.String())
		require.Contains(t, req.Header.Get("Authorization"), "Access=exampleAK")
		require.Contains(t, req.Header.Get("Authorization"), "SignedHeaders=host;x-sdk-date")
		require.NotContains(t, req.Header.Get("Authorization"), "exampleSK")
		return &http.Response{StatusCode: status, Header: http.Header{"Location": {"https://other.invalid/"}}, Body: io.NopCloser(strings.NewReader(payload))}, nil
	})}
	ref := secretref.Ref{Key: "acct"}
	got, err := r.Resolve(t.Context(), ref)
	require.NoError(t, err)
	require.JSONEq(t, `{"accountId":"domain","ak":"exampleAK","sk":"exampleSK"}`, got)
	for _, body := range []string{`{"domains":[]}`, `{"domains":[{"name":"other","id":"domain"}]}`, `{"domains":[{"name":"acct","id":"domain","enabled":false}]}`, "bad exampleSK"} {
		payload = body
		got, err = r.Resolve(t.Context(), ref)
		require.Error(t, err)
		require.Empty(t, got)
		require.NotContains(t, err.Error(), "exampleSK")
	}
	status = 302
	require.Error(t, r.CheckAccessibility(t.Context(), ref))
	require.Error(t, r.CheckAccessibility(t.Context(), secretref.Ref{Key: "other"}))
	require.Error(t, r.Validate(secretref.Ref{Key: "acct", Options: map[string]string{"url": "http://other.invalid"}}))
	v.Enabled = false
	_, err = opssettings.Commit(1, "admin", "save", v)
	require.NoError(t, err)
	require.Error(t, r.CheckAccessibility(t.Context(), ref))
	require.Equal(t, 6, calls)
}
