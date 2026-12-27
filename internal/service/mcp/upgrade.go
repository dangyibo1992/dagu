// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package mcp

import (
	"context"
	"fmt"

	daguapi "github.com/dagucloud/dagu/v2/api/v1"
	mcpsdk "github.com/modelcontextprotocol/go-sdk/mcp"
)

const (
	executeActionUpgrade = "upgrade"
	readTargetUpgrade    = "upgrade"
)

// startUpgrade delegates permission and availability checks to the web API.
func (svc *Service) startUpgrade(ctx context.Context) (*mcpsdk.CallToolResult, map[string]any, error) {
	resp, err := svc.api.StartSelfUpgrade(ctx, daguapi.StartSelfUpgradeRequestObject{})
	if err != nil {
		return nil, nil, err
	}
	started, ok := resp.(daguapi.StartSelfUpgrade202JSONResponse)
	if !ok {
		return nil, nil, fmt.Errorf("unexpected upgrade response %T", resp)
	}
	status := daguapi.SelfUpgradeStatus(started)
	output := map[string]any{
		"action":     executeActionUpgrade,
		"upgrade":    status,
		"references": defaultReferenceURIs(),
	}
	return resultWithLinks(fmt.Sprintf("Upgrade state is %s.", status.State)), output, nil
}

// readUpgrade reports the installed version and the manual deployment policy.
func (svc *Service) readUpgrade(ctx context.Context) (daguapi.SelfUpgradeStatus, error) {
	resp, err := svc.api.GetSelfUpgrade(ctx, daguapi.GetSelfUpgradeRequestObject{})
	if err != nil {
		return daguapi.SelfUpgradeStatus{}, err
	}
	status, ok := resp.(daguapi.GetSelfUpgrade200JSONResponse)
	if !ok {
		return daguapi.SelfUpgradeStatus{}, fmt.Errorf("unexpected upgrade status response %T", resp)
	}
	return daguapi.SelfUpgradeStatus(status), nil
}
