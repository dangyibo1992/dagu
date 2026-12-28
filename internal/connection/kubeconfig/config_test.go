// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package kubeconfig

import (
	"encoding/pem"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/dagucloud/dagu/v2/internal/connection"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"k8s.io/client-go/rest"
)

const configText = `apiVersion: v1
kind: Config
clusters:
- name: build
  cluster:
    server: https://kube.example
users:
- name: ci
  user:
    token: opaque-credential
contexts:
- name: one
  context: {cluster: build, user: ci, namespace: build}
- name: two
  context: {cluster: build, user: ci, namespace: qa}
current-context: one
`

func TestSafeImport(t *testing.T) {
	k, names, err := Import([]byte(configText), "two")
	require.NoError(t, err)
	require.Equal(t, []string{"one", "two"}, names)
	require.Equal(t, "qa", k.DefaultNamespace)
	for _, field := range []string{"exec: {command: unsafe, apiVersion: client.authentication.k8s.io/v1}", "auth-provider: {name: plugin}", "client-certificate: /tmp/cert", "client-key: /tmp/key", "tokenFile: /tmp/token", "as: user", "password: password"} {
		data := strings.Replace(configText, "contexts:", "- name: unused\n  user:\n    "+field+"\ncontexts:", 1)
		_, _, err = Import([]byte(data), "one")
		require.ErrorIs(t, err, ErrInvalid, field)
	}
	for _, field := range []string{"certificate-authority: /tmp/ca", "proxy-url: https://proxy", "insecure-skip-tls-verify: true", "tls-server-name: elsewhere"} {
		_, _, err = Import([]byte(strings.Replace(configText, "users:", "    "+field+"\nusers:", 1)), "")
		require.ErrorIs(t, err, ErrInvalid, field)
	}
	for _, server := range []string{"http://example", "https://user:pass@example", "https://example/path", "https://example?token=secret"} {
		_, _, err = Import([]byte(strings.Replace(configText, "https://kube.example", server, 1)), "")
		require.ErrorIs(t, err, ErrInvalid, server)
	}
	_, _, err = Import([]byte(configText), "missing")
	require.ErrorIs(t, err, ErrInvalid)
	require.Error(t, SetPolicy(k, "qa", []string{"*"}, false))
}

func TestCheckUsesOnlySelfReviews(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := calls.Add(1)
		assert.Equal(t, "POST", r.Method)
		assert.Equal(t, "Bearer test", r.Header.Get("Authorization"))
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/apis/authentication.k8s.io/v1/selfsubjectreviews":
			fmt.Fprint(w, `{"status":{"userInfo":{"username":"builder"}}}`)
		case "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews":
			fmt.Fprintf(w, `{"status":{"allowed":%t}}`, n != 7 && n != 9)
		default:
			t.Errorf("unexpected action %s", r.URL.Path)
			w.WriteHeader(404)
		}
	}))
	defer srv.Close()
	k := &connection.KubernetesCredential{Mode: Imported, Server: srv.URL, Token: "test", DefaultNamespace: "build"}
	result, _ := Check(t.Context(), k, "build", false)
	require.Equal(t, "tls", result)
	k.CA = pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: srv.Certificate().Raw})
	result, missing := Check(t.Context(), k, "build", true)
	require.Equal(t, "permissions", result)
	require.Equal(t, []string{"get pods/log", "patch jobs"}, missing)
	require.EqualValues(t, 9, calls.Load())
}

func TestInClusterIdentityAndTokenRotation(t *testing.T) {
	srv := httptest.NewTLSServer(http.NotFoundHandler())
	defer srv.Close()
	dir := t.TempDir()
	cfg := &rest.Config{Host: srv.URL, BearerToken: "first"}
	cfg.CAFile = filepath.Join(dir, "ca.crt")
	require.NoError(t, os.WriteFile(cfg.CAFile, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: srv.Certificate().Raw}), 0600))
	require.NoError(t, os.WriteFile(filepath.Join(dir, "namespace"), []byte("build\n"), 0600))
	first, err := serviceAccount(cfg)
	require.NoError(t, err)
	require.Equal(t, "build", first.DefaultNamespace)
	cfg.BearerToken = "second"
	rotated, err := serviceAccount(cfg)
	require.NoError(t, err)
	require.Equal(t, Fingerprint(first), Fingerprint(rotated))
	rotated.Server = "https://other"
	require.NotEqual(t, Fingerprint(first), Fingerprint(rotated))
}
func TestReviewErrorsDoNotEchoResponse(t *testing.T) {
	for code, want := range map[int]string{401: "authentication", 403: "unsupported", 404: "unsupported", 503: "connectivity"} {
		srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Warning", `299 - "private-response"`)
			http.Error(w, "private-response", code)
		}))
		ca := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: srv.Certificate().Raw})
		k := &connection.KubernetesCredential{Mode: Imported, Server: srv.URL, Token: "credential", DefaultNamespace: "qa", CA: ca}
		result, missing := Check(t.Context(), k, "qa", false)
		srv.Close()
		require.Equal(t, want, result)
		require.Empty(t, missing)
	}
}
