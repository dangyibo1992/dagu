// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package frontend

import (
	"errors"
	"fmt"

	"github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	apiv1 "github.com/dagucloud/dagu/v2/internal/service/frontend/api/v1"
	"github.com/dagucloud/dagu/v2/internal/upgrade"
)

// ErrRestartRequested is retained for service wrappers that handle restart exits.
var ErrRestartRequested = errors.New("service restart requested")

// manualUpgrader keeps the web and MCP status contracts without access to
// a release cache, downloader, binary installer, or server restart callback.
type manualUpgrader struct{}

func (manualUpgrader) Status() api.SelfUpgradeStatus {
	return api.SelfUpgradeStatus{
		Available:         false,
		CurrentVersion:    config.Version,
		State:             api.SelfUpgradeStateIdle,
		UnavailableReason: new(upgrade.ManualUpdateReason),
	}
}

func (manualUpgrader) Start() error {
	return fmt.Errorf("%w: %s", apiv1.ErrSelfUpgradeUnavailable, upgrade.ManualUpdateReason)
}
