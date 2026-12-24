// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package frontend

import (
	"context"
	"testing"

	"github.com/dagucloud/dagu/v2/internal/eventstore"
	"github.com/dagucloud/dagu/v2/internal/feishu"
	model "github.com/dagucloud/dagu/v2/internal/notification"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	delivery "github.com/dagucloud/dagu/v2/internal/service/notification"
	"github.com/stretchr/testify/require"
)

type approvalRoute = func(context.Context, feishu.Target, opssettings.FeishuSettings) (feishu.Scope, error)

// The legacy group is deliberately different. The fake wire only accepts
// oc_demo, so a fallback or an extra send cannot satisfy the fixture.
func setupChannelApproval(t *testing.T, platform string) approvalRoute {
	t.Helper()
	ctx := t.Context()
	srv := delivery.New(newNotificationStores(t, nil).Notification, nil)
	ch, err := srv.SaveChannel(ctx, &model.Channel{Name: "approval", Enabled: true, Type: model.ProviderType(platform),
		Feishu: &model.FeishuTarget{AppID: "cli_demo", TenantKey: "t_demo", Mode: "app", Format: "approval", RecipientType: "chat_id", RecipientID: "oc_demo"}}, "admin")
	require.NoError(t, err)
	waiting := []eventstore.EventType{eventstore.TypeDAGRunWaiting}
	_, err = srv.Save(ctx, &model.Settings{DAGName: "example", Enabled: true, Events: waiting, Subscriptions: []model.Subscription{
		{ChannelID: ch.ID, ApprovalStep: "gate", Enabled: true, Events: waiting},
	}}, "admin")
	require.NoError(t, err)
	return srv.ApprovalScope
}

func TestFeishuChannelApprovalLifecycle(t *testing.T) {
	for _, platform := range []string{"feishu", "lark"} {
		t.Run(platform, func(t *testing.T) { exerciseApproval(t, platform) })
	}
}
