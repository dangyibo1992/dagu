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

	"github.com/dagucloud/dagu/v2/internal/eventstore"
	model "github.com/dagucloud/dagu/v2/internal/notification"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	"github.com/dagucloud/dagu/v2/internal/service/chatbridge"
	"github.com/stretchr/testify/require"
)

func TestFeishuChannelDelivery(t *testing.T) {
	for _, tc := range []struct {
		provider                                           model.ProviderType
		host, mode, recipientType, recipient, format, kind string
	}{
		{model.ProviderFeishu, "open.feishu.cn", "webhook", "", "", "text", "text"},
		{model.ProviderLark, "open.larksuite.com", "webhook", "", "", "post", "post"},
		{model.ProviderFeishu, "open.feishu.cn", "webhook", "", "", "card", "interactive"},
		{model.ProviderLark, "open.larksuite.com", "app", "chat_id", "oc_ops", "text", "text"},
		{model.ProviderFeishu, "open.feishu.cn", "app", "open_id", "ou_person", "post", "post"},
		{model.ProviderFeishu, "open.feishu.cn", "app", "email", "demo@example.org", "card", "interactive"},
		{model.ProviderLark, "open.larksuite.com", "app", "open_id", "ou_person", "card", "interactive"},
	} {
		t.Run(string(tc.provider)+"/"+tc.mode+"/"+tc.format, func(t *testing.T) {
			ctx := t.Context()
			event := feishuFailure()
			deliveries := 0
			s := newFeishuTestService(func(req *http.Request) (*http.Response, error) {
				require.Equal(t, tc.host, req.URL.Host)
				require.Equal(t, "https", req.URL.Scheme)
				if strings.HasSuffix(req.URL.Path, "/tenant_access_token/internal") {
					return feishuResponse(200, `{"code":0,"tenant_access_token":"fake-access","expire":7200}`), nil
				}
				deliveries++
				raw, err := io.ReadAll(req.Body)
				require.NoError(t, err)
				t.Logf("HTTP body %d bytes", len(raw))
				require.Less(t, len(raw), 2*1024)
				require.Contains(t, string(raw), "Huawei-ER")
				require.Contains(t, string(raw), "https://dagu.example/dag-runs/Huawei-ER/run-1")
				require.Contains(t, string(raw), "2023-11-14T22:13:20Z")
				require.Contains(t, string(raw), string(event.Type))
				require.NotContains(t, string(raw), "PRIVATE OUTPUT")
				require.NotContains(t, string(raw), "fixture-secret")
				require.NotContains(t, string(raw), "button")
				var data map[string]any
				require.NoError(t, json.Unmarshal(raw, &data))
				require.Equal(t, tc.kind, data["msg_type"])
				if tc.mode == "app" {
					require.Equal(t, "/open-apis/im/v1/messages", req.URL.Path)
					require.Equal(t, tc.recipientType, req.URL.Query().Get("receive_id_type"))
					require.Equal(t, tc.recipient, data["receive_id"])
					require.Equal(t, "Bearer fake-access", req.Header.Get("Authorization"))
					require.True(t, json.Valid([]byte(data["content"].(string))))
					return feishuResponse(200, `{"code":0,"data":{"message_id":"sent"}}`), nil
				}
				require.Equal(t, "/open-apis/bot/v2/hook/fixture", req.URL.Path)
				require.Contains(t, data, "sign")
				if tc.kind == "interactive" {
					require.Contains(t, data, "card")
				} else {
					require.Contains(t, data, "content")
				}
				return feishuResponse(200, `{"code":0}`), nil
			})
			settings := opssettings.FeishuSettings{Platform: string(tc.provider), AppID: "cli_" + tc.format, TenantKey: "tenant", AppSecret: "fixture-secret"}
			s.feishu.settings = func() (opssettings.FeishuSettings, error) { return settings, nil }
			cfg := &model.FeishuTarget{Mode: tc.mode, Format: tc.format, Template: "Alert {workflow} {run} {event} {time} {url}"}
			if tc.mode == "app" {
				// New channels inherit the configured application at save time.
				cfg.RecipientType = tc.recipientType
				cfg.RecipientID = tc.recipient
			} else {
				cfg.SigningSecret = "fixture-secret"
				cfg.WebhookURL = "https://" + tc.host + "/open-apis/bot/v2/hook/fixture"
			}
			channel, err := s.SaveChannel(ctx, &model.Channel{Name: "CloudOps", Type: tc.provider, Enabled: true, Feishu: cfg}, "admin")
			require.NoError(t, err)
			require.Empty(t, s.NotificationDestinationsForEvent(event))
			require.Zero(t, deliveries)
			_, err = s.Save(ctx, &model.Settings{DAGName: event.DAGFile, Enabled: true, Events: []eventstore.EventType{event.Type}, Subscriptions: []model.Subscription{{ChannelID: channel.ID, Enabled: true}}}, "admin")
			require.NoError(t, err)
			dest := s.NotificationDestinationsForEvent(event)
			require.Len(t, dest, 1)
			require.Zero(t, deliveries)
			batch := chatbridge.NotificationBatch{Events: []chatbridge.NotificationEvent{event}}
			require.True(t, s.FlushNotificationBatch(ctx, dest[0], batch, false))
			require.Equal(t, 1, deliveries)
			event.Type = eventstore.TypeDAGRunAborted
			require.Empty(t, s.NotificationDestinationsForEvent(event))
			channel.Enabled = false
			_, err = s.SaveChannel(ctx, channel, "admin")
			require.NoError(t, err)
			require.True(t, s.FlushNotificationBatch(ctx, dest[0], batch, false))
			require.Equal(t, 1, deliveries)
		})
	}
}

func TestLarkApprovalChannelTest(t *testing.T) {
	ctx := t.Context()
	app := opssettings.FeishuSettings{AppID: "cli_rotation", TenantKey: "tenant", AppSecret: "fixture-original", Platform: "lark"}
	var disabled bool
	var sent, attempts int
	var result string
	s := newFeishuTestService(func(req *http.Request) (*http.Response, error) {
		require.Equal(t, "open.larksuite.com", req.URL.Host)
		raw, err := io.ReadAll(req.Body)
		require.NoError(t, err)
		if strings.HasSuffix(req.URL.Path, "/tenant_access_token/internal") {
			require.Contains(t, string(raw), app.AppSecret)
			return feishuResponse(200, `{"code":0,"tenant_access_token":"fake-access","expire":7200}`), nil
		}
		attempts++
		require.Contains(t, string(raw), "Dagu test notification")
		require.NotContains(t, string(raw), "button")
		require.NotContains(t, string(raw), "reference")
		require.NotContains(t, string(raw), "channel-test")
		if attempts == 1 {
			return feishuResponse(200, `{"code":99991400}`), nil
		}
		if result != "" {
			return feishuResponse(200, result), nil
		}
		sent++
		return feishuResponse(200, `{"code":0,"data":{"message_id":"fixture"}}`), nil
	})
	s.feishu.settings = func() (opssettings.FeishuSettings, error) {
		if disabled {
			return app, errors.New("disabled")
		}
		return app, nil
	}
	channel, err := s.SaveChannel(ctx, &model.Channel{Name: "Approvers", Type: model.ProviderLark, Enabled: true, Feishu: &model.FeishuTarget{Mode: "app", Format: "approval", RecipientType: "chat_id", RecipientID: "oc_approve", AppID: app.AppID, TenantKey: app.TenantKey}}, "admin")
	require.NoError(t, err)
	require.NoError(t, s.sendFeishu(ctx, channel.ToTarget(), []chatbridge.NotificationEvent{feishuFailure()}))
	require.Zero(t, attempts)
	test := func(ok bool) {
		results, err := s.SendChannelTest(ctx, channel.ID)
		require.NoError(t, err)
		require.Len(t, results, 1)
		require.Equal(t, ok, results[0].Delivered)
		require.NotContains(t, results[0].Error, "fixture")
	}
	test(true)
	require.Equal(t, 2, attempts)
	app.TenantKey = "wrong"
	test(false)
	app.TenantKey = "tenant"
	app.Platform = "feishu"
	test(false)
	app.Platform = "lark"
	app.AppID = "cli_other"
	test(false)
	app.AppID = "cli_rotation"
	disabled = true
	test(false)
	require.Equal(t, 2, attempts)
	disabled = false
	app.AppSecret = "fixture-rotated"
	test(true)
	result = `{"code":10003,"msg":"fixture-rotated"}`
	test(false)
	require.Equal(t, 4, attempts)
	require.Equal(t, 2, sent)
}

func TestFeishuHTTPStatus(t *testing.T) {
	s := newFeishuTestService(func(req *http.Request) (*http.Response, error) {
		if strings.HasSuffix(req.URL.Path, "/tenant_access_token/internal") {
			return feishuResponse(200, `{"code":0,"tenant_access_token":"fake-access","expire":7200}`), nil
		}
		return feishuResponse(403, `{"code":0,"data":{"message_id":"spurious"}}`), nil
	})
	s.feishu.settings = func() (opssettings.FeishuSettings, error) {
		return opssettings.FeishuSettings{AppID: "cli_status", AppSecret: "fixture-secret", TenantKey: "tenant"}, nil
	}
	target := model.Target{Type: model.ProviderFeishu, Feishu: &model.FeishuTarget{Mode: "app", Format: "text", RecipientType: "chat_id", RecipientID: "oc_ops", AppID: "cli_status", TenantKey: "tenant"}}
	require.Error(t, s.sendFeishu(t.Context(), target, []chatbridge.NotificationEvent{feishuFailure()}))
}

func TestFeishuPartialBatch(t *testing.T) {
	ctx := t.Context()
	attempts := 0
	s := newFeishuTestService(func(req *http.Request) (*http.Response, error) {
		attempts++
		if attempts == 2 {
			return feishuResponse(200, `{"code":19021}`), nil
		}
		return feishuResponse(200, `{"code":0}`), nil
	})
	channel, err := s.SaveChannel(ctx, &model.Channel{Name: "Alerts", Type: model.ProviderFeishu, Enabled: true, Feishu: &model.FeishuTarget{Mode: "webhook", Format: "text", WebhookURL: feishuTestEndpoint}}, "admin")
	require.NoError(t, err)
	first, second := feishuFailure(), feishuFailure()
	second.Key = "next-event"
	second.Status.DAGRunID = "run-2"
	_, err = s.Save(ctx, &model.Settings{DAGName: first.DAGFile, Enabled: true, Events: []eventstore.EventType{first.Type}, Subscriptions: []model.Subscription{{ChannelID: channel.ID, Enabled: true}}}, "admin")
	require.NoError(t, err)
	destinations := s.NotificationDestinationsForEvent(first)
	require.Len(t, destinations, 1)
	var done []string
	record := func(event chatbridge.NotificationEvent) { done = append(done, event.Key) }
	require.False(t, s.FlushNotificationBatchWithProgress(ctx, destinations[0], chatbridge.NotificationBatch{Events: []chatbridge.NotificationEvent{first, second}}, false, record))
	require.Equal(t, []string{first.Key}, done)
	require.Equal(t, 2, attempts)
	require.True(t, s.FlushNotificationBatchWithProgress(ctx, destinations[0], chatbridge.NotificationBatch{Events: []chatbridge.NotificationEvent{second}}, false, record))
	require.Equal(t, []string{first.Key, second.Key}, done)
	require.Equal(t, 3, attempts)
}
