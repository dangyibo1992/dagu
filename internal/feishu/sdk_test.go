// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package feishu

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"

	larkcore "github.com/larksuite/oapi-sdk-go/v3/core"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// fakeFeishu answers the SDK's HTTP calls the way Feishu would, and keeps
// what went out so a test can see what was asked.
type fakeFeishu struct {
	status int
	body   string
	err    error

	requests []*http.Request
	bodies   []map[string]string
}

func (f *fakeFeishu) Do(req *http.Request) (*http.Response, error) {
	f.requests = append(f.requests, req)
	var body []byte
	if req.Body != nil {
		body, _ = io.ReadAll(req.Body)
	}
	var fields map[string]string
	_ = json.Unmarshal(body, &fields)
	f.bodies = append(f.bodies, fields)
	if f.err != nil {
		return nil, f.err
	}
	return &http.Response{
		StatusCode: f.status,
		Body:       io.NopCloser(strings.NewReader(f.body)),
		Header:     http.Header{"Content-Type": []string{"application/json"}},
	}, nil
}

var _ larkcore.HttpClient = (*fakeFeishu)(nil)

// The connection test asks Feishu for a token with the given credentials
// at the official endpoint and sends nothing else. Its error never carries
// the secret, the token, or Feishu's own words.
func TestProbeChecksCredentialsWithoutSending(t *testing.T) {
	ok := &fakeFeishu{status: 200, body: `{"code":0,"expire":7200,"tenant_access_token":"t-secret-token"}`}
	require.NoError(t, ProbeWith(context.Background(), "cli-a", "topsecret", DomainFeishu, ok))

	require.Len(t, ok.requests, 1)
	assert.Equal(t, "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal", ok.requests[0].URL.String())
	assert.Equal(t, map[string]string{"app_id": "cli-a", "app_secret": "topsecret"}, ok.bodies[0])

	lark := &fakeFeishu{status: 200, body: `{"code":0,"expire":7200,"tenant_access_token":"t-lark"}`}
	require.NoError(t, ProbeWith(context.Background(), "cli-a", "topsecret", DomainLark, lark))
	assert.True(t, strings.HasPrefix(lark.requests[0].URL.String(), "https://open.larksuite.com/"))

	for name, feishu := range map[string]*fakeFeishu{
		"rejected":    {status: 200, body: `{"code":10003,"msg":"invalid app_secret topsecret"}`},
		"no token":    {status: 200, body: `{"code":0,"tenant_access_token":""}`},
		"garbled":     {status: 200, body: `<html>`},
		"unreachable": {err: errors.New("dial tcp: lookup topsecret")},
	} {
		err := ProbeWith(context.Background(), "cli-a", "topsecret", DomainFeishu, feishu)
		require.Error(t, err, name)
		assert.NotContains(t, err.Error(), "topsecret", name)
		assert.NotContains(t, err.Error(), "t-secret-token", name)
		assert.NotContains(t, err.Error(), "invalid app_secret", name)
	}
	assert.Contains(t, ProbeWith(context.Background(), "cli-a", "topsecret", DomainFeishu, &fakeFeishu{status: 200, body: `{"code":10003}`}).Error(), "rejected")

	err := ProbeWith(context.Background(), "cli-a", "topsecret", Domain("https://evil.example"), nil)
	require.Error(t, err)
	assert.NotContains(t, err.Error(), "topsecret")
}

func TestOperatorEmail(t *testing.T) {
	for _, tc := range []struct{ user, want string }{
		{`{"open_id":"ou_one","enterprise_email":"work@example.org","email":"personal@example.org"}`, "work@example.org"},
		{`{"open_id":"ou_one","email":"mail@example.org"}`, "mail@example.org"},
		{`{"open_id":"ou_one"}`, ""},
		{`{"open_id":"ou_other","email":"mail@example.org"}`, ""},
		{`{"open_id":"ou_one","email":"mail@example.org","status":{"is_resigned":true}}`, ""},
	} {
		fake := &fakeFeishu{status: 200, body: `{"code":0,"expire":7200,"tenant_access_token":"sample","data":{"user":` + tc.user + `}}`}
		got, err := operatorEmail(t.Context(), "cli_directory", "secret", DomainFeishu, "ou_one", fake)
		require.Equal(t, tc.want, got)
		require.Equal(t, tc.want == "", err != nil)
		req := fake.requests[len(fake.requests)-1]
		require.Equal(t, "/open-apis/contact/v3/users/ou_one", req.URL.Path)
		require.Equal(t, "open_id", req.URL.Query().Get("user_id_type"))
	}
	denied := &fakeFeishu{status: 403, body: `{"msg":"secret"}`}
	_, err := operatorEmail(t.Context(), "cli_directory", "secret", DomainFeishu, "ou_one", denied)
	require.Error(t, err)
	require.NotContains(t, err.Error(), "secret")
}

func TestFeishuBoundCardKeepsDeliveryID(t *testing.T) {
	fake := &fakeFeishu{status: 200, body: `{"code":0,"tenant_access_token":"fake","expire":7200,"data":{"message_id":"om_fake"}}`}
	client := &SDKMessages{client: newSDKClient("cli_retry_fixture", "demo", DomainLark, fake)}
	for _, ref := range []string{"first", "first", "next"} {
		id, err := client.SendBoundCard(t.Context(), Scope{OpenID: "ou_user"}, ref, `{"elements":[]}`)
		require.NoError(t, err)
		require.Equal(t, "om_fake", id)
		body := fake.bodies[len(fake.bodies)-1]
		require.Equal(t, ref, body["uuid"])
		require.Equal(t, "ou_user", body["receive_id"])
	}
}
