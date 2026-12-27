// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api_test

import (
	"net/http"
	"testing"

	"github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestNotificationChannelLarkWriteOnlyFieldsAndProjectAccess(t *testing.T) {
	t.Parallel()
	server := setupWebhookTestServer(t, func(cfg *config.Config) { cfg.ProjectsEnabled = true })
	admin := getWebhookAdminToken(t, server)
	developer := createRuntimeProfileUserToken(t, server, admin, "developer-user", "developer1", api.UserRoleDeveloper)
	const path = "/api/v1/notification-channels"
	input := api.NotificationChannelInput{Name: "Lark alerts", Type: api.NotificationProviderTypeLark, Enabled: true,
		Feishu: &api.NotificationFeishuTargetInput{Mode: "webhook", Format: "post", WebhookUrl: new("https://open.larksuite.com/open-apis/bot/v2/hook/private-webhook"), SigningSecret: new("private-signing"), Template: new("{workflow} failed")}}
	server.Client().Post(path, input).WithBearerToken(developer).ExpectStatus(http.StatusForbidden).Send(t)
	created := server.Client().Post(path, input).WithBearerToken(admin).ExpectStatus(http.StatusCreated).Send(t)
	var channel api.NotificationChannel
	created.Unmarshal(t, &channel)
	require.NotNil(t, channel.Feishu)
	require.Equal(t, new(true), channel.Feishu.SigningConfigured)
	require.Equal(t, new(true), channel.Feishu.WebhookConfigured)
	detail := path + "/" + channel.Id
	input.Feishu.SigningSecret = nil
	input.Feishu.WebhookUrl = nil
	input.Feishu.Format = "text"
	edit := server.Client().Put(detail, input).WithBearerToken(admin).ExpectStatus(http.StatusOK).Send(t)
	assert.Contains(t, edit.Body, `"signingConfigured":true`)
	assert.Contains(t, edit.Body, `"webhookConfigured":true`)
	server.Client().Put(detail, input).WithBearerToken(developer).ExpectStatus(http.StatusForbidden).Send(t)
	for _, url := range []string{path, detail} {
		summary := server.Client().Get(url).WithBearerToken(developer).ExpectStatus(http.StatusOK).Send(t)
		assert.Contains(t, summary.Body, `"mode":"webhook"`)
		assert.NotContains(t, summary.Body, "template")
		assert.NotContains(t, summary.Body, "signingConfigured")
		assert.NotContains(t, summary.Body, "private-")
	}
	input.Feishu.WebhookUrl = new("https://open.feishu.cn/open-apis/bot/v2/hook/private-webhook")
	invalid := server.Client().Put(detail, input).WithBearerToken(admin).ExpectStatus(http.StatusBadRequest).Send(t)
	for _, body := range []string{created.Body, edit.Body, invalid.Body} {
		assert.NotContains(t, body, "private-")
		assert.NotContains(t, body, "open.larksuite.com")
	}
}
