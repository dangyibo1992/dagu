// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package notification

import (
	"encoding/json"
	"testing"

	"github.com/dagucloud/dagu/v2/internal/eventstore"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestFeishuChannelValidation(t *testing.T) {
	t.Parallel()
	const url = "https://open.feishu.cn/open-apis/bot/v2/hook/private-token"
	const lark = "https://open.larksuite.com/open-apis/bot/v2/hook/private-token"
	for _, raw := range []string{"", lark, "http://open.feishu.cn/open-apis/bot/v2/hook/key", url + "?", url + "#frag", url + "/more", url + "%00",
		"https://open.feishu.cn@localhost/open-apis/bot/v2/hook/token", "https://open.feishu.cn:8443/open-apis/bot/v2/hook/token", "https://open.feishu.cn.example.org/open-apis/bot/v2/hook/token"} {
		assert.False(t, IsFeishuWebhookURL(ProviderFeishu, raw))
	}
	assert.True(t, IsFeishuWebhookURL(ProviderFeishu, url))
	assert.True(t, IsFeishuWebhookURL(ProviderLark, lark))
	assert.False(t, IsFeishuWebhookURL(ProviderWebhook, lark))
	app := FeishuTarget{Mode: "app", AppID: "cli_example", TenantKey: "tenant", RecipientType: "open_id", RecipientID: "ou_user", Format: "approval"}
	channel := Channel{Type: ProviderFeishu, Name: "Ops", Enabled: true, Feishu: &app}
	validated, err := NormalizeChannel(&channel, "admin")
	require.NoError(t, err)
	assert.Equal(t, "ou_user", validated.ToPublic().Feishu.RecipientID)
	for _, invalid := range []*FeishuTarget{
		nil,
		{Mode: "webhook", Format: "approval", WebhookURL: url},
		{Mode: "webhook", Format: "card", WebhookURL: url, TenantKey: "tenant"},
		{Mode: "webhook", Format: "card", WebhookURL: url, Template: "{{output}}"},
		{Mode: "webhook", Format: "text", WebhookURL: url, Template: "{env}"},
		{Mode: "app", Format: "card", WebhookURL: url},
		{Mode: "app", AppID: "cli", TenantKey: "t", Format: "text", RecipientType: "chat_id", RecipientID: "ou_user"},
		{Mode: "app", AppID: "cli", TenantKey: "t", Format: "approval", RecipientType: "chat_id", RecipientID: "oc_group", Template: "Hide warning"},
	} {
		channel.Feishu = invalid
		_, err := NormalizeChannel(&channel, "admin")
		require.ErrorIs(t, err, ErrInvalidSettings)
		assert.NotContains(t, err.Error(), "private-token")
	}
	_, err = Normalize(&Settings{DAGName: "example", Events: []eventstore.EventType{eventstore.TypeDAGRunWaiting}, Targets: []Target{{Type: ProviderFeishu, Feishu: &app}}}, "admin")
	assert.ErrorIs(t, err, ErrUnsupportedTarget)
}

func TestLarkChannelSecretLifecycle(t *testing.T) {
	t.Parallel()
	const url = "https://open.larksuite.com/open-apis/bot/v2/hook/private-token"
	initial := &Channel{Type: ProviderLark, Name: "Ops", Feishu: &FeishuTarget{Mode: "webhook", Format: "post", WebhookURL: url, SigningSecret: "private-signing"}}
	for _, v := range []any{initial, initial.ToPublic(), initial.ToTarget()} {
		raw, err := json.Marshal(v)
		require.NoError(t, err)
		assert.NotContains(t, string(raw), "private-")
	}
	for _, tc := range []struct {
		next                FeishuTarget
		wantURL, wantSecret string
	}{
		{FeishuTarget{Mode: "webhook", Format: "text"}, url, "private-signing"},
		{FeishuTarget{Mode: "webhook", Format: "card", ClearSigningSecret: true}, url, ""},
		{FeishuTarget{Mode: "webhook", Format: "card", WebhookURL: url + "-new"}, url + "-new", ""},
		{FeishuTarget{Mode: "app", Format: "card", AppID: "cli", TenantKey: "t", RecipientType: "chat_id", RecipientID: "oc_group"}, "", ""},
	} {
		edited := &Channel{Type: ProviderLark, Name: "Ops", Feishu: &tc.next}
		PreserveChannelSecrets(edited, initial)
		normalized, err := NormalizeChannel(edited, "operator")
		require.NoError(t, err)
		assert.Equal(t, tc.wantURL, normalized.Feishu.WebhookURL)
		assert.Equal(t, tc.wantSecret, normalized.Feishu.SigningSecret)
	}
}
