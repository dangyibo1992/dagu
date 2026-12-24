// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package store_test

import (
	"testing"

	"github.com/dagucloud/dagu/v2/internal/eventstore"
	"github.com/dagucloud/dagu/v2/internal/notification"
	"github.com/dagucloud/dagu/v2/internal/persis"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestNotificationFeishuChannelsRoundTrip(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	s, _, col := newMemoryNotificationStore(t, true)
	webhook := &notification.FeishuTarget{Mode: "webhook", Format: "card", WebhookURL: "https://open.feishu.cn/open-apis/bot/v2/hook/private-token", SigningSecret: "private-signing", Template: "DAG {workflow}"}
	app := &notification.FeishuTarget{Mode: "app", AppID: "cli_x", TenantKey: "tenant", RecipientType: "chat_id", RecipientID: "oc_group", Format: "approval"}
	for _, ch := range []*notification.Channel{
		{ID: "bot", Name: "Bot", Type: notification.ProviderFeishu, Enabled: true, Feishu: webhook},
		{ID: "app", Name: "App", Type: notification.ProviderLark, Enabled: true, Feishu: app},
	} {
		normalized, err := notification.NormalizeChannel(ch, "admin")
		require.NoError(t, err)
		require.NoError(t, s.SaveChannel(ctx, normalized))
		got, err := s.GetChannel(ctx, ch.ID)
		require.NoError(t, err)
		assert.Equal(t, normalized.Feishu, got.Feishu)
	}
	page, err := col.List(ctx, persis.ListQuery{Prefix: "channels/"})
	require.NoError(t, err)
	require.Len(t, page.Records, 2)
	for _, record := range page.Records {
		assert.NotContains(t, string(record.Data), "private-")
		assert.NotContains(t, string(record.Data), "open.feishu.cn")
	}
	settings, err := notification.Normalize(&notification.Settings{DAGName: "example", Enabled: true, Events: []eventstore.EventType{eventstore.TypeDAGRunWaiting}, Subscriptions: []notification.Subscription{{ChannelID: "app", Enabled: true, ApprovalStep: "charge"}}}, "operator")
	require.NoError(t, err)
	require.NoError(t, s.Save(ctx, settings))
	got, err := s.GetByDAGName(ctx, "example")
	require.NoError(t, err)
	require.Len(t, got.Subscriptions, 1)
	assert.Equal(t, "charge", notification.ToPublic(got).Subscriptions[0].ApprovalStep)
	withoutKey, _, _ := newMemoryNotificationStore(t, false)
	require.ErrorIs(t, withoutKey.SaveChannel(ctx, &notification.Channel{ID: "bot", Name: "Bot", Type: notification.ProviderFeishu, Enabled: true, Feishu: webhook}), notification.ErrSecretStoreMissing)
}
