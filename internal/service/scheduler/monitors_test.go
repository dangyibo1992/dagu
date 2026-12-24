// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package scheduler

import (
	"context"
	"io"
	"maps"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/cmn/crypto"
	"github.com/dagucloud/dagu/v2/internal/eventstore"
	"github.com/dagucloud/dagu/v2/internal/ir"
	notificationmodel "github.com/dagucloud/dagu/v2/internal/notification"
	"github.com/dagucloud/dagu/v2/internal/persis"
	persisfile "github.com/dagucloud/dagu/v2/internal/persis/file"
	runfile "github.com/dagucloud/dagu/v2/internal/persis/file/dagrun"
	"github.com/dagucloud/dagu/v2/internal/service/chatbridge"
	notificationservice "github.com/dagucloud/dagu/v2/internal/service/notification"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type notificationRoundTripFunc func(*http.Request) (*http.Response, error)

func (fn notificationRoundTripFunc) RoundTrip(req *http.Request) (*http.Response, error) {
	return fn(req)
}

func TestNotificationServiceUsesConfiguredPublicURL(t *testing.T) {
	t.Parallel()

	type receivedRequest struct {
		body string
		err  error
	}
	received := make(chan receivedRequest, 1)
	httpClient := &http.Client{Transport: notificationRoundTripFunc(func(req *http.Request) (*http.Response, error) {
		body, err := io.ReadAll(req.Body)
		received <- receivedRequest{body: string(body), err: err}
		return &http.Response{
			StatusCode: http.StatusAccepted,
			Header:     make(http.Header),
			Body:       io.NopCloser(strings.NewReader("")),
			Request:    req,
		}, nil
	})}

	cfg := &config.Config{
		Paths:  config.PathsConfig{DataDir: t.TempDir()},
		Server: config.Server{PublicURL: "https://dagu.example.com/workflows"},
	}
	store := newNotificationTestStore(t, cfg)

	settings, err := notificationmodel.Normalize(&notificationmodel.Settings{
		DAGName: "daily-report",
		Enabled: true,
		Events:  []eventstore.EventType{eventstore.TypeDAGRunFailed},
		Targets: []notificationmodel.Target{{
			ID:      "webhook-1",
			Type:    notificationmodel.ProviderWebhook,
			Enabled: true,
			Webhook: &notificationmodel.WebhookTarget{
				URL:             "https://93.184.216.34/webhook",
				MessageTemplate: "{{run.url}}",
			},
		}},
	}, "tester")
	require.NoError(t, err)
	require.NoError(t, store.Save(context.Background(), settings))

	service := newNotificationService(
		cfg,
		store,
		nil,
		nil,
		notificationservice.WithHTTPClient(httpClient),
	)
	results, err := service.SendTest(
		context.Background(),
		"daily-report",
		"webhook-1",
		eventstore.TypeDAGRunFailed,
	)
	require.NoError(t, err)
	require.Len(t, results, 1)
	assert.True(t, results[0].Delivered)
	request := <-received
	require.NoError(t, request.err)
	assert.Contains(t, request.body, `"message":"https://dagu.example.com/workflows/dag-runs/daily-report/notification-test"`)
}

// Command channels need the server's DAG write and run permissions, and
// their commands never see Dagu's own credentials.
func TestNotificationServiceCommandChannels(t *testing.T) {
	t.Parallel()
	if runtime.GOOS == "windows" {
		t.Skip("POSIX shell syntax")
	}

	allowed := map[config.Permission]bool{
		config.PermissionWriteDAGs: true,
		config.PermissionRunDAGs:   true,
	}
	outPath := filepath.Join(t.TempDir(), "env.txt")
	cfg := &config.Config{
		Paths:  config.PathsConfig{DataDir: t.TempDir()},
		Server: config.Server{Permissions: allowed},
		Core: config.Core{BaseEnv: config.NewBaseEnv([]string{
			"PATH=" + os.Getenv("PATH"),
			"DAGU_AUTH_BASIC_PASSWORD=secret",
		})},
	}
	service := newNotificationService(cfg, newNotificationTestStore(t, cfg), nil, nil)
	channel, err := service.SaveChannel(context.Background(), &notificationmodel.Channel{
		Name:    "env",
		Type:    notificationmodel.ProviderCommand,
		Enabled: true,
		Command: &notificationmodel.CommandTarget{Command: "env > " + outPath},
	}, "tester")
	require.NoError(t, err)

	results, err := service.SendChannelTest(context.Background(), channel.ID)
	require.NoError(t, err)
	require.Len(t, results, 1)
	require.True(t, results[0].Delivered, results[0].Error)
	body, err := os.ReadFile(outPath)
	require.NoError(t, err)
	assert.Contains(t, string(body), "DAG_NAME=")
	assert.NotContains(t, string(body), "DAGU_AUTH_BASIC_PASSWORD")

	for _, permission := range []config.Permission{config.PermissionWriteDAGs, config.PermissionRunDAGs} {
		denied := maps.Clone(allowed)
		denied[permission] = false
		cfg := &config.Config{Server: config.Server{Permissions: denied}}
		assert.False(t, newNotificationService(cfg, nil, nil, nil).CommandChannelsEnabled(), permission)
	}
}

func newNotificationTestStore(t *testing.T, cfg *config.Config) notificationmodel.Store {
	t.Helper()

	key, err := crypto.ResolveKey(cfg.Paths.DataDir)
	require.NoError(t, err)
	encryptor, err := crypto.NewEncryptor(key)
	require.NoError(t, err)
	backend := persisfile.NewBackend(cfg.Paths)
	store, err := persisfile.NewNotificationStore(
		backend.Collection(persis.CollectionNotifications),
		backend.Collection(persis.CollectionNotificationChannels),
		encryptor,
	)
	require.NoError(t, err)
	return store
}

func TestSchedulerFeishuWorkflowCard(t *testing.T) {
	ctx := t.Context()
	cfg := &config.Config{Paths: config.PathsConfig{DataDir: t.TempDir()}, Server: config.Server{PublicURL: "https://dagu.example.com"}}
	store := newNotificationTestStore(t, cfg)
	runs := persis.NewDAGRunRepository(runfile.NewStore(t.TempDir()), nil, persis.DAGRunRepositoryOptions{})
	dag := &ir.DAG{Name: "report", Notifications: []ir.CardNotification{{Channel: "Feishu", Event: "waiting", Template: ir.CardTemplate{Title: "补购待审批", Color: "orange", Button: "前往审批"}}}}
	attempt, err := runs.CreateAttempt(ctx, dag, time.Now(), "run1", persis.DAGRunCreateAttemptOptions{})
	require.NoError(t, err)
	st := ir.DAGRunStatus{Name: dag.Name, DAGRunID: "run1", AttemptID: attempt.ID(), Status: ir.Waiting}
	require.NoError(t, attempt.Open(ctx))
	require.NoError(t, attempt.Write(ctx, st))
	require.NoError(t, attempt.Close(ctx))
	ch := &notificationmodel.Channel{ID: "bot", Name: "Feishu", Type: notificationmodel.ProviderFeishu, Enabled: true, Feishu: &notificationmodel.FeishuTarget{Mode: "webhook", Format: "card", WebhookURL: "https://open.feishu.cn/open-apis/bot/v2/hook/fixture"}}
	require.NoError(t, store.SaveChannel(ctx, ch))
	events := []eventstore.EventType{eventstore.TypeDAGRunWaiting}
	require.NoError(t, store.Save(ctx, &notificationmodel.Settings{DAGName: dag.Name, Enabled: true, Events: events, Subscriptions: []notificationmodel.Subscription{{ID: "notify", Enabled: true, ChannelID: ch.ID, Events: events}}}))
	var payload string
	client := &http.Client{Transport: notificationRoundTripFunc(func(req *http.Request) (*http.Response, error) {
		b, err := io.ReadAll(req.Body)
		payload = string(b)
		return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(`{"code":0}`))}, err
	})}
	svc := newNotificationService(cfg, store, nil, runs, notificationservice.WithHTTPClient(client))
	event := chatbridge.NotificationEvent{Type: events[0], Status: &st, DAGFile: dag.Name, ObservedAt: time.Now()}
	dest := svc.NotificationDestinationsForEvent(event)
	require.Len(t, dest, 1)
	require.True(t, svc.FlushNotificationBatch(ctx, dest[0], chatbridge.NotificationBatch{Events: []chatbridge.NotificationEvent{event}}, false))
	require.Contains(t, payload, "补购待审批")
	require.Contains(t, payload, "https://dagu.example.com/dag-runs/report/run1")
}
