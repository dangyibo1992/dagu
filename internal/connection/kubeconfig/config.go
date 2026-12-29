// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

// Package kubeconfig converts administrator-provided data into a restricted
// client configuration. No merge, discovery, plugins or path resolution.
package kubeconfig

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/dagucloud/dagu/v2/internal/cmn/masking"
	"github.com/dagucloud/dagu/v2/internal/connection"
	"github.com/dagucloud/dagu/v2/internal/secret"
	secretref "github.com/dagucloud/dagu/v2/internal/secret/ref"
	"github.com/google/uuid"
	"k8s.io/apimachinery/pkg/util/validation"
	"k8s.io/client-go/kubernetes"
	"k8s.io/client-go/rest"
	"k8s.io/client-go/tools/clientcmd"
)

const (
	InCluster = "inCluster"
	Imported  = "kubeconfig"
	MaxSize   = 1 << 20
)

var ErrInvalid = errors.New("invalid Kubernetes configuration: use HTTPS, embedded CA and token or client certificate, without plugins, paths, impersonation or proxies")

type SecretResolver interface {
	ResolveReference(context.Context, secretref.Ref) (string, error)
}

var errReference = errors.New("Kubernetes secretRef is unavailable or invalid")

func readSecret(ctx context.Context, r SecretResolver, ref, selected string) (*connection.KubernetesCredential, []string, error) {
	if r == nil || secret.ValidateRef(ref) != nil {
		return nil, nil, errReference
	}
	value, err := r.ResolveReference(ctx, secretref.Ref{Name: "KUBECONFIG", Ref: ref})
	if err != nil {
		return nil, nil, errReference
	}
	return Import([]byte(value), selected)
}

// FromSecret returns only the metadata and policy safe to persist.
func FromSecret(ctx context.Context, r SecretResolver, ref, selected string) (*connection.KubernetesCredential, []string, error) {
	k, names, err := readSecret(ctx, r, ref, selected)
	if err != nil {
		return nil, nil, err
	}
	return &connection.KubernetesCredential{Mode: Imported, SecretRef: ref, Server: k.Server, Context: k.Context, DefaultNamespace: k.DefaultNamespace}, names, nil
}

// ResolveSecret reads rotated credentials without changing the approved endpoint or policy.
func ResolveSecret(ctx context.Context, r SecretResolver, saved *connection.KubernetesCredential) (*connection.KubernetesCredential, error) {
	if saved.SecretRef == "" {
		return saved, nil
	}
	k, _, err := readSecret(ctx, r, saved.SecretRef, saved.Context)
	if err != nil || k.Server != saved.Server || k.Context != saved.Context || saved.Mode != Imported {
		return nil, errReference
	}
	k.DefaultNamespace, k.AllowedNamespaces, k.Disabled = saved.DefaultNamespace, saved.AllowedNamespaces, saved.Disabled
	return k, nil
}

func validServer(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && u.Scheme == "https" && u.Hostname() != "" && u.User == nil && raw == "https://"+u.Host
}

func validNamespace(ns string) bool { return len(validation.IsDNS1123Label(ns)) == 0 }

func SetPolicy(k *connection.KubernetesCredential, namespace string, allowed []string, disabled bool) error {
	if namespace != "" {
		k.DefaultNamespace = namespace
	}
	if !validNamespace(k.DefaultNamespace) || len(allowed) > 64 {
		return errors.New("invalid Kubernetes namespace policy")
	}
	for _, ns := range allowed {
		if !validNamespace(ns) {
			return errors.New("invalid Kubernetes namespace policy")
		}
	}
	k.AllowedNamespaces = slices.Clone(allowed)
	k.Disabled = disabled
	return nil
}

// Import discards unrelated records after checking every cluster and user,
// including those outside the selected context. Never return parser errors.
func Import(data []byte, selected string) (*connection.KubernetesCredential, []string, error) {
	if len(data) == 0 || len(data) > MaxSize {
		return nil, nil, ErrInvalid
	}
	doc, err := clientcmd.Load(data)
	if err != nil || doc == nil || len(doc.Contexts) > 256 {
		return nil, nil, ErrInvalid
	}
	for _, c := range doc.Clusters {
		if c == nil || c.CertificateAuthority != "" || c.InsecureSkipTLSVerify || c.ProxyURL != "" || c.TLSServerName != "" || !validServer(strings.TrimSuffix(c.Server, "/")) {
			return nil, nil, ErrInvalid
		}
	}
	for _, a := range doc.AuthInfos {
		if a == nil || a.Exec != nil || a.AuthProvider != nil || a.TokenFile != "" || a.ClientCertificate != "" || a.ClientKey != "" || a.Username != "" || a.Password != "" || a.Impersonate != "" || a.ImpersonateUID != "" || len(a.ImpersonateGroups)+len(a.ImpersonateUserExtra) > 0 {
			return nil, nil, ErrInvalid
		}
	}
	names := make([]string, 0, len(doc.Contexts))
	for n, c := range doc.Contexts {
		if n == "" || len(n) > 253 || strings.ContainsAny(n, "\r\n\x00") || c == nil || doc.Clusters[c.Cluster] == nil || doc.AuthInfos[c.AuthInfo] == nil {
			return nil, nil, ErrInvalid
		}
		names = append(names, n)
	}
	slices.Sort(names)
	if selected == "" {
		selected = doc.CurrentContext
		if selected == "" && len(names) > 0 {
			selected = names[0]
		}
	}
	x := doc.Contexts[selected]
	if x == nil {
		return nil, nil, ErrInvalid
	}
	a, c := doc.AuthInfos[x.AuthInfo], doc.Clusters[x.Cluster]
	if a.Token != "" {
		if strings.ContainsAny(a.Token, " \t\r\n") || len(a.ClientCertificateData)+len(a.ClientKeyData) > 0 {
			return nil, nil, ErrInvalid
		}
	} else if _, err := tls.X509KeyPair(a.ClientCertificateData, a.ClientKeyData); err != nil {
		return nil, nil, ErrInvalid
	}
	if len(c.CertificateAuthorityData) > 0 && !x509.NewCertPool().AppendCertsFromPEM(c.CertificateAuthorityData) {
		return nil, nil, ErrInvalid
	}
	ns := x.Namespace
	if ns == "" {
		ns = "default"
	}
	if !validNamespace(ns) {
		return nil, nil, ErrInvalid
	}
	return &connection.KubernetesCredential{Mode: Imported, Server: strings.TrimSuffix(c.Server, "/"), Context: selected, DefaultNamespace: ns, CA: c.CertificateAuthorityData, Token: a.Token, Certificate: a.ClientCertificateData, Key: a.ClientKeyData}, names, nil
}

func inCluster() (*connection.KubernetesCredential, error) {
	cfg, err := rest.InClusterConfig()
	if err != nil {
		return nil, errors.New("in-cluster ServiceAccount unavailable")
	}
	return serviceAccount(cfg)
}

func serviceAccount(cfg *rest.Config) (*connection.KubernetesCredential, error) {
	if cfg.CAFile == "" || !validServer(cfg.Host) || cfg.BearerToken == "" {
		return nil, errors.New("in-cluster ServiceAccount unavailable")
	}
	ca, err := os.ReadFile(cfg.CAFile)
	if err != nil || !x509.NewCertPool().AppendCertsFromPEM(ca) {
		return nil, ErrInvalid
	}
	ns, err := os.ReadFile(filepath.Join(filepath.Dir(cfg.CAFile), "namespace"))
	if err != nil || !validNamespace(strings.TrimSpace(string(ns))) {
		return nil, errors.New("in-cluster namespace unavailable")
	}
	return &connection.KubernetesCredential{Mode: InCluster, Server: cfg.Host, CA: ca, DefaultNamespace: strings.TrimSpace(string(ns)), Token: cfg.BearerToken}, nil
}

func Discover() (*connection.KubernetesCredential, error) {
	k, err := inCluster()
	if err == nil {
		k.Token = ""
	}
	return k, err
}

// Fingerprint binds an imported worker mount to the precise credentials
// approved by the administrator. In-cluster tokens rotate independently.
func Fingerprint(k *connection.KubernetesCredential) []byte {
	cp := *k
	cp.DefaultNamespace, cp.AllowedNamespaces, cp.Disabled = "", nil, false
	if cp.Mode == InCluster {
		cp.Token = ""
	}
	data, _ := json.Marshal(cp)
	sum := sha256.Sum256(data)
	return sum[:]
}

func ResolveWorker(id, mode, selected string, fingerprint []byte) (*connection.KubernetesCredential, error) {
	unavailable := errors.New("Kubernetes connection missing or mismatched on worker")
	var k *connection.KubernetesCredential
	var err error
	switch mode {
	case InCluster:
		k, err = Discover()
	case Imported:
		dir := os.Getenv("DAGU_KUBERNETES_CONNECTION_DIR")
		uid, e := uuid.Parse(id)
		if !filepath.IsAbs(dir) || e != nil || uid.String() != id {
			return nil, unavailable
		}
		f, e := os.Open(filepath.Join(dir, id+".yaml"))
		if e != nil {
			return nil, unavailable
		}
		defer f.Close()
		data, e := io.ReadAll(io.LimitReader(f, MaxSize+1))
		if e != nil {
			return nil, unavailable
		}
		k, _, err = Import(data, selected)
	default:
		return nil, unavailable
	}
	if err != nil || !bytes.Equal(fingerprint, Fingerprint(k)) {
		return nil, unavailable
	}
	return k, nil
}

// Do not propagate an API server's free-form rejection or warning text to
// step logs. Status codes still distinguish TLS, auth and RBAC failures.
type safeTransport struct{ http.RoundTripper }

func (t safeTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	resp, err := t.RoundTripper.RoundTrip(r)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 300 {
		_ = resp.Body.Close()
		resp.Body = http.NoBody
		resp.ContentLength = 0
		resp.Header.Del("Content-Length")
		resp.Header.Del("Location")
		resp.Status = http.StatusText(resp.StatusCode)
	}
	return resp, nil
}

func newClient(k *connection.KubernetesCredential, masker *masking.Masker) (kubernetes.Interface, error) {
	if k == nil || k.Disabled || !validServer(k.Server) {
		return nil, ErrInvalid
	}
	switch k.Mode {
	case InCluster:
		live, err := inCluster()
		if err != nil || !bytes.Equal(Fingerprint(k), Fingerprint(live)) {
			return nil, errors.New("in-cluster identity unavailable or cluster changed")
		}
		k = live
	case Imported:
	default:
		return nil, ErrInvalid
	}
	if k.Token == "" && (len(k.Key) == 0 || len(k.Certificate) == 0) {
		return nil, ErrInvalid
	}
	if masker != nil {
		masker.Add(k.Token, string(k.Key))
	}
	cfg := &rest.Config{
		Host: k.Server, BearerToken: k.Token,
		TLSClientConfig: rest.TLSClientConfig{CAData: k.CA, CertData: k.Certificate, KeyData: k.Key},
		Proxy:           func(*http.Request) (*url.URL, error) { return nil, nil },
		WarningHandler:  rest.NoWarnings{},
	}
	httpClient, err := rest.HTTPClientFor(cfg)
	if err != nil {
		return nil, ErrInvalid
	}
	httpClient.Transport = safeTransport{httpClient.Transport}
	httpClient.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return kubernetes.NewForConfigAndClient(cfg, httpClient)
}

type Resolved struct {
	Client    kubernetes.Interface
	Namespace string
	Masker    *masking.Masker
}

// Resolve is called at step start, after dispatch and variable expansion.
func Resolve(ctx context.Context, source any, name, requested string) (*Resolved, error) {
	s, ok := source.(connection.KubernetesSource)
	if !ok {
		return nil, errors.New("Kubernetes connection resolution unavailable on this runner")
	}
	k, err := s.Kubernetes(ctx, name)
	if err != nil {
		return nil, err
	}
	ns, err := k.Namespace(requested)
	if err != nil {
		return nil, err
	}
	masker := masking.NewValueMasker(nil)
	c, err := newClient(k, masker)
	if err != nil {
		return nil, err
	}
	return &Resolved{Client: c, Namespace: ns, Masker: masker}, nil
}
