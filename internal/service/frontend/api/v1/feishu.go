// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"context"
	"errors"

	"github.com/dagucloud/dagu/v2/internal/eventstore"
	"github.com/dagucloud/dagu/v2/internal/feishu"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
)

// ApprovalEvents is this API's own event stream, never a workspace label.
func (a *API) ApprovalEvents() *eventstore.Service { return a.eventService }

// FeishuApprovalScope deliberately fails closed if this project's channel
// store could not be opened. A disabled route might otherwise be bypassed.
func (a *API) FeishuApprovalScope(ctx context.Context, target feishu.Target, settings opssettings.FeishuSettings) (feishu.Scope, error) {
	routes, ok := a.notificationService.(interface {
		ApprovalScope(context.Context, feishu.Target, opssettings.FeishuSettings) (feishu.Scope, error)
	})
	if !ok {
		return feishu.Scope{}, errors.New("project approval routes are unavailable")
	}
	return routes.ApprovalScope(ctx, target, settings)
}
