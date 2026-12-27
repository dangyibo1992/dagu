// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package notification

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/eventstore"
	"github.com/dagucloud/dagu/v2/internal/ir"
	model "github.com/dagucloud/dagu/v2/internal/notification"
	"github.com/dagucloud/dagu/v2/internal/service/chatbridge"
	"github.com/stretchr/testify/require"
)

const feishuTestEndpoint = "https://open.feishu.cn/open-apis/bot/v2/hook/token-private"

func newFeishuTestService(rt roundTripFunc) *Service {
	s := New(newMemoryStore(), nil, WithHTTPClient(&http.Client{Transport: rt}), WithPublicURL("https://dagu.example"), WithDeliveryRetry(DeliveryRetryConfig{MaxAttempts: 2}))
	s.feishu = &feishuDelivery{now: func() time.Time { return time.Unix(1700000000, 0) }}
	return s
}

func feishuResponse(status int, body string) *http.Response {
	return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body)), Header: http.Header{"Content-Type": {"application/json"}}}
}

func feishuFailure() chatbridge.NotificationEvent {
	return chatbridge.NotificationEvent{
		Key: "fixture-event", Type: eventstore.TypeDAGRunFailed, DAGFile: "Huawei-ER",
		Status:     &ir.DAGRunStatus{Name: "Huawei-ER", DAGRunID: "run-1", AttemptID: "attempt-1", Status: ir.Failed, Error: "PRIVATE OUTPUT"},
		ObservedAt: time.Unix(1700000000, 0),
	}
}

func TestFeishuBotResponses(t *testing.T) {
	for _, tc := range []struct {
		name     string
		status   int
		body     string
		attempts int
		success  bool
	}{
		{"normal", 200, `{"code":0}`, 1, true},
		{"legacy", 200, `{"StatusCode":0}`, 1, true},
		{"body error", 200, `{"code":19021,"msg":"bad fixture-secret"}`, 1, false},
		{"conflicting", 200, `{"code":0,"StatusCode":1}`, 1, false},
		{"empty", 200, `{}`, 1, false},
		{"malformed", 200, `{"code":0} trailing`, 1, false},
		{"redirect", 307, "", 1, false},
		{"sensitive URL", 0, "", 1, false},
		{"body limit", 200, `{"code":99991400}`, 2, true},
		{"throttle", 429, "", 2, true},
		{"server error", 500, "token-private", 1, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			attempts := 0
			s := newFeishuTestService(func(req *http.Request) (*http.Response, error) {
				attempts++
				require.Equal(t, feishuTestEndpoint, req.URL.String())
				require.Equal(t, "POST", req.Method)
				var fields map[string]any
				require.NoError(t, json.NewDecoder(req.Body).Decode(&fields))
				require.Equal(t, "1700000000", fields["timestamp"])
				require.Equal(t, "eSSBpPPdWfBl7avPl9BWSBfQOnLGZ91Xn8G5oZis0sc=", fields["sign"])
				if attempts == 2 {
					return feishuResponse(200, `{"code":0}`), nil
				}
				if tc.status == 0 {
					return nil, errors.New("fixture-secret " + feishuTestEndpoint)
				}
				resp := feishuResponse(tc.status, tc.body)
				if tc.status == 307 {
					resp.Header.Set("Location", "https://example.org/")
				}
				return resp, nil
			})
			cfg := &model.FeishuTarget{Mode: "webhook", Format: "text", WebhookURL: feishuTestEndpoint, SigningSecret: "fixture-secret"}
			err := s.sendFeishu(t.Context(), model.Target{Type: model.ProviderFeishu, Feishu: cfg}, []chatbridge.NotificationEvent{feishuFailure()})
			require.Equal(t, tc.attempts, attempts)
			if tc.success {
				require.NoError(t, err)
				return
			}
			require.Error(t, err)
			require.NotContains(t, err.Error(), "token-private")
			require.NotContains(t, err.Error(), "fixture-secret")
		})
	}
}

func TestFeishuBotLimits(t *testing.T) {
	s := newFeishuTestService(func(*http.Request) (*http.Response, error) {
		t.Fatal("unsafe target reached transport")
		return nil, nil
	})
	cfg := &model.FeishuTarget{Mode: "webhook", Format: "text"}
	send := func() error {
		return s.sendFeishu(t.Context(), model.Target{Type: model.ProviderFeishu, Feishu: cfg}, []chatbridge.NotificationEvent{feishuFailure()})
	}
	for _, endpoint := range []string{"https://127.0.0.1/", "https://open.feishu.cn.evil.example/api", "https://open.larksuite.com/open-apis/bot/v2/hook/key", feishuTestEndpoint + "?url=123"} {
		cfg.WebhookURL = endpoint
		require.Error(t, send())
	}
	cfg.WebhookURL = feishuTestEndpoint
	cfg.Format = "approval"
	require.Error(t, send())
	cfg.Format = "post"
	cfg.Template = strings.Repeat("{workflow}", 3100)
	require.Error(t, send())
}

func TestFeishuSafeProjection(t *testing.T) {
	event := feishuFailure()
	cfg := model.FeishuTarget{Format: "card", Template: "<at user_id=\"all\">all</at> {workflow} {url}"}
	msg, err := renderFeishu(cfg, event, runLinks{publicURL: "https://user:private@example.org"}, false)
	require.NoError(t, err)
	require.NotContains(t, string(msg.content), "private")
	require.NotContains(t, string(msg.content), "PRIVATE OUTPUT")
	require.NotContains(t, string(msg.content), `\u003cat`)
	require.NotContains(t, string(msg.content), "button")
	require.Contains(t, string(msg.content), "Huawei-ER")
}

func TestFeishuPeerAddress(t *testing.T) {
	for _, peer := range []string{"127.0.0.1:443", "10.0.0.1:443", "[::1]:443", "[::ffff:192.168.1.1]:443", "169.254.169.254:443", "invalid"} {
		require.Error(t, checkFeishuPeer(t.Context(), "tcp", peer, nil))
	}
	require.NoError(t, checkFeishuPeer(t.Context(), "tcp", "8.8.8.8:443", nil))
}
