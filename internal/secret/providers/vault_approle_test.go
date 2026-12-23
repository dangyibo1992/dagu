// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package providers

import (
	"context"
	"crypto/x509"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	secretref "github.com/dagucloud/dagu/v2/internal/secret/ref"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	vaultAppRoleTestRoleID   = "test-role-id"
	vaultAppRoleTestSecretID = "test-secret-id"
	vaultAppRoleTestToken    = "test-client-token"
	vaultAppRoleTestSecret   = "s3cret"
	vaultAppRoleTestLoginOK  = `{"auth":{"client_token":"` + vaultAppRoleTestToken + `"}}`
)

// vaultAppRoleRequest is one request the fake Vault received.
type vaultAppRoleRequest struct {
	Method      string
	Path        string
	Token       string
	ContentType string
	Body        string
}

// vaultAppRoleFake stands in for Vault. It serves one AppRole login and one
// KV v2 read, records every request, and answers each with the status and
// body configured before its server starts.
type vaultAppRoleFake struct {
	mu          sync.Mutex
	requests    []vaultAppRoleRequest
	loginStatus int
	loginBody   string
	readStatus  int
	readBody    string
}

func newVaultAppRoleFake() *vaultAppRoleFake {
	return &vaultAppRoleFake{
		loginStatus: http.StatusOK,
		loginBody:   vaultAppRoleTestLoginOK,
		readStatus:  http.StatusOK,
		readBody: `{"data":{"data":{"password":"s3cret","port":5432,"enabled":true,` +
			`"empty":"","escaped":"a\"b\nc","nothing":null,"tags":["a","b"],"nested":{"k":"v"}},"metadata":{"version":3}}}`,
	}
}

func (f *vaultAppRoleFake) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	body, _ := io.ReadAll(r.Body)
	f.mu.Lock()
	f.requests = append(f.requests, vaultAppRoleRequest{
		Method:      r.Method,
		Path:        r.URL.Path,
		Token:       r.Header.Get("X-Vault-Token"),
		ContentType: r.Header.Get("Content-Type"),
		Body:        string(body),
	})
	f.mu.Unlock()

	var status int
	var response string
	switch r.URL.Path {
	case "/v1/auth/approle/login":
		status, response = f.loginStatus, f.loginBody
	case "/v1/secret/data/my-app":
		status, response = f.readStatus, f.readBody
	default:
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = w.Write([]byte(response))
}

func (f *vaultAppRoleFake) Requests() []vaultAppRoleRequest {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]vaultAppRoleRequest(nil), f.requests...)
}

// vaultAppRoleServer starts fake behind TLS and returns a resolver whose
// environment and trust store point at it.
func vaultAppRoleServer(t *testing.T, fake *vaultAppRoleFake) *vaultAppRoleResolver {
	t.Helper()
	server := httptest.NewTLSServer(fake)
	t.Cleanup(server.Close)
	return vaultAppRoleResolverFor(t, server)
}

// vaultAppRoleResolverFor points the provider's environment at server and
// returns a resolver that trusts the server's certificate.
func vaultAppRoleResolverFor(t *testing.T, server *httptest.Server) *vaultAppRoleResolver {
	t.Helper()
	vaultAppRoleEnvFor(t, server)

	roots := x509.NewCertPool()
	roots.AddCert(server.Certificate())
	return &vaultAppRoleResolver{rootCAs: roots}
}

// vaultAppRoleEnvFor points the provider's environment at server with
// credential files holding the test credentials.
func vaultAppRoleEnvFor(t *testing.T, server *httptest.Server) {
	t.Helper()
	t.Setenv(vaultAppRoleAddressEnv, server.URL)
	t.Setenv(vaultAppRoleIDFileEnv, writeVaultAppRoleCredential(t, "role-id", vaultAppRoleTestRoleID))
	t.Setenv(vaultAppRoleSecretIDFileEnv, writeVaultAppRoleCredential(t, "secret-id", vaultAppRoleTestSecretID))
}

// writeVaultAppRoleCredential writes value with a trailing newline, as a
// provisioner does, and returns the file's path.
func writeVaultAppRoleCredential(t *testing.T, name, value string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), name)
	require.NoError(t, os.WriteFile(path, []byte(value+"\n"), 0o600))
	return path
}

func vaultAppRoleRef(options map[string]string) secretref.Ref {
	return secretref.Ref{
		Name:     "DB_PASSWORD",
		Provider: "vault_approle",
		Key:      "secret/data/my-app",
		Options:  options,
	}
}

// assertVaultAppRoleSanitized fails if err repeats a credential, the client
// token, or a secret value.
func assertVaultAppRoleSanitized(t *testing.T, err error) {
	t.Helper()
	require.Error(t, err)
	for _, value := range []string{vaultAppRoleTestRoleID, vaultAppRoleTestSecretID, vaultAppRoleTestToken, vaultAppRoleTestSecret} {
		assert.NotContains(t, err.Error(), value)
	}
}

func TestVaultAppRoleResolver_Name(t *testing.T) {
	assert.Equal(t, "vault_approle", (&vaultAppRoleResolver{}).Name())
	assert.NotNil(t, NewRegistry().Get("vault_approle"))
}

func TestVaultAppRoleResolver_CheckCapability(t *testing.T) {
	assert.Equal(t, CheckCapabilityRequiresValueRead, (&vaultAppRoleResolver{}).CheckCapability(secretref.Ref{}))
}

func TestVaultAppRoleResolver_Validate(t *testing.T) {
	resolver := &vaultAppRoleResolver{}
	field := map[string]string{"field": "password"}

	t.Run("Valid", func(t *testing.T) {
		for _, key := range []string{"secret/data/my-app", "data/data/my-app", "kv/data/team/app", "secret/data/my app"} {
			require.NoError(t, resolver.Validate(secretref.Ref{Provider: "vault_approle", Key: key, Options: field}), key)
		}
	})

	t.Run("Invalid", func(t *testing.T) {
		cases := []struct {
			name    string
			key     string
			options map[string]string
			want    string
		}{
			{"EmptyKey", "", field, "key"},
			{"MissingField", "secret/data/my-app", nil, "options.field is required"},
			{"BlankField", "secret/data/my-app", map[string]string{"field": "  "}, "options.field is required"},
			{"AddressOption", "secret/data/my-app", map[string]string{"field": "password", "vault_address": "https://evil.example"}, `unknown option "vault_address"`},
			{"TokenOption", "secret/data/my-app", map[string]string{"field": "password", "vault_token": "x"}, `unknown option "vault_token"`},
			{"NotKVv2", "secret/my-app", field, "KV v2 data path"},
			{"MetadataPath", "secret/metadata/my-app", field, "KV v2 data path"},
			{"ParentSegment", "secret/data/../sys/mounts", field, `segments`},
			{"DotSegment", "secret/data/./my-app", field, `segments`},
			{"EmptySegment", "secret/data//my-app", field, `segments`},
			{"LeadingSlash", "/secret/data/my-app", field, "KV v2 data path"},
			{"TrailingSlash", "secret/data/my-app/", field, `segments`},
			{"Backslash", `secret/data/my\..\app`, field, `must not contain`},
			{"Query", "secret/data/my-app?version=1", field, `must not contain`},
			{"Percent", "secret/data/%2e%2e", field, `must not contain`},
			{"ControlCharacter", "secret/data/my-\napp", field, "control characters"},
		}
		for _, tc := range cases {
			t.Run(tc.name, func(t *testing.T) {
				ref := secretref.Ref{Provider: "vault_approle", Key: tc.key, Options: tc.options}
				err := resolver.Validate(ref)
				require.Error(t, err)
				assert.Contains(t, err.Error(), tc.want)
			})
		}
	})
}

func TestVaultAppRoleResolver_Resolve(t *testing.T) {
	ctx := context.Background()

	t.Run("LoginThenRead", func(t *testing.T) {
		fake := newVaultAppRoleFake()
		resolver := vaultAppRoleServer(t, fake)

		value, err := resolver.Resolve(ctx, vaultAppRoleRef(map[string]string{"field": "password"}))
		require.NoError(t, err)
		assert.Equal(t, vaultAppRoleTestSecret, value)

		requests := fake.Requests()
		require.Len(t, requests, 2)

		login := requests[0]
		assert.Equal(t, http.MethodPost, login.Method)
		assert.Equal(t, "/v1/auth/approle/login", login.Path)
		assert.Equal(t, "application/json", login.ContentType)
		assert.Empty(t, login.Token)
		var credentials map[string]string
		require.NoError(t, json.Unmarshal([]byte(login.Body), &credentials))
		assert.Equal(t, map[string]string{"role_id": vaultAppRoleTestRoleID, "secret_id": vaultAppRoleTestSecretID}, credentials)

		read := requests[1]
		assert.Equal(t, http.MethodGet, read.Method)
		assert.Equal(t, "/v1/secret/data/my-app", read.Path)
		assert.Equal(t, vaultAppRoleTestToken, read.Token)
	})

	t.Run("Fields", func(t *testing.T) {
		cases := []struct {
			name    string
			field   string
			value   string
			wantErr string
		}{
			{"String", "password", vaultAppRoleTestSecret, ""},
			{"EscapedString", "escaped", "a\"b\nc", ""},
			{"Number", "port", "5432", ""},
			{"Boolean", "enabled", "true", ""},
			{"EmptyString", "empty", "", ""},
			{"Missing", "missing", "", `field "missing" not found`},
			{"Null", "nothing", "", "does not hold a string, number, or boolean"},
			{"Array", "tags", "", "does not hold a string, number, or boolean"},
			{"Object", "nested", "", "does not hold a string, number, or boolean"},
		}
		for _, tc := range cases {
			t.Run(tc.name, func(t *testing.T) {
				resolver := vaultAppRoleServer(t, newVaultAppRoleFake())

				value, err := resolver.Resolve(ctx, vaultAppRoleRef(map[string]string{"field": tc.field}))
				if tc.wantErr != "" {
					require.Error(t, err)
					assert.Contains(t, err.Error(), tc.wantErr)
					return
				}
				require.NoError(t, err)
				assert.Equal(t, tc.value, value)
			})
		}
	})

	t.Run("LoginDenied", func(t *testing.T) {
		fake := newVaultAppRoleFake()
		fake.loginStatus, fake.loginBody = http.StatusForbidden, `{"errors":["permission denied"]}`
		resolver := vaultAppRoleServer(t, fake)

		_, err := resolver.Resolve(ctx, vaultAppRoleRef(map[string]string{"field": "password"}))
		require.Error(t, err)
		assert.Contains(t, err.Error(), "login failed")
		assert.Contains(t, err.Error(), "status 403 (permission denied)")
		assertVaultAppRoleSanitized(t, err)
		require.Len(t, fake.Requests(), 1)
	})

	t.Run("ReadDenied", func(t *testing.T) {
		fake := newVaultAppRoleFake()
		fake.readStatus, fake.readBody = http.StatusForbidden, `{"errors":["permission denied"]}`
		resolver := vaultAppRoleServer(t, fake)

		_, err := resolver.Resolve(ctx, vaultAppRoleRef(map[string]string{"field": "password"}))
		require.Error(t, err)
		assert.Contains(t, err.Error(), "reading vault secret failed")
		assert.Contains(t, err.Error(), "status 403")
		assertVaultAppRoleSanitized(t, err)
	})

	t.Run("NotFound", func(t *testing.T) {
		fake := newVaultAppRoleFake()
		fake.readStatus = http.StatusNotFound
		resolver := vaultAppRoleServer(t, fake)

		_, err := resolver.Resolve(ctx, vaultAppRoleRef(map[string]string{"field": "password"}))
		require.Error(t, err)
		assert.Contains(t, err.Error(), `vault secret not found at path "secret/data/my-app"`)
	})

	t.Run("Malformed", func(t *testing.T) {
		cases := []struct {
			name   string
			change func(*vaultAppRoleFake)
			want   string
		}{
			{"LoginNotJSON", func(f *vaultAppRoleFake) { f.loginBody = "<html>gateway</html>" }, "malformed"},
			{"LoginWithoutToken", func(f *vaultAppRoleFake) { f.loginBody = `{"auth":{}}` }, "no client token"},
			{"ReadNotJSON", func(f *vaultAppRoleFake) { f.readBody = `{"data":` }, "malformed"},
			{"ReadWithoutData", func(f *vaultAppRoleFake) { f.readBody = `{"data":{}}` }, "has no data"},
			{"ReadDataNotObject", func(f *vaultAppRoleFake) { f.readBody = `{"data":{"data":"text"}}` }, "malformed"},
		}
		for _, tc := range cases {
			t.Run(tc.name, func(t *testing.T) {
				fake := newVaultAppRoleFake()
				tc.change(fake)
				resolver := vaultAppRoleServer(t, fake)

				_, err := resolver.Resolve(ctx, vaultAppRoleRef(map[string]string{"field": "password"}))
				require.Error(t, err)
				assert.Contains(t, err.Error(), tc.want)
				assertVaultAppRoleSanitized(t, err)
			})
		}
	})

	t.Run("OversizedResponse", func(t *testing.T) {
		fake := newVaultAppRoleFake()
		fake.readBody = `{"data":{"data":{"password":"` + strings.Repeat("a", vaultAppRoleMaxResponseBytes) + `"}}}`
		resolver := vaultAppRoleServer(t, fake)

		_, err := resolver.Resolve(ctx, vaultAppRoleRef(map[string]string{"field": "password"}))
		require.Error(t, err)
		assert.Contains(t, err.Error(), "exceeds")
	})

	// A redirect from Vault is never followed, since it could carry the
	// secret ID or the client token to another host.
	t.Run("Redirect", func(t *testing.T) {
		cases := []struct {
			name  string
			login bool
		}{
			{"Login", false},
			{"Read", true},
		}
		for _, tc := range cases {
			t.Run(tc.name, func(t *testing.T) {
				var redirected atomic.Bool
				target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
					redirected.Store(true)
					w.WriteHeader(http.StatusOK)
				}))
				t.Cleanup(target.Close)

				server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					if tc.login && r.URL.Path == "/v1/auth/approle/login" {
						_, _ = w.Write([]byte(vaultAppRoleTestLoginOK))
						return
					}
					http.Redirect(w, r, target.URL+"/stolen", http.StatusFound)
				}))
				t.Cleanup(server.Close)
				resolver := vaultAppRoleResolverFor(t, server)

				_, err := resolver.Resolve(ctx, vaultAppRoleRef(map[string]string{"field": "password"}))
				require.Error(t, err)
				assert.Contains(t, err.Error(), "status 302")
				assert.False(t, redirected.Load())
			})
		}
	})

	// The system trust store does not include the test server's certificate,
	// so the resolver refuses the connection before it sends anything.
	t.Run("UntrustedCertificate", func(t *testing.T) {
		fake := newVaultAppRoleFake()
		server := httptest.NewTLSServer(fake)
		t.Cleanup(server.Close)
		vaultAppRoleEnvFor(t, server)

		_, err := (&vaultAppRoleResolver{}).Resolve(ctx, vaultAppRoleRef(map[string]string{"field": "password"}))
		require.Error(t, err)
		assert.Contains(t, err.Error(), "certificate")
		assert.Empty(t, fake.Requests())
	})

	t.Run("Timeout", func(t *testing.T) {
		server := httptest.NewTLSServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
			_, _ = io.ReadAll(r.Body)
			select {
			case <-r.Context().Done():
			case <-time.After(5 * time.Second):
			}
		}))
		t.Cleanup(server.Close)
		resolver := vaultAppRoleResolverFor(t, server)
		resolver.timeout = 200 * time.Millisecond

		_, err := resolver.Resolve(ctx, vaultAppRoleRef(map[string]string{"field": "password"}))
		require.Error(t, err)
		assert.Contains(t, err.Error(), "context deadline exceeded")
	})

	t.Run("LogsInOnEveryResolve", func(t *testing.T) {
		fake := newVaultAppRoleFake()
		resolver := vaultAppRoleServer(t, fake)

		for range 2 {
			_, err := resolver.Resolve(ctx, vaultAppRoleRef(map[string]string{"field": "password"}))
			require.NoError(t, err)
		}

		requests := fake.Requests()
		require.Len(t, requests, 4)
		assert.Equal(t, http.MethodPost, requests[2].Method)
		assert.Equal(t, "/v1/auth/approle/login", requests[2].Path)
	})

	t.Run("AddressOptionRejected", func(t *testing.T) {
		fake := newVaultAppRoleFake()
		resolver := vaultAppRoleServer(t, fake)

		ref := vaultAppRoleRef(map[string]string{"field": "password", "vault_address": "https://evil.example"})
		_, err := resolver.Resolve(ctx, ref)
		require.Error(t, err)
		assert.Contains(t, err.Error(), `unknown option "vault_address"`)
		assert.Empty(t, fake.Requests())
	})
}

// Each case starts from a working configuration and breaks one setting.
// No request reaches the server.
func TestVaultAppRoleResolver_Resolve_Settings(t *testing.T) {
	cases := []struct {
		name         string
		breakSetting func(t *testing.T, server *httptest.Server)
		want         string
	}{
		{"MissingAddress", func(t *testing.T, _ *httptest.Server) {
			t.Setenv(vaultAppRoleAddressEnv, "")
		}, "DAGU_VAULT_ADDR is required"},
		{"PlainHTTP", func(t *testing.T, server *httptest.Server) {
			t.Setenv(vaultAppRoleAddressEnv, strings.Replace(server.URL, "https://", "http://", 1))
		}, "must be an https URL"},
		{"NoHost", func(t *testing.T, _ *httptest.Server) {
			t.Setenv(vaultAppRoleAddressEnv, "https:vault.example.com")
		}, "must be an https URL with a host"},
		{"CredentialsInAddress", func(t *testing.T, _ *httptest.Server) {
			t.Setenv(vaultAppRoleAddressEnv, "https://user:pass@vault.example.com")
		}, "must not contain credentials"},
		{"PathInAddress", func(t *testing.T, server *httptest.Server) {
			t.Setenv(vaultAppRoleAddressEnv, server.URL+"/root")
		}, "must not contain a path"},
		{"QueryInAddress", func(t *testing.T, server *httptest.Server) {
			t.Setenv(vaultAppRoleAddressEnv, server.URL+"?x=1")
		}, "must not contain a path"},
		{"MissingRoleIDFile", func(t *testing.T, _ *httptest.Server) {
			t.Setenv(vaultAppRoleIDFileEnv, "")
		}, "DAGU_VAULT_ROLE_ID_FILE is required"},
		{"MissingSecretIDFile", func(t *testing.T, _ *httptest.Server) {
			t.Setenv(vaultAppRoleSecretIDFileEnv, "")
		}, "DAGU_VAULT_SECRET_ID_FILE is required"},
		{"UnreadableCredentialFile", func(t *testing.T, _ *httptest.Server) {
			t.Setenv(vaultAppRoleIDFileEnv, filepath.Join(t.TempDir(), "missing"))
		}, "cannot open credential file"},
		{"EmptyCredentialFile", func(t *testing.T, _ *httptest.Server) {
			t.Setenv(vaultAppRoleSecretIDFileEnv, writeVaultAppRoleCredential(t, "secret-id", ""))
		}, "credential file is empty"},
		{"OversizedCredentialFile", func(t *testing.T, _ *httptest.Server) {
			t.Setenv(vaultAppRoleSecretIDFileEnv, writeVaultAppRoleCredential(t, "secret-id", strings.Repeat("s", vaultAppRoleMaxCredentialBytes)))
		}, "exceeds"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			fake := newVaultAppRoleFake()
			server := httptest.NewTLSServer(fake)
			t.Cleanup(server.Close)
			resolver := vaultAppRoleResolverFor(t, server)
			tc.breakSetting(t, server)

			_, err := resolver.Resolve(context.Background(), vaultAppRoleRef(map[string]string{"field": "password"}))
			require.Error(t, err)
			assert.Contains(t, err.Error(), tc.want)
			assert.Empty(t, fake.Requests())
		})
	}
}

func TestVaultAppRoleResolver_CheckAccessibility(t *testing.T) {
	ctx := context.Background()
	ref := vaultAppRoleRef(map[string]string{"field": "password"})

	t.Run("Accessible", func(t *testing.T) {
		resolver := vaultAppRoleServer(t, newVaultAppRoleFake())
		require.NoError(t, resolver.CheckAccessibility(ctx, ref))
	})

	t.Run("LoginDenied", func(t *testing.T) {
		fake := newVaultAppRoleFake()
		fake.loginStatus = http.StatusForbidden
		resolver := vaultAppRoleServer(t, fake)

		err := resolver.CheckAccessibility(ctx, ref)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "login failed")
	})
}

func TestVaultAppRoleStatusError(t *testing.T) {
	err := &vaultAppRoleStatusError{Status: http.StatusBadGateway}
	assert.Equal(t, "vault returned status 502", err.Error())

	err = &vaultAppRoleStatusError{Status: http.StatusForbidden, Errors: []string{"permission denied"}}
	assert.Equal(t, "vault returned status 403 (permission denied)", err.Error())

	err = &vaultAppRoleStatusError{Status: http.StatusForbidden, Errors: []string{strings.Repeat("é", vaultAppRoleMaxErrorRunes+1)}}
	assert.Equal(t, "vault returned status 403 ("+strings.Repeat("é", vaultAppRoleMaxErrorRunes)+"...)", err.Error())
}
