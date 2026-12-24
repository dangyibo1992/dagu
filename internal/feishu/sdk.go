// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package feishu

import (
	"context"
	"errors"
	"sync"

	lark "github.com/larksuite/oapi-sdk-go/v3"
	larkcore "github.com/larksuite/oapi-sdk-go/v3/core"
	larkdispatcher "github.com/larksuite/oapi-sdk-go/v3/event/dispatcher"
	larkcallback "github.com/larksuite/oapi-sdk-go/v3/event/dispatcher/callback"
	larkim "github.com/larksuite/oapi-sdk-go/v3/service/im/v1"
	larkws "github.com/larksuite/oapi-sdk-go/v3/ws"
)

// maxErrorText bounds how much of a failure the adapters keep. The text is
// for the logs; what a person sees on a card comes from the decision
// service's reasons, never from here.
const maxErrorText = 200

// truncateText cuts s to limit runes.
func truncateText(s string, limit int) string {
	runes := []rune(s)
	if len(runes) <= limit {
		return s
	}
	return string(runes[:limit]) + "…"
}

// feishuErrorOf wraps an error code Feishu answered with. Only a rate limit
// is marked transient; every other rejection is final for this call.
func feishuErrorOf(code int, msg string) error {
	return &apiError{
		Code:      code,
		Msg:       truncateText(msg, maxErrorText),
		Transient: code == codeRateLimited,
	}
}

// transportError wraps a failure the SDK reported before or around the HTTP
// call — a timeout, a failed dial, any network error. Those may succeed
// later; the rest, such as a call the context already canceled, may not.
func transportError(err error) error {
	if err == nil {
		return nil
	}
	var apiErr *apiError
	if errors.As(err, &apiErr) {
		return apiErr
	}
	return &apiError{
		Msg:       truncateText(err.Error(), maxErrorText),
		Transient: isTransientTransportFailure(err),
	}
}

// isTransientTransportFailure reports whether err is one of the SDK's
// timeout and dial failures.
func isTransientTransportFailure(err error) bool {
	for ; err != nil; err = errors.Unwrap(err) {
		switch err.(type) {
		case *larkcore.ClientTimeoutError, *larkcore.ServerTimeoutError, *larkcore.DialFailedError:
			return true
		}
	}
	return false
}

// SDKMessages sends and patches cards through the official Feishu SDK, on
// the official endpoint the domain names. The SDK manages the tenant
// access token; the app secret stays inside it and is never exposed.
type SDKMessages struct {
	client *lark.Client
}

// NewSDKMessages builds the message API on the official endpoint. It dials
// nothing here; the first call does.
func NewSDKMessages(appID, appSecret string, domain Domain) *SDKMessages {
	return &SDKMessages{
		client: lark.NewClient(appID, appSecret,
			lark.WithOpenBaseUrl(domain.baseURL()),
			lark.WithLogLevel(larkcore.LogLevelError),
		),
	}
}

// SendCard posts one interactive card into the chat and returns the message
// it became.
func (m *SDKMessages) SendCard(ctx context.Context, chatID, cardJSON string) (string, error) {
	req := larkim.NewCreateMessageReqBuilder().
		ReceiveIdType("chat_id").
		Body(larkim.NewCreateMessageReqBodyBuilder().
			ReceiveId(chatID).
			MsgType("interactive").
			Content(cardJSON).
			Build()).
		Build()
	resp, err := m.client.Im.V1.Message.Create(ctx, req)
	if err != nil {
		return "", transportError(err)
	}
	if resp == nil {
		return "", errors.New("Feishu returned no response for the card")
	}
	if !resp.Success() {
		return "", feishuErrorOf(resp.Code, resp.Msg)
	}
	if resp.Data == nil || resp.Data.MessageId == nil {
		return "", errors.New("Feishu returned no message for the card")
	}
	return *resp.Data.MessageId, nil
}

// PatchCard replaces the card of a sent message.
func (m *SDKMessages) PatchCard(ctx context.Context, messageID, cardJSON string) error {
	req := larkim.NewPatchMessageReqBuilder().
		MessageId(messageID).
		Body(larkim.NewPatchMessageReqBodyBuilder().
			Content(cardJSON).
			Build()).
		Build()
	resp, err := m.client.Im.V1.Message.Patch(ctx, req)
	if err != nil {
		return transportError(err)
	}
	if resp == nil {
		return errors.New("Feishu returned no response for the card update")
	}
	if !resp.Success() {
		return feishuErrorOf(resp.Code, resp.Msg)
	}
	return nil
}

// SDKConnection runs the official Feishu websocket long connection. It
// receives card.action.trigger events, hands each to submit, and answers
// with the reply's toast. Feishu delivers websocket callbacks in plaintext
// over a connection authenticated with the app credentials, so the checks
// on where an event came from run on the event itself.
type SDKConnection struct {
	startMu sync.Mutex
	mu      sync.Mutex
	client  *larkws.Client
	fresh   func() *larkws.Client
	closed  bool
}

// NewSDKConnection builds the long connection: the official websocket
// client wired to the card action callback. It dials nothing here; Start
// does. submit takes one flattened card action event and returns the reply's
// toast; an error it returns is reported to Feishu as it is, already
// sanitized at the source.
func NewSDKConnection(appID, appSecret string, domain Domain, submit func(context.Context, CardEvent) (CardActionReply, error)) (*SDKConnection, error) {
	if submit == nil {
		return nil, errors.New("build the Feishu long connection: no card action handler")
	}
	dispatch := larkdispatcher.NewEventDispatcher("", "").
		OnP2CardActionTrigger(func(ctx context.Context, e *larkcallback.CardActionTriggerEvent) (*larkcallback.CardActionTriggerResponse, error) {
			event, ok := cardEventFromSDK(e)
			if !ok {
				return nil, errRejected
			}
			reply, err := submit(ctx, event)
			if err != nil {
				return nil, err
			}
			return replyToSDK(reply), nil
		})
	fresh := func() *larkws.Client {
		return larkws.NewClient(appID, appSecret,
			larkws.WithEventHandler(dispatch),
			larkws.WithDomain(domain.baseURL()),
			larkws.WithLogLevel(larkcore.LogLevelError),
		)
	}
	return &SDKConnection{client: fresh(), fresh: fresh}, nil
}

// Start connects and serves until the connection stops or ctx ends.
func (c *SDKConnection) Start(ctx context.Context) error {
	c.startMu.Lock()
	defer c.startMu.Unlock()

	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return context.Canceled
	}
	client := c.client
	c.mu.Unlock()

	err := client.Start(ctx)

	// The official client cannot be restarted after it stops. Prepare a new
	// one for the transport's next reconnect attempt.
	c.mu.Lock()
	if !c.closed && c.client == client {
		c.client = c.fresh()
	}
	c.mu.Unlock()
	return err
}

// Close stops the connection.
func (c *SDKConnection) Close() {
	c.mu.Lock()
	c.closed = true
	client := c.client
	c.mu.Unlock()
	client.Close()
}

// cardEventFromSDK flattens the SDK's card action event to what the
// transport verifies. An event without a header, an operator, a context, or
// an action is not usable.
func cardEventFromSDK(e *larkcallback.CardActionTriggerEvent) (CardEvent, bool) {
	if e == nil || e.EventV2Base == nil || e.EventV2Base.Header == nil || e.Event == nil {
		return CardEvent{}, false
	}
	event := CardEvent{
		AppID:     e.EventV2Base.Header.AppID,
		TenantKey: e.EventV2Base.Header.TenantKey,
	}
	if e.Event.Operator != nil {
		event.OpenID = e.Event.Operator.OpenID
	}
	if e.Event.Context != nil {
		event.ChatID = e.Event.Context.OpenChatID
		event.MessageID = e.Event.Context.OpenMessageID
	}
	if e.Event.Action != nil {
		event.ActionValue = e.Event.Action.Value
	}
	return event, true
}

// replyToSDK wraps the reply's toast for the long connection. An empty
// reply carries no toast.
func replyToSDK(reply CardActionReply) *larkcallback.CardActionTriggerResponse {
	if reply.ToastContent == "" {
		return nil
	}
	return &larkcallback.CardActionTriggerResponse{
		Toast: &larkcallback.Toast{
			Type:    reply.ToastType,
			Content: reply.ToastContent,
		},
	}
}
