// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package feishu

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	lark "github.com/larksuite/oapi-sdk-go/v3"
	larkcore "github.com/larksuite/oapi-sdk-go/v3/core"
	larkdispatcher "github.com/larksuite/oapi-sdk-go/v3/event/dispatcher"
	larkcallback "github.com/larksuite/oapi-sdk-go/v3/event/dispatcher/callback"
	larkcontact "github.com/larksuite/oapi-sdk-go/v3/service/contact/v3"
	larkim "github.com/larksuite/oapi-sdk-go/v3/service/im/v1"
	larkws "github.com/larksuite/oapi-sdk-go/v3/ws"
)

// feishuErrorOf wraps an error code Feishu answered with. Only a rate limit
// is marked transient; every other rejection is final for this call.
func feishuErrorOf(code int, _ string) error {
	return &apiError{
		Code:      code,
		Msg:       "request rejected",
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
		Msg:       "request failed",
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
		client: newSDKClient(appID, appSecret, domain, nil),
	}
}

// NewSDKMessagesWithHTTP uses the caller's HTTP transport for both token
// acquisition and message delivery.
func NewSDKMessagesWithHTTP(appID, appSecret string, domain Domain, httpClient *http.Client) *SDKMessages {
	if httpClient == nil {
		return NewSDKMessages(appID, appSecret, domain)
	}
	return &SDKMessages{client: newSDKClient(appID, appSecret, domain, httpClient)}
}

// IsRateLimited reports an explicit throttling response. Transport failures
// with an unknown delivery result are not throttling responses.
func IsRateLimited(err error) bool {
	var e *apiError
	return errors.As(err, &e) && e.Code == codeRateLimited
}

// The SDK reads application codes without requiring a successful HTTP
// status. Reject non-2xx responses before token or message decoding.
type checkedHTTP struct{ larkcore.HttpClient }

func (c checkedHTTP) Do(req *http.Request) (*http.Response, error) {
	resp, err := c.HttpClient.Do(req)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		return resp, nil
	}
	if resp.Body != nil {
		_ = resp.Body.Close()
	}
	if resp.StatusCode == http.StatusTooManyRequests {
		return nil, feishuErrorOf(codeRateLimited, "")
	}
	return nil, fmt.Errorf("Feishu returned HTTP %d", resp.StatusCode)
}

// newSDKClient builds the SDK client every adapter shares: the official
// endpoint of the domain, errors only in the log, and the HTTP client when
// one is injected.
func newSDKClient(appID, appSecret string, domain Domain, httpClient larkcore.HttpClient) *lark.Client {
	opts := []lark.ClientOptionFunc{
		lark.WithOpenBaseUrl(domain.baseURL()),
		lark.WithLogLevel(larkcore.LogLevelError),
	}
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 30 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	}
	opts = append(opts, lark.WithHttpClient(checkedHTTP{httpClient}))
	return lark.NewClient(appID, appSecret, opts...)
}

// Probe checks the app's credentials with Feishu by asking for a tenant
// access token, the same request the long connection begins with. It
// sends no message. The token is discarded and never logged, and the error
// says only whether Feishu rejected the credentials or could not be
// reached. An error also means the domain is not an official endpoint.
func Probe(ctx context.Context, appID, appSecret string, domain Domain) error {
	return ProbeWith(ctx, appID, appSecret, domain, nil)
}

// ProbeWith is Probe over the given HTTP client. Tests inject one that
// answers for Feishu.
func ProbeWith(ctx context.Context, appID, appSecret string, domain Domain, httpClient larkcore.HttpClient) error {
	_, err := appToken(ctx, appID, appSecret, domain, httpClient)
	return err
}

var operatorID = regexp.MustCompile("^[A-Za-z0-9_-]{1,128}$")

// OperatorEmail reads the operator from the app directory. Card values and
// message recipients never supply the email used to authorize a click.
func OperatorEmail(ctx context.Context, appID, appSecret string, domain Domain, openID string) (string, error) {
	return operatorEmail(ctx, appID, appSecret, domain, openID, nil)
}

func operatorEmail(ctx context.Context, appID, appSecret string, domain Domain, openID string, httpClient larkcore.HttpClient) (string, error) {
	if !domain.official() || appID == "" || appSecret == "" || !operatorID.MatchString(openID) {
		return "", ErrUnbound
	}
	client := newSDKClient(appID, appSecret, domain, httpClient)
	req := larkcontact.NewGetUserReqBuilder().UserIdType("open_id").UserId(openID).Build()
	resp, err := client.Contact.V3.User.Get(ctx, req)
	if err != nil || resp == nil || !resp.Success() || resp.Data == nil || resp.Data.User == nil {
		return "", errors.New("Feishu contact lookup failed")
	}
	u := resp.Data.User
	if u.OpenId == nil || *u.OpenId != openID || (u.IsFrozen != nil && *u.IsFrozen) {
		return "", ErrUnbound
	}
	if s := u.Status; s != nil && ((s.IsFrozen != nil && *s.IsFrozen) ||
		(s.IsResigned != nil && *s.IsResigned) || (s.IsExited != nil && *s.IsExited) ||
		(s.IsUnjoin != nil && *s.IsUnjoin) || (s.IsActivated != nil && !*s.IsActivated)) {
		return "", ErrUnbound
	}
	// Enterprise email exists only for organizations using business mail.
	for _, value := range []*string{u.EnterpriseEmail, u.Email} {
		if value != nil && strings.TrimSpace(*value) != "" {
			return strings.TrimSpace(*value), nil
		}
	}
	return "", ErrUnbound
}

func appToken(ctx context.Context, appID, appSecret string, domain Domain, httpClient larkcore.HttpClient) (string, error) {
	if !domain.official() {
		return "", errors.New("Feishu is reached only at its official endpoints")
	}
	resp, err := newSDKClient(appID, appSecret, domain, httpClient).
		GetTenantAccessTokenBySelfBuiltApp(ctx, &larkcore.SelfBuiltTenantAccessTokenReq{AppID: appID, AppSecret: appSecret})
	if err != nil {
		// The SDK's error text may quote the request; keep none of it.
		return "", errors.New("Feishu could not be reached")
	}
	if resp == nil {
		return "", errors.New("Feishu returned no answer")
	}
	if !resp.Success() {
		return "", fmt.Errorf("Feishu rejected the app credentials (code %d)", resp.Code)
	}
	if resp.TenantAccessToken == "" {
		return "", errors.New("Feishu returned no token for the app")
	}
	return resp.TenantAccessToken, nil
}

// SendCard posts one interactive card into the chat and returns the message
// it became.
func (m *SDKMessages) SendCard(ctx context.Context, chatID, cardJSON string) (string, error) {
	return m.SendMessage(ctx, "chat_id", chatID, "interactive", cardJSON)
}

// SendMessage sends one message to a group or a person using the app's tenant.
func (m *SDKMessages) SendMessage(ctx context.Context, recipientType, recipientID, msgType, content string) (string, error) {
	return m.sendMessage(ctx, recipientType, recipientID, msgType, content, "")
}

// SendBoundCard reuses the persisted opaque reference on every attempt so
// the provider can deduplicate a send whose HTTP response was lost.
func (m *SDKMessages) SendBoundCard(ctx context.Context, scope Scope, reference, content string) (string, error) {
	if scope.OpenID != "" {
		return m.sendMessage(ctx, "open_id", scope.OpenID, "interactive", content, reference)
	}
	return m.sendMessage(ctx, "chat_id", scope.ChatID, "interactive", content, reference)
}

func (m *SDKMessages) sendMessage(ctx context.Context, recipientType, recipientID, msgType, content, reference string) (string, error) {
	if recipientID == "" || (recipientType != "chat_id" && recipientType != "open_id" && (recipientType != "email" || reference != "")) {
		return "", errors.New("invalid Feishu recipient")
	}
	if msgType != "text" && msgType != "post" && msgType != "interactive" {
		return "", errors.New("invalid Feishu message type")
	}
	body := larkim.NewCreateMessageReqBodyBuilder().ReceiveId(recipientID).MsgType(msgType).Content(content)
	if reference != "" {
		body.Uuid(reference)
	}
	req := larkim.NewCreateMessageReqBuilder().ReceiveIdType(recipientType).Body(body.Build()).Build()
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
	if resp.Data == nil || resp.Data.MessageId == nil || *resp.Data.MessageId == "" {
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
	return c.StartObserved(ctx, nil)
}

// StartObserved reports the SDK's handshake and reconnect events, including
// reconnects handled by the SDK without returning from Start.
func (c *SDKConnection) StartObserved(ctx context.Context, state func(bool)) error {
	c.startMu.Lock()
	defer c.startMu.Unlock()

	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return context.Canceled
	}
	client := c.client
	c.mu.Unlock()

	if state != nil {
		ready := func() { state(true) }
		down := func() { state(false) }
		client.SetOnReady(ready)
		client.SetOnReconnected(ready)
		client.SetOnDisconnected(down)
		client.SetOnReconnecting(down)
	}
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
		AppID: e.EventV2Base.Header.AppID,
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
