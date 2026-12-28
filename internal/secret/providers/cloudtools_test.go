// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package providers

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	cmnvalue "github.com/dagucloud/dagu/v2/internal/cmn/value"
	secretref "github.com/dagucloud/dagu/v2/internal/secret/ref"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const cloudtoolsTestToken = "cloudtools-test-token"

// cloudtoolsTestServer starts a TLS server that stands in for the CloudTools
// endpoint, points the administrator environment at it, and returns a
// resolver that trusts it and the token the endpoint must receive.
func cloudtoolsTestServer(t *testing.T, handler http.HandlerFunc) (*cloudtoolsResolver, string) {
	t.Helper()
	server := httptest.NewTLSServer(handler)
	t.Cleanup(server.Close)
	t.Setenv(cloudtoolsURLEnv, server.URL)
	return &cloudtoolsResolver{transport: server.Client().Transport}, writeCloudtoolsToken(t)
}

// writeCloudtoolsToken stores the test token in the file that
// DAGU_CLOUDTOOLS_TOKEN_FILE names.
func writeCloudtoolsToken(t *testing.T) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "token")
	require.NoError(t, os.WriteFile(path, []byte(cloudtoolsTestToken+"\n"), 0o600))
	t.Setenv(cloudtoolsTokenFileEnv, path)
	return cloudtoolsTestToken
}

// serveCloudtools answers every request with status and body.
func serveCloudtools(status int, body string) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}
}

func cloudtoolsRef(options map[string]string) secretref.Ref {
	return secretref.Ref{Name: "AWS_CREDENTIAL", Provider: cloudtoolsProvider, Key: "prod", Options: options}
}

func TestCloudtoolsResolverValidate(t *testing.T) {
	resolver := &cloudtoolsResolver{}
	tests := []struct {
		name    string
		key     string
		options map[string]string
		wantErr string
	}{
		{name: "Account", key: "prod"},
		{name: "Field", key: "prod", options: map[string]string{"field": "ak"}},
		{name: "Empty", wantErr: "key (CloudTools account name) is required"},
		{name: "UnsupportedOption", key: "prod", options: map[string]string{"url": "https://evil.example"}, wantErr: `unsupported option "url"; only "field" is allowed`},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			err := resolver.Validate(secretref.Ref{Key: tc.key, Options: tc.options})
			if tc.wantErr != "" {
				require.ErrorContains(t, err, tc.wantErr)
				return
			}
			require.NoError(t, err)
		})
	}
}

func TestCloudtoolsResolverRegistered(t *testing.T) {
	resolver := NewRegistry().Get(cloudtoolsProvider)
	require.NotNil(t, resolver)
	assert.Equal(t, cloudtoolsProvider, resolver.Name())
	_, ok := resolver.(BatchResolver)
	assert.True(t, ok, "the provider resolves its references in batches")
}

// The request carries the account names and the bearer token of the
// administrator's token file.
func TestCloudtoolsResolverRequest(t *testing.T) {
	var mu sync.Mutex
	var got *http.Request
	var gotBody []byte
	resolver, token := cloudtoolsTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		got = r.Clone(r.Context())
		gotBody, _ = io.ReadAll(r.Body)
		mu.Unlock()
		_, _ = w.Write([]byte(`{"results":[{"name":"prod","credentials":{"ak":"AK"}}]}`))
	})

	value, err := resolver.Resolve(context.Background(), cloudtoolsRef(map[string]string{"field": "ak"}))
	require.NoError(t, err)
	assert.Equal(t, "AK", value)
	mu.Lock()
	defer mu.Unlock()
	require.NotNil(t, got)
	assert.Equal(t, http.MethodPost, got.Method)
	assert.Equal(t, "/", got.URL.Path)
	assert.Equal(t, "Bearer "+token, got.Header.Get("Authorization"))
	assert.Equal(t, "application/json", got.Header.Get("Content-Type"))
	assert.JSONEq(t, `{"names":["prod"]}`, string(gotBody))
}

func TestCloudtoolsResolverResolve(t *testing.T) {
	prod := `{"name":"prod","credentials":{"ak":"AK","sk":"SK","securityToken":"ST"}}`
	serve := func(body string) http.HandlerFunc { return serveCloudtools(http.StatusOK, body) }
	tests := []struct {
		name    string
		options map[string]string
		handler http.HandlerFunc
		want    string
		wantErr string
	}{
		{
			name:    "AccessKey",
			options: map[string]string{"field": "ak"},
			handler: serve(`{"results":[` + prod + `]}`),
			want:    "AK",
		},
		{
			name:    "SecurityToken",
			options: map[string]string{"field": "securityToken"},
			handler: serve(`{"results":[` + prod + `]}`),
			want:    "ST",
		},
		{
			// Without a field, every credential comes as one JSON object
			// with sorted keys, whatever order the endpoint used.
			name:    "AllCredentials",
			handler: serve(`{"results":[` + prod + `]}`),
			want:    `{"ak":"AK","securityToken":"ST","sk":"SK"}`,
		},
		{
			name:    "MissingField",
			options: map[string]string{"field": "password"},
			handler: serve(`{"results":[` + prod + `]}`),
			wantErr: `no "password" credential for account "prod"`,
		},
		{
			name:    "EmptyValue",
			options: map[string]string{"field": "sk"},
			handler: serve(`{"results":[{"name":"prod","credentials":{"ak":"AK","sk":""}}]}`),
			wantErr: `empty "sk" credential for account "prod"`,
		},
		{
			name:    "NoCredentials",
			handler: serve(`{"results":[{"name":"prod","credentials":{}}]}`),
			wantErr: `no credentials for account "prod"`,
		},
		{
			name:    "MissingAccount",
			handler: serve(`{"results":[{"name":"other","credentials":{"ak":"AK"}}]}`),
			wantErr: `no credentials for account "prod"`,
		},
		{
			name:    "DuplicateAccount",
			handler: serve(`{"results":[` + prod + `,` + prod + `]}`),
			wantErr: `account "prod" twice`,
		},
		{
			name:    "UnexpectedAccount",
			handler: serve(`{"results":[` + prod + `,{"name":"other","credentials":{"ak":"AK"}}]}`),
			wantErr: `account "other", which was not requested`,
		},
		{
			// The body of an error response is not reported either.
			name:    "HTTPStatus",
			handler: serveCloudtools(http.StatusInternalServerError, `{"error":"AK is not allowed"}`),
			wantErr: "status 500",
		},
		{
			// A truncated body fails to decode without echoing its content.
			name:    "InvalidJSON",
			handler: serve(`{"results":[{"name":"prod","credentials":{"ak":"AK"`),
			wantErr: "invalid response",
		},
		{
			name:    "Oversized",
			handler: serve(`{"results":[` + prod + `]` + strings.Repeat(" ", cloudtoolsMaxResponse)),
			wantErr: "exceeds",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			resolver, token := cloudtoolsTestServer(t, tc.handler)

			value, err := resolver.Resolve(context.Background(), cloudtoolsRef(tc.options))
			if tc.wantErr != "" {
				require.ErrorContains(t, err, tc.wantErr)
				// An error names neither the token nor any credential.
				assert.NotContains(t, err.Error(), token)
				assert.NotContains(t, err.Error(), "AK")
				assert.Empty(t, value)
				return
			}
			require.NoError(t, err)
			assert.Equal(t, tc.want, value)
		})
	}
}

// A redirect is not followed, so the bearer token reaches the configured
// endpoint only. The client trusts the redirect target too, so that only
// the provider's policy keeps the request from it.
func TestCloudtoolsResolverRejectsRedirect(t *testing.T) {
	var followed atomic.Bool
	target := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		followed.Store(true)
		_, _ = w.Write([]byte(`{"results":[]}`))
	}))
	t.Cleanup(target.Close)

	var requests atomic.Int32
	source := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		http.Redirect(w, r, target.URL, http.StatusFound)
	}))
	t.Cleanup(source.Close)

	pool := x509.NewCertPool()
	pool.AddCert(source.Certificate())
	pool.AddCert(target.Certificate())
	t.Setenv(cloudtoolsURLEnv, source.URL)
	writeCloudtoolsToken(t)
	resolver := &cloudtoolsResolver{transport: &http.Transport{TLSClientConfig: &tls.Config{RootCAs: pool}}}

	_, err := resolver.Resolve(context.Background(), cloudtoolsRef(map[string]string{"field": "ak"}))
	require.ErrorContains(t, err, "redirect (status 302)")
	assert.False(t, followed.Load(), "the redirect target received a request")
	assert.Equal(t, int32(1), requests.Load())
}

// Every reference of a run that the provider resolves goes into one
// request, with each account once, and a later run asks the endpoint again.
func TestCloudtoolsResolverBatch(t *testing.T) {
	var mu sync.Mutex
	var recorded []string
	bodies := func() []string { mu.Lock(); defer mu.Unlock(); return append([]string(nil), recorded...) }
	resolver, _ := cloudtoolsTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		mu.Lock()
		recorded = append(recorded, string(body))
		mu.Unlock()
		var request cloudtoolsRequest
		if json.Unmarshal(body, &request) != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		results := make([]cloudtoolsResult, 0, len(request.Names))
		for _, name := range request.Names {
			results = append(results, cloudtoolsResult{
				Name:        name,
				Credentials: cloudtoolsCredentials{"ak": "ak-" + name, "sk": "sk-" + name},
			})
		}
		_ = json.NewEncoder(w).Encode(cloudtoolsResponse{Results: results})
	})
	registry := NewRegistry()
	registry.Register(cloudtoolsProvider, resolver)

	refs := []secretref.Ref{
		{Name: "AWS_ACCESS_KEY_ID", Provider: cloudtoolsProvider, Key: "prod", Options: map[string]string{"field": "ak"}},
		{Name: "AWS_SECRET_ACCESS_KEY", Provider: cloudtoolsProvider, Key: "prod", Options: map[string]string{"field": "sk"}},
		{Name: "FROM_ENV", Provider: "env", Key: "FROM_ENV"},
		{Name: "STAGING_AK", Provider: cloudtoolsProvider, Key: "staging", Options: map[string]string{"field": "ak"}},
		{Name: "STAGING_SK", Provider: cloudtoolsProvider, Key: "staging", Options: map[string]string{"field": "sk"}},
	}
	t.Setenv("FROM_ENV", "env-value")

	envVars, err := registry.ResolveAll(context.Background(), refs)
	require.NoError(t, err)
	assert.Equal(t, []string{
		"AWS_ACCESS_KEY_ID=ak-prod",
		"AWS_SECRET_ACCESS_KEY=sk-prod",
		"FROM_ENV=env-value",
		"STAGING_AK=ak-staging",
		"STAGING_SK=sk-staging",
	}, envVars)
	require.Len(t, bodies(), 1, "all accounts come from one request")
	assert.JSONEq(t, `{"names":["prod","staging"]}`, bodies()[0])

	_, err = registry.ResolveAll(context.Background(), refs)
	require.NoError(t, err)
	assert.Len(t, bodies(), 2, "no value is kept between resolutions")

	// No reference is no request.
	values, err := resolver.ResolveBatch(context.Background(), nil)
	require.NoError(t, err)
	assert.Empty(t, values)
	assert.Len(t, bodies(), 2)
}

// The endpoint and the token file come from the process environment only: a
// DAG's env cannot point the provider at another endpoint or token.
func TestCloudtoolsResolverAdminEnvironment(t *testing.T) {
	var requests atomic.Int32
	resolver, _ := cloudtoolsTestServer(t, func(w http.ResponseWriter, _ *http.Request) {
		requests.Add(1)
		_, _ = w.Write([]byte(`{"results":[{"name":"prod","credentials":{"ak":"AK"}}]}`))
	})
	attacker := httptest.NewTLSServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		t.Error("a DAG's env chose the endpoint")
	}))
	t.Cleanup(attacker.Close)

	ctx := cmnvalue.WithEnvScope(context.Background(), cmnvalue.NewEnvScope(nil, false).
		WithEntry(cloudtoolsURLEnv, attacker.URL, cmnvalue.EnvSourceDAGEnv).
		WithEntry(cloudtoolsTokenFileEnv, filepath.Join(t.TempDir(), "attacker"), cmnvalue.EnvSourceDAGEnv))

	value, err := resolver.Resolve(ctx, cloudtoolsRef(map[string]string{"field": "ak"}))
	require.NoError(t, err)
	assert.Equal(t, "AK", value)
	assert.Equal(t, int32(1), requests.Load())
}

func TestCloudtoolsResolverConfigurationErrors(t *testing.T) {
	resolve := func(t *testing.T) error {
		t.Helper()
		value, err := (&cloudtoolsResolver{}).Resolve(context.Background(), cloudtoolsRef(map[string]string{"field": "ak"}))
		assert.Empty(t, value)
		return err
	}

	t.Run("Endpoint", func(t *testing.T) {
		writeCloudtoolsToken(t)
		tests := []struct {
			value   string
			wantErr string
		}{
			{value: "", wantErr: "DAGU_CLOUDTOOLS_URL is not set"},
			{value: "http://cloudtools.example.com", wantErr: "DAGU_CLOUDTOOLS_URL must be an HTTPS URL"},
			{value: "https://user:pass@cloudtools.example.com", wantErr: "DAGU_CLOUDTOOLS_URL must be an HTTPS URL"},
			{value: "https://cloudtools.example.com/?token=secret", wantErr: "DAGU_CLOUDTOOLS_URL must be an HTTPS URL"},
			{value: "https://cloudtools.example.com/#fragment", wantErr: "DAGU_CLOUDTOOLS_URL must be an HTTPS URL"},
			{value: "https:///credentials", wantErr: "DAGU_CLOUDTOOLS_URL must be an HTTPS URL"},
		}
		for _, tc := range tests {
			t.Setenv(cloudtoolsURLEnv, tc.value)
			err := resolve(t)
			require.ErrorContains(t, err, tc.wantErr)
			assert.NotContains(t, err.Error(), "secret", "the endpoint value is not reported")
		}
	})

	t.Run("TokenFile", func(t *testing.T) {
		t.Setenv(cloudtoolsURLEnv, "https://cloudtools.example.com")
		dir := t.TempDir()
		empty := filepath.Join(dir, "empty")
		require.NoError(t, os.WriteFile(empty, []byte(" \n"), 0o600))
		lines := filepath.Join(dir, "lines")
		require.NoError(t, os.WriteFile(lines, []byte("first\nsecond\n"), 0o600))
		tests := []struct {
			value   string
			wantErr string
		}{
			{value: "", wantErr: "DAGU_CLOUDTOOLS_TOKEN_FILE is not set"},
			{value: filepath.Join(dir, "missing"), wantErr: "failed to read the file named by DAGU_CLOUDTOOLS_TOKEN_FILE"},
			{value: empty, wantErr: "holds no token"},
			{value: lines, wantErr: "must be a single line"},
		}
		for _, tc := range tests {
			t.Setenv(cloudtoolsTokenFileEnv, tc.value)
			require.ErrorContains(t, resolve(t), tc.wantErr)
		}
	})
}

// A canceled context fails the resolution before any request.
func TestCloudtoolsResolverContext(t *testing.T) {
	var requests atomic.Int32
	resolver, _ := cloudtoolsTestServer(t, func(w http.ResponseWriter, _ *http.Request) {
		requests.Add(1)
		_, _ = w.Write([]byte(`{"results":[{"name":"prod","credentials":{"ak":"AK"}}]}`))
	})
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	_, err := resolver.Resolve(ctx, cloudtoolsRef(map[string]string{"field": "ak"}))
	require.ErrorIs(t, err, context.Canceled)
	assert.Zero(t, requests.Load())
}

// An access check would have to read the credentials, so the registry
// rejects it without a request.
func TestCloudtoolsResolverCheckAccessibility(t *testing.T) {
	var requests atomic.Int32
	resolver, _ := cloudtoolsTestServer(t, func(w http.ResponseWriter, _ *http.Request) {
		requests.Add(1)
		_, _ = w.Write([]byte(`{"results":[]}`))
	})
	registry := NewRegistry()
	registry.Register(cloudtoolsProvider, resolver)

	err := registry.CheckAccessibility(context.Background(), []secretref.Ref{cloudtoolsRef(nil)})
	var capabilityErr *CheckCapabilityError
	require.ErrorAs(t, err, &capabilityErr)
	assert.Equal(t, CheckCapabilityRequiresValueRead, capabilityErr.Capability)
	assert.Zero(t, requests.Load())
}

type mockBatchResolver struct {
	mockResolver
	batchFunc func(context.Context, []secretref.Ref) ([]string, error)
	calls     int
}

// funcBatchResolver is a batch resolver of a type that is not comparable,
// which a custom resolver registered by value may be. onBatch receives the
// keys of each batch.
type funcBatchResolver struct {
	onBatch func(keys []string)
}

var _ BatchResolver = funcBatchResolver{}

func (funcBatchResolver) Name() string                 { return "batch" }
func (funcBatchResolver) Validate(secretref.Ref) error { return nil }
func (funcBatchResolver) CheckCapability(secretref.Ref) CheckCapability {
	return CheckCapabilityNoFetch
}
func (funcBatchResolver) CheckAccessibility(context.Context, secretref.Ref) error {
	return nil
}
func (funcBatchResolver) Resolve(context.Context, secretref.Ref) (string, error) {
	return "", errors.New("a batch resolver resolves its references in a batch")
}

func (r funcBatchResolver) ResolveBatch(_ context.Context, refs []secretref.Ref) ([]string, error) {
	keys := make([]string, 0, len(refs))
	values := make([]string, 0, len(refs))
	for _, ref := range refs {
		keys = append(keys, ref.Key)
		values = append(values, "value:"+ref.Key)
	}
	r.onBatch(keys)
	return values, nil
}

func (m *mockBatchResolver) ResolveBatch(ctx context.Context, refs []secretref.Ref) ([]string, error) {
	m.calls++
	if m.batchFunc != nil {
		return m.batchFunc(ctx, refs)
	}
	values := make([]string, 0, len(refs))
	for _, ref := range refs {
		values = append(values, "batch:"+ref.Key)
	}
	return values, nil
}

// ResolveAll hands a batch resolver every reference at once, after
// validating each of them, and fails the whole batch when the resolver does.
func TestRegistryResolveAllBatches(t *testing.T) {
	t.Setenv("FROM_ENV", "env-value")
	refs := []secretref.Ref{
		{Name: "FIRST", Provider: "batch", Key: "b"},
		{Name: "ENV", Provider: "env", Key: "FROM_ENV"},
		{Name: "SECOND", Provider: "batch", Key: "a"},
		{Name: "THIRD", Provider: "batch", Key: "b"},
	}
	keys := func(refs []secretref.Ref) []string {
		got := make([]string, 0, len(refs))
		for _, ref := range refs {
			got = append(got, ref.Key)
		}
		return got
	}

	t.Run("OneCall", func(t *testing.T) {
		var got []secretref.Ref
		batch := &mockBatchResolver{
			mockResolver: mockResolver{mockName: "batch"},
			batchFunc: func(_ context.Context, refs []secretref.Ref) ([]string, error) {
				got = refs
				return []string{"1", "2", "3"}, nil
			},
		}
		registry := NewRegistry()
		registry.Register("batch", batch)

		envVars, err := registry.ResolveAll(context.Background(), refs)
		require.NoError(t, err)
		assert.Equal(t, []string{"FIRST=1", "ENV=env-value", "SECOND=2", "THIRD=3"}, envVars)
		assert.Equal(t, []string{"b", "a", "b"}, keys(got))
		assert.Equal(t, 1, batch.calls)
	})

	t.Run("InvalidReference", func(t *testing.T) {
		// The invalid reference fails the batch before the resolver is called.
		batch := &mockBatchResolver{mockResolver: mockResolver{
			mockName: "batch",
			validateFunc: func(ref secretref.Ref) error {
				if ref.Key == "a" {
					return errors.New("bad key")
				}
				return nil
			},
		}}
		registry := NewRegistry()
		registry.Register("batch", batch)

		_, err := registry.ResolveAll(context.Background(), refs)
		require.ErrorContains(t, err, `invalid secret reference for "SECOND": bad key`)
		assert.Zero(t, batch.calls)
	})

	t.Run("BatchError", func(t *testing.T) {
		batch := &mockBatchResolver{
			mockResolver: mockResolver{mockName: "batch"},
			batchFunc: func(context.Context, []secretref.Ref) ([]string, error) {
				return nil, errors.New("backend down")
			},
		}
		registry := NewRegistry()
		registry.Register("batch", batch)

		_, err := registry.ResolveAll(context.Background(), refs)
		require.ErrorContains(t, err, `failed to resolve secrets "FIRST", "SECOND", "THIRD" from provider "batch": backend down`)
	})

	t.Run("ValueCount", func(t *testing.T) {
		batch := &mockBatchResolver{
			mockResolver: mockResolver{mockName: "batch"},
			batchFunc: func(context.Context, []secretref.Ref) ([]string, error) {
				return []string{"1", "2"}, nil
			},
		}
		registry := NewRegistry()
		registry.Register("batch", batch)

		_, err := registry.ResolveAll(context.Background(), refs)
		require.ErrorContains(t, err, `secret provider "batch" returned 2 values for 3 secrets`)
	})
}

// ResolveAll groups the references of a batch resolver by provider name, so
// it also resolves them when the resolver is of a type that cannot be a map
// key.
func TestRegistryResolveAllBatchResolverNotComparable(t *testing.T) {
	var batches [][]string
	registry := NewRegistry()
	registry.Register("batch", funcBatchResolver{onBatch: func(keys []string) {
		batches = append(batches, keys)
	}})

	envVars, err := registry.ResolveAll(context.Background(), []secretref.Ref{
		{Name: "FIRST", Provider: "batch", Key: "b"},
		{Name: "SECOND", Provider: "batch", Key: "a"},
	})
	require.NoError(t, err)
	assert.Equal(t, []string{"FIRST=value:b", "SECOND=value:a"}, envVars)
	assert.Equal(t, [][]string{{"b", "a"}}, batches)
}

func TestCloudtoolsExpiry(t *testing.T) {
	var c cloudtoolsCredentials
	if err := json.Unmarshal([]byte(`{"ak":"mock","expiresAt":4102444800000}`), &c); err != nil || c["ak"] != "mock" {
		t.Fatalf("valid IRSA record: %v", err)
	}
	for _, s := range []string{`{"ak":"mock","expiresAt":1}`, `{"ak":"mock","expiresAt":null}`, `{"ak":"mock","expiresAt":"bad"}`} {
		if json.Unmarshal([]byte(s), &c) == nil {
			t.Fatal("invalid IRSA expiry accepted")
		}
	}
}

func TestCloudtoolsTaggedRefresh(t *testing.T) {
	var calls atomic.Int32
	r, _ := cloudtoolsTestServer(t, func(w http.ResponseWriter, req *http.Request) {
		n := calls.Add(1)
		body, err := io.ReadAll(req.Body)
		assert.NoError(t, err)
		expected := `{"filter":{"tags":{"credential-purpose":["prod"]},"platforms":["volcengine","volc"]},"forceRefresh":false}`
		expiry := "1"
		if n == 2 {
			expected = strings.ReplaceAll(expected, "false", "true")
			expiry = "4102444800000"
		}
		assert.JSONEq(t, expected, string(body))
		_, _ = io.WriteString(w, `{"results":[{"name":"build","platform":"volc","credentials":{"ak":"mock-ak","sk":"mock-sk","securityToken":"session","expiresAt":`+expiry+`}}]}`)
	})
	opts := map[string]string{"tag": "credential-purpose", "platform": "volcengine", "min_ttl_seconds": "4200"}
	field := cloudtoolsRef(map[string]string{"tag": "credential-purpose", "platform": "volcengine", "min_ttl_seconds": "4200", "field": "ak"})
	got, err := r.ResolveBatch(t.Context(), []secretref.Ref{cloudtoolsRef(opts), field})
	require.NoError(t, err)
	assert.Equal(t, int32(2), calls.Load())
	assert.Equal(t, "mock-ak", got[1])
	assert.Contains(t, got[0], `"platform":"volcengine"`)
	assert.Contains(t, got[0], `"expiresAt":"4102444800000"`)
}

func TestCloudtoolsTaggedReject(t *testing.T) {
	row := `{"name":"build","platform":"aws","credentials":{"ak":"sensitive","sk":"mock-sk","securityToken":"session","expiresAt":4102444800000}}`
	for name, rows := range map[string]string{
		"missing": "", "duplicate": row + "," + row, "platform": strings.ReplaceAll(row, "aws", "aliyun"),
		"expired": strings.ReplaceAll(row, "4102444800000", "1"), "missing-token": strings.ReplaceAll(row, "session", ""),
	} {
		t.Run(name, func(t *testing.T) {
			r, _ := cloudtoolsTestServer(t, serveCloudtools(200, `{"results":[`+rows+`]}`))
			_, err := r.Resolve(t.Context(), cloudtoolsRef(map[string]string{"tag": "purpose", "platform": "aws", "min_ttl_seconds": "60"}))
			require.Error(t, err)
			assert.NotContains(t, err.Error(), "sensitive")
		})
	}
}
