// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package notification

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/dagucloud/dagu/v2/internal/feishu"
	notificationmodel "github.com/dagucloud/dagu/v2/internal/notification"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	"github.com/dagucloud/dagu/v2/internal/service/chatbridge"
)

type feishuDelivery struct {
	settings func() (opssettings.FeishuSettings, error)
	now      func() time.Time
}

func (s *Service) feishuSettings() (opssettings.FeishuSettings, error) {
	if s.feishu != nil && s.feishu.settings != nil {
		return s.feishu.settings()
	}
	return opssettings.LoadFeishu()
}

// Informational delivery never creates an actionable card. Only the approval
// monitor can issue a reference for a specific wait.
func (s *Service) sendFeishu(ctx context.Context, target notificationmodel.Target, events []chatbridge.NotificationEvent) error {
	cfg := target.Feishu
	if cfg == nil || (target.Type != notificationmodel.ProviderFeishu && target.Type != notificationmodel.ProviderLark) {
		return notificationmodel.ErrUnsupportedTarget
	}
	test := isFeishuTest(ctx)
	if cfg.Format == "approval" {
		if cfg.Mode != "app" {
			return safeErrorf("approval requires an application")
		}
		if !test {
			return nil
		}
	}
	now := time.Now
	if s.feishu != nil && s.feishu.now != nil {
		now = s.feishu.now
	}
	for _, event := range events {
		rendered, err := s.renderChannelMessage(ctx, target, event, test)
		if err != nil {
			return err
		}
		if rendered.skip {
			continue
		}
		err = s.withRetry(ctx, func() error {
			if err := ctx.Err(); err != nil {
				return err
			}
			switch cfg.Mode {
			case "app":
				return s.sendFeishuApp(ctx, target.Type, *cfg, rendered)
			case "webhook":
				return s.sendFeishuBot(ctx, target.Type, *cfg, rendered, now())
			default:
				return safeErrorf("unsupported Feishu channel mode")
			}
		})
		if err != nil {
			return err
		}
	}
	return nil
}

type feishuMessage struct {
	skip    bool
	kind    string
	content json.RawMessage
}

// Render from an explicit projection. Other notification templates allow
// fields such as error text which may contain command output.
func renderFeishu(cfg notificationmodel.FeishuTarget, event chatbridge.NotificationEvent, links runLinks, test bool) (feishuMessage, error) {
	format := cfg.Format
	var text, link string
	switch {
	case test:
		text = "Dagu test notification. No action is required."
	case event.Connection != nil:
		text = connectionTitle(event)
		format = "text"
	case event.Status != nil:
		workflow, runID := event.Status.Name, event.Status.DAGRunID
		eventType, at := string(event.Type), event.ObservedAt.UTC().Format(time.RFC3339)
		link = links.url(links.run(event.Status))
		if u, err := url.Parse(link); err != nil || u.User != nil {
			link = ""
		}
		text = fmt.Sprintf("Workflow: %s\nRun: %s\nEvent: %s\nTime: %s", workflow, runID, eventType, at)
		if cfg.Template != "" {
			summary := strings.NewReplacer("{workflow}", workflow, "{run}", runID, "{event}", eventType, "{time}", at, "{url}", link).Replace(cfg.Template)
			text = summary + "\n" + text
		}
	default:
		return feishuMessage{}, safeErrorf("missing notification metadata")
	}
	// Text messages interpret inline mentions. Keep user-provided labels inert.
	text = strings.ReplaceAll(text, "<", "＜")
	var content any
	switch format {
	case "text":
		if link != "" {
			text += "\n" + link
		}
		content = map[string]string{"text": text}
	case "post":
		lines := [][]map[string]string{{{"tag": "text", "text": text}}}
		if link != "" {
			lines = append(lines, []map[string]string{{"tag": "a", "text": "View run", "href": link}})
		}
		content = map[string]any{"en_us": map[string]any{"title": "Dagu", "content": lines}}
	case "card", "approval":
		format = "interactive"
		card := map[string]any{"elements": []any{map[string]any{"tag": "div", "text": map[string]string{"tag": "plain_text", "content": text}}}}
		if link != "" {
			card["card_link"] = map[string]string{"url": link}
		}
		content = card
	default:
		return feishuMessage{}, safeErrorf("unsupported Feishu message format")
	}
	body, err := json.Marshal(content)
	if err != nil || len(body) > 18*1024 {
		return feishuMessage{}, safeErrorf("invalid or oversized Feishu message")
	}
	return feishuMessage{kind: format, content: body}, nil
}

func (s *Service) sendFeishuApp(ctx context.Context, provider notificationmodel.ProviderType, cfg notificationmodel.FeishuTarget, msg feishuMessage) error {
	settings, err := s.feishuSettings()
	platform := settings.Platform
	if platform == "" {
		platform = "feishu"
	}
	if err != nil || settings.AppSecret == "" || settings.AppID == "" || settings.TenantKey == "" ||
		!matchesApp(&notificationmodel.Channel{Type: provider, Feishu: &cfg}, settings) {
		return safeErrorf("the configured application is unavailable or does not match this channel")
	}
	if !(cfg.RecipientType == "chat_id" && strings.HasPrefix(cfg.RecipientID, "oc_") || cfg.RecipientType == "open_id" && strings.HasPrefix(cfg.RecipientID, "ou_")) {
		return safeErrorf("invalid Feishu recipient")
	}
	client := feishu.NewSDKMessagesWithHTTP(settings.AppID, settings.AppSecret, feishu.Domain(platform), s.feishuHTTP())
	_, err = client.SendMessage(ctx, cfg.RecipientType, cfg.RecipientID, msg.kind, string(msg.content))
	if feishu.IsRateLimited(err) {
		return temporaryDeliveryError{err: safeErrorf("application is rate limited")}
	}
	if err != nil {
		return safeErrorf("application message delivery failed")
	}
	return nil
}

// Check the actual peer address to avoid a second DNS lookup.
func checkFeishuPeer(_ context.Context, _, address string, _ syscall.RawConn) error {
	addr, err := netip.ParseAddrPort(address)
	if err != nil || !addr.Addr().IsGlobalUnicast() {
		return errors.New("invalid Feishu endpoint")
	}
	return rejectPrivateAddress(addr.Addr())
}

var feishuTransport = &http.Transport{
	DialContext:         (&net.Dialer{Timeout: 10 * time.Second, ControlContext: checkFeishuPeer}).DialContext,
	TLSHandshakeTimeout: 10 * time.Second,
	IdleConnTimeout:     90 * time.Second,
	MaxConnsPerHost:     8,
	ForceAttemptHTTP2:   true,
}

func (s *Service) feishuHTTP() *http.Client {
	client := *s.http
	if _, standard := client.Transport.(*http.Transport); standard || client.Transport == nil {
		client.Transport = feishuTransport
	}
	client.Jar = nil
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return &client
}

func (s *Service) sendFeishuBot(ctx context.Context, provider notificationmodel.ProviderType, cfg notificationmodel.FeishuTarget, msg feishuMessage, now time.Time) error {
	if !notificationmodel.IsFeishuWebhookURL(provider, cfg.WebhookURL) {
		return safeErrorf("invalid custom bot endpoint")
	}
	payload := map[string]any{"msg_type": msg.kind}
	if msg.kind == "interactive" {
		payload["card"] = msg.content
	} else {
		payload["content"] = msg.content
	}
	if cfg.SigningSecret != "" {
		ts := strconv.FormatInt(now.Unix(), 10)
		// The bot protocol signs the empty string using the timestamp and
		// signing secret as the HMAC key.
		mac := hmac.New(sha256.New, []byte(ts+"\n"+cfg.SigningSecret))
		payload["timestamp"] = ts
		payload["sign"] = base64.StdEncoding.EncodeToString(mac.Sum(nil))
	}
	body, err := json.Marshal(payload)
	if err != nil || len(body) > 20*1024 {
		return safeErrorf("invalid or oversized custom bot message")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, cfg.WebhookURL, bytes.NewReader(body))
	if err != nil {
		return safeErrorf("invalid custom bot request")
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.feishuHTTP().Do(req)
	if err != nil {
		return safeErrorf("custom bot request failed")
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode == http.StatusTooManyRequests {
		return temporaryDeliveryError{err: safeErrorf("custom bot is rate limited")}
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return safeErrorf("custom bot returned HTTP %d", resp.StatusCode)
	}
	var result struct {
		Code   *int `json:"code"`
		Legacy *int `json:"StatusCode"`
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, 4097))
	if err != nil || len(data) > 4096 || json.Unmarshal(data, &result) != nil || result.Code == nil && result.Legacy == nil {
		return safeErrorf("invalid custom bot response")
	}
	for _, code := range []*int{result.Code, result.Legacy} {
		if code == nil || *code == 0 {
			continue
		}
		if *code == 99991400 || *code == 9499 {
			return temporaryDeliveryError{err: safeErrorf("custom bot is rate limited")}
		}
		return safeErrorf("custom bot rejected the message (code %d)", *code)
	}
	return nil
}
