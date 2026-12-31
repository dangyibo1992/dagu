// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package notification

import (
	"fmt"
	"net/mail"
	"regexp"
	"strings"
)

// FeishuTarget is shared by Feishu and Lark. The channel provider selects
// the platform. An app target references the credentials in Operations.
type FeishuTarget struct {
	Mode               string `json:"mode"`
	Format             string `json:"format"`
	AppID              string `json:"appId,omitempty"`
	TenantKey          string `json:"tenantKey,omitempty"`
	RecipientType      string `json:"recipientType,omitempty"`
	RecipientID        string `json:"recipientId,omitempty"`
	Template           string `json:"template,omitempty"`
	WebhookURL         string `json:"-"`
	SigningSecret      string `json:"-"`
	ClearSigningSecret bool   `json:"-"`
}

// PublicFeishuTarget omits both credentials, including previews.
type PublicFeishuTarget struct {
	Mode              string `json:"mode"`
	Format            string `json:"format"`
	AppID             string `json:"appId,omitempty"`
	TenantKey         string `json:"tenantKey,omitempty"`
	RecipientType     string `json:"recipientType,omitempty"`
	RecipientID       string `json:"recipientId,omitempty"`
	Template          string `json:"template,omitempty"`
	WebhookConfigured bool   `json:"webhookConfigured"`
	SigningConfigured bool   `json:"signingConfigured"`
}

var (
	feishuID           = regexp.MustCompile(`^[A-Za-z0-9_-]{1,128}$`)
	feishuSubstitution = regexp.MustCompile(`\{(workflow|run|event|time|url)\}`)
)

// IsFeishuWebhookURL accepts only the canonical HTTPS bot endpoint of the
// selected platform. No userinfo, port, path escapes or query are allowed.
func IsFeishuWebhookURL(provider ProviderType, raw string) bool {
	var prefix string
	switch provider {
	case ProviderFeishu:
		prefix = "https://open.feishu.cn/open-apis/bot/v2/hook/"
	case ProviderLark:
		prefix = "https://open.larksuite.com/open-apis/bot/v2/hook/"
	default:
		return false
	}
	token, ok := strings.CutPrefix(raw, prefix)
	return ok && feishuID.MatchString(token)
}

// ValidRecipient limits email delivery to read-only notifications. Approval
// scopes require a stable Feishu group or personal identifier.
func (f *FeishuTarget) ValidRecipient() bool {
	if f.RecipientType == "email" {
		address, err := mail.ParseAddress(f.RecipientID)
		return f.Format != "approval" && len(f.RecipientID) <= 254 && err == nil && address.Address == f.RecipientID && !strings.ContainsAny(f.RecipientID, " \t\n\r")
	}
	return feishuID.MatchString(f.RecipientID) && len(f.RecipientID) > 3 &&
		(f.RecipientType == "chat_id" && strings.HasPrefix(f.RecipientID, "oc_") || f.RecipientType == "open_id" && strings.HasPrefix(f.RecipientID, "ou_"))
}

func (f *FeishuTarget) validate(provider ProviderType) error {
	if f == nil {
		return fmt.Errorf("%w: feishu channel configuration is required", ErrInvalidSettings)
	}
	switch f.Format {
	case "text", "post", "card":
	case "approval":
		if f.Mode != "app" || f.Template != "" {
			return fmt.Errorf("%w: approval requires an app and the built-in card", ErrInvalidSettings)
		}
	default:
		return fmt.Errorf("%w: unsupported Feishu message format", ErrInvalidSettings)
	}
	if len(f.Template) > 4096 || strings.ContainsAny(feishuSubstitution.ReplaceAllString(f.Template, ""), "{}\x00") {
		return fmt.Errorf("%w: invalid Feishu message template", ErrInvalidSettings)
	}
	switch f.Mode {
	case "app":
		if f.WebhookURL != "" || f.SigningSecret != "" || f.ClearSigningSecret {
			return fmt.Errorf("%w: an app cannot use bot credentials", ErrInvalidSettings)
		}
		if !feishuID.MatchString(f.AppID) || !feishuID.MatchString(f.TenantKey) {
			return fmt.Errorf("%w: invalid application or tenant", ErrInvalidSettings)
		}
		if !f.ValidRecipient() {
			return fmt.Errorf("%w: invalid Feishu recipient type or ID", ErrInvalidSettings)
		}
	case "webhook":
		if f.AppID != "" || f.TenantKey != "" || f.RecipientType != "" || f.RecipientID != "" {
			return fmt.Errorf("%w: a custom bot cannot specify an application or recipient", ErrInvalidSettings)
		}
		if !IsFeishuWebhookURL(provider, f.WebhookURL) {
			return fmt.Errorf("%w: invalid custom bot URL for this platform", ErrInvalidSettings)
		}
		if f.ClearSigningSecret && f.SigningSecret != "" || len(f.SigningSecret) > 512 || strings.ContainsAny(f.SigningSecret, "\r\n\x00") {
			return fmt.Errorf("%w: invalid signing secret settings", ErrInvalidSettings)
		}
		f.ClearSigningSecret = false
	default:
		return fmt.Errorf("%w: unknown Feishu delivery mode", ErrInvalidSettings)
	}
	return nil
}
