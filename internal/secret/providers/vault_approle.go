// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package providers

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
	"unicode"

	"github.com/dagucloud/dagu/v2/internal/opssettings"
	secretref "github.com/dagucloud/dagu/v2/internal/secret/ref"
)

// vaultAppRoleProviderName is the provider a DAG names to read a KV v2
// secret from Vault through AppRole.
const vaultAppRoleProviderName = "vault_approle"

const (
	// The administrator configures the provider through these variables
	// alone. A DAG's secret reference cannot change any of them.
	vaultAppRoleAddressEnv      = "DAGU_VAULT_ADDR"
	vaultAppRoleIDFileEnv       = "DAGU_VAULT_ROLE_ID_FILE"
	vaultAppRoleSecretIDFileEnv = "DAGU_VAULT_SECRET_ID_FILE" //nolint:gosec // An environment variable name, not a credential.

	vaultAppRoleLoginPath   = "auth/approle/login"
	vaultAppRoleFieldOption = "field"

	vaultAppRoleDefaultTimeout     = 30 * time.Second
	vaultAppRoleMaxResponseBytes   = 1 << 20
	vaultAppRoleMaxCredentialBytes = 64 << 10
)

func init() {
	registerResolver(vaultAppRoleProviderName, func(_ []string) Resolver {
		return &vaultAppRoleResolver{}
	})
}

// vaultAppRoleResolver reads one field of a KV v2 secret from the Vault
// cluster named by DAGU_VAULT_ADDR, logging in through AppRole with the
// credentials in the files named by DAGU_VAULT_ROLE_ID_FILE and
// DAGU_VAULT_SECRET_ID_FILE.
//
// A secret reference names only the KV v2 data path and the field; any
// other option, including an address or token, is rejected. The key is the
// full data path, <mount>/data/<name>, and options.field is required.
//
// Every Resolve logs in and reads again: no token, client, or value is
// kept between calls. Errors never include a role ID, secret ID, token, or
// secret value.
type vaultAppRoleResolver struct {
	draft *opssettings.Item
	// rootCAs replaces the system trust store. Tests use it to trust
	// their own TLS server.
	rootCAs *x509.CertPool
	// timeout bounds one Resolve; zero selects vaultAppRoleDefaultTimeout.
	timeout time.Duration
}

// Name returns the provider identifier.
func (r *vaultAppRoleResolver) Name() string {
	return vaultAppRoleProviderName
}

// Validate checks the key and options without reading the environment or
// making a network call.
func (r *vaultAppRoleResolver) Validate(ref secretref.Ref) error {
	_, _, err := vaultAppRoleTarget(ref)
	return err
}

// CheckCapability reports that the access check must read the secret value.
func (r *vaultAppRoleResolver) CheckCapability(secretref.Ref) CheckCapability {
	return CheckCapabilityRequiresValueRead
}

// Resolve logs in through AppRole and returns one field of a KV v2 secret.
func (r *vaultAppRoleResolver) Resolve(ctx context.Context, ref secretref.Ref) (string, error) {
	path, field, err := vaultAppRoleTarget(ref)
	if err != nil {
		return "", err
	}

	timeout := r.timeout
	if timeout <= 0 {
		timeout = vaultAppRoleDefaultTimeout
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	item, err := managedSettings(r.draft, vaultAppRoleProviderName)
	if err != nil {
		return "", err
	}
	addr := os.Getenv(vaultAppRoleAddressEnv)
	var roleID, secretID string
	if item != nil {
		addr = item.Fields["url"]
		roleID = item.Secrets["role_id"]
		secretID = item.Secrets["secret_id"]
	} else {
		roleID, secretID, err = vaultAppRoleCredentials()
	}
	if err != nil {
		return "", err
	}
	client, err := r.newClient(addr)
	if err != nil {
		return "", err
	}
	defer client.httpClient.CloseIdleConnections()

	token, err := client.login(ctx, roleID, secretID)
	if err != nil {
		return "", err
	}
	value, err := client.read(ctx, path, field, token)
	if err != nil {
		return "", err
	}

	slog.Debug("resolved vault_approle secret", "name", ref.Name, "path", path, "field", field)
	return value, nil
}

// CheckAccessibility verifies the secret and field can be read.
func (r *vaultAppRoleResolver) CheckAccessibility(ctx context.Context, ref secretref.Ref) error {
	_, err := r.Resolve(ctx, ref)
	return err
}

// vaultAppRoleTarget returns the validated data path and field of ref.
func vaultAppRoleTarget(ref secretref.Ref) (path, field string, err error) {
	path = strings.TrimSpace(ref.Key)
	if path == "" {
		return "", "", fmt.Errorf("key (vault KV v2 data path) is required")
	}
	if err := validateVaultAppRolePath(path); err != nil {
		return "", "", err
	}
	for name := range ref.Options {
		if name != vaultAppRoleFieldOption {
			return "", "", fmt.Errorf("unknown option %q; only %q is allowed", name, vaultAppRoleFieldOption)
		}
	}
	field = strings.TrimSpace(ref.Options[vaultAppRoleFieldOption])
	if field == "" {
		return "", "", fmt.Errorf("options.%s is required", vaultAppRoleFieldOption)
	}
	return path, field, nil
}

// validateVaultAppRolePath accepts only KV v2 data paths and no segment a
// server or proxy could resolve to another path.
func validateVaultAppRolePath(path string) error {
	segments := strings.Split(path, "/")
	if len(segments) < 3 || segments[1] != "data" {
		return fmt.Errorf("key must be a KV v2 data path in the form <mount>/data/<name>")
	}
	for _, segment := range segments {
		switch {
		case segment == "" || segment == "." || segment == "..":
			return errors.New(`key must not contain empty, "./", or "../" segments`)
		case strings.ContainsAny(segment, `\?#%`):
			return errors.New(`key must not contain "\", "?", "#", or "%"`)
		case strings.ContainsFunc(segment, unicode.IsControl):
			return errors.New("key must not contain control characters")
		}
	}
	return nil
}

// vaultAppRoleCredentials reads the AppRole credentials from the files the
// administrator names.
func vaultAppRoleCredentials() (roleID, secretID string, err error) {
	roleID, err = readVaultAppRoleCredential(vaultAppRoleIDFileEnv)
	if err != nil {
		return "", "", err
	}
	secretID, err = readVaultAppRoleCredential(vaultAppRoleSecretIDFileEnv)
	if err != nil {
		return "", "", err
	}
	return roleID, secretID, nil
}

// readVaultAppRoleCredential returns the trimmed content of the file named
// by env. An error names the variable, never the content.
func readVaultAppRoleCredential(env string) (string, error) {
	path := strings.TrimSpace(os.Getenv(env))
	if path == "" {
		return "", fmt.Errorf("%s is required", env)
	}
	//nolint:gosec // The path is set by the administrator in the environment.
	file, err := os.Open(path)
	if err != nil {
		return "", fmt.Errorf("%s: cannot open credential file: %w", env, err)
	}
	defer func() { _ = file.Close() }()

	data, err := io.ReadAll(io.LimitReader(file, vaultAppRoleMaxCredentialBytes+1))
	if err != nil {
		return "", fmt.Errorf("%s: cannot read credential file: %w", env, err)
	}
	if len(data) > vaultAppRoleMaxCredentialBytes {
		return "", fmt.Errorf("%s: credential file exceeds %d bytes", env, vaultAppRoleMaxCredentialBytes)
	}
	value := strings.TrimSpace(string(data))
	if value == "" {
		return "", fmt.Errorf("%s: credential file is empty", env)
	}
	return value, nil
}

// newClient returns a client for the Vault cluster named by DAGU_VAULT_ADDR.
func (r *vaultAppRoleResolver) newClient(addr string) (*vaultAppRoleClient, error) {
	baseURL, err := parseVaultAppRoleAddress(addr)
	if err != nil {
		return nil, err
	}
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.TLSClientConfig = &tls.Config{
		MinVersion: tls.VersionTLS12,
		RootCAs:    r.rootCAs,
	}
	return &vaultAppRoleClient{
		httpClient: &http.Client{
			Transport: transport,
			// A redirect could carry the credentials or the token to
			// another host, so a 3xx response is returned as an error
			// instead of being followed.
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
		baseURL: baseURL,
	}, nil
}

// parseVaultAppRoleAddress accepts an https origin without credentials,
// path, query, or fragment, so that every request goes to the host the
// administrator chose.
func parseVaultAppRoleAddress(raw string) (*url.URL, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, fmt.Errorf("%s is required", vaultAppRoleAddressEnv)
	}
	parsed, err := url.Parse(raw)
	if err != nil {
		return nil, fmt.Errorf("%s must be an https URL", vaultAppRoleAddressEnv)
	}
	switch {
	case parsed.Scheme != "https" || parsed.Host == "" || parsed.Opaque != "":
		return nil, fmt.Errorf("%s must be an https URL with a host", vaultAppRoleAddressEnv)
	case parsed.User != nil:
		return nil, fmt.Errorf("%s must not contain credentials", vaultAppRoleAddressEnv)
	case (parsed.Path != "" && parsed.Path != "/") || parsed.RawQuery != "" || parsed.ForceQuery || parsed.Fragment != "":
		return nil, fmt.Errorf("%s must not contain a path, query, or fragment", vaultAppRoleAddressEnv)
	}
	parsed.Path = ""
	return parsed, nil
}

// vaultAppRoleStatusError is a response with a status other than 200.
type vaultAppRoleStatusError struct {
	Status int
}

func (e *vaultAppRoleStatusError) Error() string {
	return fmt.Sprintf("vault returned status %d", e.Status)
}

// vaultAppRoleClient talks to one Vault cluster.
type vaultAppRoleClient struct {
	httpClient *http.Client
	baseURL    *url.URL
}

// login authenticates through AppRole and returns the client token.
func (c *vaultAppRoleClient) login(ctx context.Context, roleID, secretID string) (string, error) {
	body, err := json.Marshal(map[string]string{
		"role_id":   roleID,
		"secret_id": secretID,
	})
	if err != nil {
		return "", fmt.Errorf("cannot encode AppRole login request: %w", err)
	}

	var response struct {
		Auth struct {
			ClientToken string `json:"client_token"`
		} `json:"auth"`
	}
	if err := c.do(ctx, http.MethodPost, vaultAppRoleLoginPath, body, "", &response); err != nil {
		return "", fmt.Errorf("vault AppRole login failed: %w", err)
	}
	if response.Auth.ClientToken == "" {
		return "", fmt.Errorf("vault AppRole login response has no client token")
	}
	return response.Auth.ClientToken, nil
}

// read returns one field of the KV v2 secret at path.
func (c *vaultAppRoleClient) read(ctx context.Context, path, field, token string) (string, error) {
	var response struct {
		Data struct {
			Data map[string]json.RawMessage `json:"data"`
		} `json:"data"`
	}
	err := c.do(ctx, http.MethodGet, path, nil, token, &response)

	var statusErr *vaultAppRoleStatusError
	if errors.As(err, &statusErr) && statusErr.Status == http.StatusNotFound {
		return "", fmt.Errorf("vault secret not found at path %q", path)
	}
	if err != nil {
		return "", fmt.Errorf("reading vault secret failed: %w", err)
	}
	if response.Data.Data == nil {
		return "", fmt.Errorf("vault returned a malformed response: secret %q has no data", path)
	}

	raw, ok := response.Data.Data[field]
	if !ok {
		return "", fmt.Errorf("field %q not found in vault secret %q", field, path)
	}
	return vaultAppRoleFieldValue(raw, field)
}

// vaultAppRoleFieldValue returns a string as is and a number or boolean as
// written. An environment variable cannot hold null, an array, or an object.
func vaultAppRoleFieldValue(raw json.RawMessage, field string) (string, error) {
	trimmed := bytes.TrimSpace(raw)
	// Only a quoted value is decoded as a string. json.Unmarshal also
	// accepts null for a string and leaves it empty, so null must not
	// reach it.
	switch {
	case len(trimmed) > 0 && trimmed[0] == '"':
		var text string
		if err := json.Unmarshal(trimmed, &text); err == nil {
			return text, nil
		}
	case len(trimmed) > 0 && trimmed[0] != '{' && trimmed[0] != '[' && !bytes.Equal(trimmed, []byte("null")):
		return string(trimmed), nil
	}
	return "", fmt.Errorf("field %q does not hold a string, number, or boolean", field)
}

// do sends one request to the Vault API path and decodes the JSON body of a
// 200 response into out. Any other status is a *vaultAppRoleStatusError.
func (c *vaultAppRoleClient) do(ctx context.Context, method, path string, body []byte, token string, out any) error {
	endpoint := *c.baseURL
	endpoint.Path = "/v1/" + path

	var payload io.Reader
	if body != nil {
		payload = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, endpoint.String(), payload)
	if err != nil {
		return fmt.Errorf("cannot build request: %w", err)
	}
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("X-Vault-Token", token)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		// The error names the method and URL, which hold neither the
		// credentials in the request body nor the token header.
		return fmt.Errorf("request failed: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()

	data, err := io.ReadAll(io.LimitReader(resp.Body, vaultAppRoleMaxResponseBytes+1))
	if err != nil {
		return fmt.Errorf("cannot read response: %w", err)
	}
	if len(data) > vaultAppRoleMaxResponseBytes {
		return fmt.Errorf("vault response exceeds %d bytes", vaultAppRoleMaxResponseBytes)
	}

	if resp.StatusCode != http.StatusOK {
		// A proxy or Vault plugin may echo sensitive request data in its error.
		return &vaultAppRoleStatusError{Status: resp.StatusCode}
	}
	if err := json.Unmarshal(data, out); err != nil {
		return fmt.Errorf("vault returned a malformed response: %w", err)
	}
	return nil
}
