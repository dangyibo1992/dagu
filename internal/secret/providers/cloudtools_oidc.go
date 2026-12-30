// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package providers

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strconv"
	"strings"
	"time"

	secretref "github.com/dagucloud/dagu/v2/internal/secret/ref"
)

// Only the Dagu server mounts this projected service account token. Neither
// the path nor the service origin is taken from a workflow.
const projectedCloudToolsToken = "/var/run/dagu-cloudtools/token"

func init() {
	registerResolver(secretref.ProviderCloudToolsOIDC, func([]string) Resolver { return &cloudtoolsOIDCResolver{} })
}

type cloudtoolsOIDCClient struct {
	origin    string
	tokenPath string
	transport http.RoundTripper
}

// CloudToolsRole is the public subset of the role discovery response.
type CloudToolsRole struct {
	ID                 string `json:"id"`
	Name               string `json:"name"`
	Description        string `json:"description"`
	MaxDurationSeconds int    `json:"maxDurationSeconds"`
}

func CloudToolsOIDCOrigin(raw string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || u.RawPath != "" || (u.Path != "" && u.Path != "/") {
		return "", errors.New("CloudTools OIDC requires an HTTPS service origin without a path, credentials, query or fragment")
	}
	return "https://" + u.Host, nil
}

func (c cloudtoolsOIDCClient) request(ctx context.Context, path string, payload any, dest any) error {
	origin, err := CloudToolsOIDCOrigin(c.origin)
	if err != nil {
		return err
	}
	method := http.MethodGet
	var body bytes.Buffer
	if payload != nil {
		method = http.MethodPost
		if err := json.NewEncoder(&body).Encode(payload); err != nil {
			return errors.New("could not encode CloudTools OIDC request")
		}
	}
	req, err := http.NewRequestWithContext(ctx, method, origin+path, &body)
	if err != nil {
		return errors.New("invalid CloudTools OIDC endpoint")
	}
	// Reopen the projected file for each request so kubelet rotations take effect.
	raw, err := os.ReadFile(c.tokenPath) //nolint:gosec // Fixed service account mount.
	if err != nil {
		return errors.New("CloudTools OIDC service account token is unavailable")
	}
	token := strings.TrimSpace(string(raw))
	if token == "" || strings.ContainsAny(token, " \t\r\n") {
		return errors.New("invalid CloudTools OIDC service account token")
	}
	return sendCloudtoolsRequest(req, token, c.transport, dest)
}

func ListCloudToolsRoles(ctx context.Context, origin string) ([]CloudToolsRole, error) {
	return (cloudtoolsOIDCClient{origin: origin, tokenPath: projectedCloudToolsToken}).roles(ctx)
}

func (c cloudtoolsOIDCClient) roles(ctx context.Context) ([]CloudToolsRole, error) {
	var out struct {
		Roles []CloudToolsRole `json:"roles"`
	}
	if err := c.request(ctx, "/api/sts/available-roles/", nil, &out); err != nil {
		return nil, err
	}
	if out.Roles == nil {
		return nil, errors.New("missing CloudTools roles")
	}
	for _, role := range out.Roles {
		if strings.TrimSpace(role.ID) == "" || role.MaxDurationSeconds <= 0 {
			return nil, errors.New("invalid CloudTools role")
		}
	}
	return out.Roles, nil
}

type cloudtoolsOIDCResolver struct {
	client *cloudtoolsOIDCClient // Test override only.
}

func (*cloudtoolsOIDCResolver) Name() string { return secretref.ProviderCloudToolsOIDC }
func (*cloudtoolsOIDCResolver) CheckCapability(secretref.Ref) CheckCapability {
	return CheckCapabilityRequiresValueRead
}
func (r *cloudtoolsOIDCResolver) CheckAccessibility(ctx context.Context, ref secretref.Ref) error {
	_, err := r.Resolve(ctx, ref)
	return err
}
func (r *cloudtoolsOIDCResolver) Resolve(ctx context.Context, ref secretref.Ref) (string, error) {
	values, err := r.ResolveBatch(ctx, []secretref.Ref{ref})
	if err != nil {
		return "", err
	}
	return values[0], nil
}

func oidcReference(ref secretref.Ref) (secretref.Ref, error) {
	if strings.TrimSpace(ref.Options["role"]) == "" {
		return ref, errors.New("CloudTools OIDC requires a role")
	}
	ref.Options = maps.Clone(ref.Options)
	delete(ref.Options, "role")
	_, err := parseCloudtoolsReference(ref)
	return ref, err
}

func (*cloudtoolsOIDCResolver) Validate(ref secretref.Ref) error {
	_, err := oidcReference(ref)
	return err
}

func (r *cloudtoolsOIDCResolver) ResolveBatch(ctx context.Context, refs []secretref.Ref) ([]string, error) {
	if len(refs) == 0 {
		return nil, nil
	}
	role := refs[0].Options["role"]
	normalized := make([]secretref.Ref, 0, len(refs))
	for _, ref := range refs {
		if ref.Options["role"] != role {
			return nil, errors.New("CloudTools OIDC cannot mix roles within a batch")
		}
		parsed, err := oidcReference(ref)
		if err != nil {
			return nil, err
		}
		normalized = append(normalized, parsed)
	}
	client := r.client
	if client == nil {
		item, err := managedSettings(nil, secretref.ProviderCloudToolsOIDC)
		if err != nil {
			return nil, err
		}
		if item == nil {
			return nil, errors.New("CloudTools OIDC is not configured")
		}
		client = &cloudtoolsOIDCClient{origin: item.Fields["url"], tokenPath: projectedCloudToolsToken}
	}
	return resolveCloudtoolsBatch(ctx, oidcSource{client, role}, normalized)
}

type oidcSource struct {
	client *cloudtoolsOIDCClient
	role   string
}

type oidcAccount struct {
	Account, Platform, Region, AccountID, Source, AssumedRole string
	Credentials                                               struct {
		AccessKeyID, SecretAccessKey, SessionToken, AccountID string
		Expiration                                            time.Time
	}
}

func (s oidcSource) assume(ctx context.Context, params map[string]any) ([]oidcAccount, error) {
	params["role"] = s.role
	var out struct {
		Grant       struct{ Role string }
		Credentials []oidcAccount
		Errors      []json.RawMessage
		Summary     struct{ Failed int }
	}
	if err := s.client.request(ctx, "/api/sts/assume-role-with-oidc/", params, &out); err != nil {
		return nil, err
	}
	if out.Grant.Role != s.role || len(out.Errors) != 0 || out.Summary.Failed != 0 {
		return nil, errors.New("CloudTools OIDC role mismatch or incomplete grant")
	}
	for _, row := range out.Credentials {
		c := row.Credentials
		if row.AssumedRole != s.role || strings.TrimSpace(row.Account) == "" || strings.TrimSpace(c.AccessKeyID) == "" || strings.TrimSpace(c.SecretAccessKey) == "" || strings.TrimSpace(c.SessionToken) == "" || !c.Expiration.After(time.Now()) {
			return nil, errors.New("CloudTools OIDC returned invalid temporary credentials")
		}
	}
	return out.Credentials, nil
}

func (row oidcAccount) fields() cloudtoolsCredentials {
	c := row.Credentials
	values := cloudtoolsCredentials{"name": row.Account, "platform": row.Platform, "region": row.Region, "source": row.Source,
		"ak": c.AccessKeyID, "sk": c.SecretAccessKey, "securityToken": c.SessionToken, "expiresAt": strconv.FormatInt(c.Expiration.UnixMilli(), 10)}
	if row.AccountID != "" {
		values["accountId"] = row.AccountID
	} else if c.AccountID != "" {
		values["accountId"] = c.AccountID
	}
	return values
}

func (s oidcSource) fetch(ctx context.Context, names []string) (map[string]cloudtoolsCredentials, error) {
	rows, err := s.assume(ctx, map[string]any{"names": names})
	if err != nil {
		return nil, err
	}
	if len(rows) != len(names) {
		return nil, errors.New("CloudTools OIDC account count mismatch")
	}
	result := make(map[string]cloudtoolsCredentials, len(rows))
	for _, row := range rows {
		if !slices.Contains(names, row.Account) || result[row.Account] != nil {
			return nil, errors.New("unexpected or duplicate CloudTools OIDC account")
		}
		result[row.Account] = row.fields()
	}
	return result, nil
}

func (s oidcSource) fetchTagged(ctx context.Context, sel cloudtoolsSelector) (cloudtoolsCredentials, error) {
	platforms, filter := sel.filter()
	rows, err := s.assume(ctx, map[string]any{"filter": filter})
	if err != nil {
		return nil, err
	}
	if len(rows) != 1 || !slices.Contains(platforms, rows[0].Platform) {
		return nil, errors.New("CloudTools OIDC tag must match one account on the requested platform")
	}
	if !rows[0].Credentials.Expiration.After(time.Now().Add(time.Duration(sel.ttl) * time.Second)) {
		return nil, fmt.Errorf("CloudTools OIDC credential lifetime does not exceed %d seconds", sel.ttl)
	}
	values := rows[0].fields()
	values["platform"] = sel.platform
	return values, nil
}
