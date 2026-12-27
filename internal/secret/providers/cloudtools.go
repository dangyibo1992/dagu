// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package providers

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/dagucloud/dagu/v2/internal/opssettings"
	secretref "github.com/dagucloud/dagu/v2/internal/secret/ref"
)

const (
	cloudtoolsProvider = "cloudtools"

	// cloudtoolsURLEnv and cloudtoolsTokenFileEnv are the administrator
	// environment variables of the provider. It reads them from the process
	// environment only, so that a DAG's env or a reference's options cannot
	// point it at another endpoint or token.
	cloudtoolsURLEnv       = "DAGU_CLOUDTOOLS_URL"
	cloudtoolsTokenFileEnv = "DAGU_CLOUDTOOLS_TOKEN_FILE"

	// cloudtoolsFieldOption selects one credential of an account.
	cloudtoolsFieldOption = "field"

	// cloudtoolsTimeout bounds each request to the endpoint.
	cloudtoolsTimeout = 10 * time.Second
	// cloudtoolsMaxResponse is the most bytes read from one response.
	cloudtoolsMaxResponse = 1 << 20
)

func init() {
	registerResolver(cloudtoolsProvider, func(_ []string) Resolver {
		return &cloudtoolsResolver{}
	})
}

// cloudtoolsResolver reads cloud account credentials from the CloudTools
// endpoint of the administrator's environment. The key of a reference is an
// account name, and its field option names one credential of the account.
type cloudtoolsResolver struct {
	draft *opssettings.Item
	// transport is for tests: one that trusts their server. nil selects
	// http.DefaultTransport.
	transport http.RoundTripper
}

// cloudtoolsRequest asks for the credentials of the accounts in Names.
type cloudtoolsRequest struct {
	Names []string `json:"names"`
}

// cloudtoolsCredentials holds the credentials of one account by name.
type cloudtoolsCredentials map[string]string

// CloudTools IRSA responses include numeric Unix milliseconds alongside string fields.
func (c *cloudtoolsCredentials) UnmarshalJSON(data []byte) error {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(data, &fields); err != nil {
		return fmt.Errorf("invalid credential record")
	}
	values := make(cloudtoolsCredentials, len(fields))
	for key, raw := range fields {
		if key == "expiresAt" {
			var expiry int64
			if json.Unmarshal(raw, &expiry) != nil || expiry <= time.Now().UnixMilli() {
				return fmt.Errorf("expired or invalid credential expiry")
			}
			continue
		}
		var value string
		if json.Unmarshal(raw, &value) != nil {
			return fmt.Errorf("invalid credential field")
		}
		values[key] = value
	}
	*c = values
	return nil
}

// cloudtoolsResponse answers a cloudtoolsRequest with one result per
// requested account.
type cloudtoolsResponse struct {
	Results []cloudtoolsResult `json:"results"`
}

type cloudtoolsResult struct {
	Name        string                `json:"name"`
	Credentials cloudtoolsCredentials `json:"credentials"`
}

type cloudtoolsReference struct {
	account string
	field   string
}

func (r *cloudtoolsResolver) Name() string {
	return cloudtoolsProvider
}

// Validate checks that the key is an account name and that field is the
// only option.
func (r *cloudtoolsResolver) Validate(ref secretref.Ref) error {
	_, err := parseCloudtoolsReference(ref)
	return err
}

func parseCloudtoolsReference(ref secretref.Ref) (cloudtoolsReference, error) {
	account := strings.TrimSpace(ref.Key)
	if account == "" {
		return cloudtoolsReference{}, fmt.Errorf("key (CloudTools account name) is required")
	}
	for option := range ref.Options {
		if option != cloudtoolsFieldOption {
			return cloudtoolsReference{}, fmt.Errorf("unsupported option %q; only %q is allowed", option, cloudtoolsFieldOption)
		}
	}
	return cloudtoolsReference{account: account, field: ref.Options[cloudtoolsFieldOption]}, nil
}

// CheckCapability reports that the endpoint has no metadata-only check, so
// a check must fetch the credentials.
func (r *cloudtoolsResolver) CheckCapability(secretref.Ref) CheckCapability {
	return CheckCapabilityRequiresValueRead
}

// Resolve fetches the credentials of the account the key of ref names, and
// returns the credential its field option selects.
func (r *cloudtoolsResolver) Resolve(ctx context.Context, ref secretref.Ref) (string, error) {
	values, err := r.ResolveBatch(ctx, []secretref.Ref{ref})
	if err != nil {
		return "", err
	}
	return values[0], nil
}

// ResolveBatch fetches the credentials of every account the refs name with
// one request, so that all the values come from one snapshot, and returns
// the value of each ref in the order of refs.
func (r *cloudtoolsResolver) ResolveBatch(ctx context.Context, refs []secretref.Ref) ([]string, error) {
	if len(refs) == 0 {
		return nil, nil
	}
	parsed := make([]cloudtoolsReference, 0, len(refs))
	accounts := make([]string, 0, len(refs))
	for _, ref := range refs {
		p, err := parseCloudtoolsReference(ref)
		if err != nil {
			return nil, err
		}
		parsed = append(parsed, p)
		if !slices.Contains(accounts, p.account) {
			accounts = append(accounts, p.account)
		}
	}

	credentials, err := r.fetch(ctx, accounts)
	if err != nil {
		return nil, err
	}

	values := make([]string, 0, len(refs))
	for _, p := range parsed {
		value, err := credentials[p.account].credential(p.account, p.field)
		if err != nil {
			return nil, err
		}
		values = append(values, value)
	}
	return values, nil
}

// CheckAccessibility verifies the credentials of the account by fetching
// them.
func (r *cloudtoolsResolver) CheckAccessibility(ctx context.Context, ref secretref.Ref) error {
	_, err := r.Resolve(ctx, ref)
	return err
}

// credential returns the credential field names, or every credential as one
// JSON object when field is empty. The value is never empty.
func (c cloudtoolsCredentials) credential(account, field string) (string, error) {
	if field == "" {
		if len(c) == 0 {
			return "", fmt.Errorf("cloudtools returned no credentials for account %q", account)
		}
		value, err := json.Marshal(c)
		if err != nil {
			return "", fmt.Errorf("failed to encode the credentials of account %q: %w", account, err)
		}
		return string(value), nil
	}
	value, ok := c[field]
	if !ok {
		return "", fmt.Errorf("cloudtools returned no %q credential for account %q", field, account)
	}
	if value == "" {
		return "", fmt.Errorf("cloudtools returned an empty %q credential for account %q", field, account)
	}
	return value, nil
}

// fetch returns the credentials of each account in accounts, by name, from
// one request. The provider keeps no credentials between calls.
func (r *cloudtoolsResolver) fetch(ctx context.Context, accounts []string) (map[string]cloudtoolsCredentials, error) {
	item, err := managedSettings(r.draft, cloudtoolsProvider)
	if err != nil {
		return nil, err
	}
	raw := os.Getenv(cloudtoolsURLEnv)
	if item != nil {
		raw = item.Fields["url"]
	}
	endpoint, err := cloudtoolsEndpoint(raw)
	if err != nil {
		return nil, err
	}
	var token string
	if item != nil {
		token = item.Secrets["token"]
	} else {
		token, err = cloudtoolsToken()
	}
	if err != nil {
		return nil, err
	}

	body, err := json.Marshal(cloudtoolsRequest{Names: accounts})
	if err != nil {
		return nil, fmt.Errorf("failed to encode cloudtools request: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("failed to create cloudtools request: %w", err)
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	// Each request gets its own client so that the policy below always
	// holds: a redirect is never followed, so the bearer token reaches the
	// configured endpoint only, and cloudtoolsTimeout bounds the request.
	client := &http.Client{
		Transport: r.transport,
		Timeout:   cloudtoolsTimeout,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("cloudtools request failed: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()

	// A response holds credentials, so no error below reports any of it.
	body, err = io.ReadAll(io.LimitReader(resp.Body, cloudtoolsMaxResponse+1))
	if err != nil {
		return nil, fmt.Errorf("failed to read cloudtools response: %w", err)
	}
	switch {
	case resp.StatusCode >= 300 && resp.StatusCode < 400:
		return nil, fmt.Errorf("cloudtools endpoint answered with a redirect (status %d), which is not followed", resp.StatusCode)
	case resp.StatusCode < 200 || resp.StatusCode >= 300:
		return nil, fmt.Errorf("cloudtools endpoint answered with status %d", resp.StatusCode)
	case len(body) > cloudtoolsMaxResponse:
		return nil, fmt.Errorf("cloudtools response exceeds %d bytes", cloudtoolsMaxResponse)
	}

	var response cloudtoolsResponse
	if err := json.Unmarshal(body, &response); err != nil {
		return nil, fmt.Errorf("cloudtools endpoint returned an invalid response: %w", err)
	}

	credentials := make(map[string]cloudtoolsCredentials, len(accounts))
	for _, result := range response.Results {
		if _, ok := credentials[result.Name]; ok {
			return nil, fmt.Errorf("cloudtools endpoint returned account %q twice", result.Name)
		}
		credentials[result.Name] = result.Credentials
	}
	for _, account := range accounts {
		if _, ok := credentials[account]; !ok {
			return nil, fmt.Errorf("cloudtools endpoint returned no credentials for account %q", account)
		}
	}
	for account := range credentials {
		if !slices.Contains(accounts, account) {
			return nil, fmt.Errorf("cloudtools endpoint returned credentials for account %q, which was not requested", account)
		}
	}
	return credentials, nil
}

// cloudtoolsEndpoint returns the endpoint DAGU_CLOUDTOOLS_URL names. It must
// be an HTTPS URL, so that the bearer token never travels in clear.
func cloudtoolsEndpoint(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", fmt.Errorf("%s is not set", cloudtoolsURLEnv)
	}
	u, err := url.Parse(raw)
	// The value is not reported, as an administrator may have mistaken it
	// for a place that holds a secret.
	if err != nil || !strings.EqualFold(u.Scheme, "https") || u.Host == "" ||
		u.Opaque != "" || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" {
		return "", fmt.Errorf("%s must be an HTTPS URL without user info, a query, or a fragment", cloudtoolsURLEnv)
	}
	return u.String(), nil
}

// cloudtoolsToken returns the bearer token in the file that
// DAGU_CLOUDTOOLS_TOKEN_FILE names.
func cloudtoolsToken() (string, error) {
	path := strings.TrimSpace(os.Getenv(cloudtoolsTokenFileEnv))
	if path == "" {
		return "", fmt.Errorf("%s is not set", cloudtoolsTokenFileEnv)
	}
	content, err := os.ReadFile(path) //nolint:gosec // The administrator's environment names the file.
	if err != nil {
		return "", fmt.Errorf("failed to read the file named by %s: %w", cloudtoolsTokenFileEnv, err)
	}
	token := strings.TrimSpace(string(content))
	if token == "" {
		return "", fmt.Errorf("the file named by %s holds no token", cloudtoolsTokenFileEnv)
	}
	for _, c := range token {
		if c < 0x20 || c == 0x7f {
			return "", fmt.Errorf("the token in the file named by %s must be a single line", cloudtoolsTokenFileEnv)
		}
	}
	return token, nil
}
