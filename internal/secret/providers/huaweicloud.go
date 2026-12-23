// SPDX-License-Identifier: GPL-3.0-or-later
package providers

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/dagucloud/dagu/v2/internal/opssettings"
	secretref "github.com/dagucloud/dagu/v2/internal/secret/ref"
	"github.com/huaweicloud/huaweicloud-sdk-go-v3/core/auth/signer"
	"github.com/huaweicloud/huaweicloud-sdk-go-v3/core/request"
)

const huaweiProvider = "huaweicloud"

type huaweiResolver struct{ transport http.RoundTripper }

func init() {
	registerResolver(huaweiProvider, func([]string) Resolver { return huaweiResolver{} })
}
func (huaweiResolver) Name() string { return huaweiProvider }
func (huaweiResolver) Validate(ref secretref.Ref) error {
	if strings.TrimSpace(ref.Key) == "" || len(ref.Options) != 0 {
		return errors.New("huaweicloud requires an account name and no options")
	}
	return nil
}
func (huaweiResolver) CheckCapability(secretref.Ref) CheckCapability {
	return CheckCapabilityRequiresValueRead
}
func (r huaweiResolver) CheckAccessibility(ctx context.Context, ref secretref.Ref) error {
	_, err := r.Resolve(ctx, ref)
	return err
}
func (r huaweiResolver) Resolve(ctx context.Context, ref secretref.Ref) (string, error) {
	if err := r.Validate(ref); err != nil {
		return "", err
	}
	v, ok, err := opssettings.Lookup(huaweiProvider)
	if err != nil {
		return "", err
	}
	if !ok || v.Fields["name"] != ref.Key {
		return "", errors.New("Huawei Cloud account unavailable")
	}
	id, err := r.verify(ctx, v)
	if err != nil {
		return "", err
	}
	// One snapshot prevents mixed key pairs during rotation.
	data, err := json.Marshal(map[string]string{"ak": v.Secrets["ak"], "sk": v.Secrets["sk"], "accountId": id})
	return string(data), err
}

// verify derives the account ID from IAM. No endpoint or domain override from the DAG.
func (r huaweiResolver) verify(ctx context.Context, v opssettings.Item) (string, error) {
	const endpoint = "https://iam.myhuaweicloud.com"
	const path = "/v3/auth/domains"
	bad := errors.New("Huawei Cloud IAM could not verify the account and key pair")
	if v.Fields["name"] == "" || v.Secrets["ak"] == "" || v.Secrets["sk"] == "" {
		return "", bad
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint+path, nil)
	if err != nil {
		return "", bad
	}
	req.Header.Set("Content-Type", "application/json;charset=utf8")
	unsigned := request.NewHttpRequestBuilder().WithEndpoint(endpoint).WithMethod(req.Method).WithPath(path).Build()
	unsigned.AddHeaderParam("host", req.URL.Host)
	headers, err := signer.Sign(unsigned, v.Secrets["ak"], v.Secrets["sk"])
	if err != nil {
		return "", bad
	}
	for k, value := range headers {
		req.Header.Set(k, value)
	}
	client := http.Client{Transport: r.transport, Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, err := client.Do(req)
	if err != nil {
		return "", bad
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", bad
	}
	var result struct {
		Domains []struct {
			ID, Name string
			Enabled  *bool
		}
	}
	if json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&result) != nil || len(result.Domains) != 1 {
		return "", bad
	}
	domain := result.Domains[0]
	if domain.ID == "" || domain.Name != v.Fields["name"] || (domain.Enabled != nil && !*domain.Enabled) {
		return "", bad
	}
	return domain.ID, nil
}
