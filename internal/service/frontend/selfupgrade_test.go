// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package frontend

import (
	"net/http"
	"testing"

	"github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/runtime"
	apiv1 "github.com/dagucloud/dagu/v2/internal/service/frontend/api/v1"
	"github.com/dagucloud/dagu/v2/internal/upgrade"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSelfUpgraderIgnoresLegacySettings(t *testing.T) {
	t.Parallel()

	// Even a caller that bypasses the config loader cannot re-enable upgrades.
	cfg := &config.Config{}
	cfg.Server.CheckUpdates = true
	cfg.Server.AllowWebUpgrade = true
	server := apiv1.New(nil, nil, nil, nil, runtime.Manager{}, cfg, nil, nil, prometheus.NewRegistry(), nil,
		apiv1.WithSelfUpgrader(manualUpgrader{}))
	ctx := auth.WithUser(t.Context(), &auth.User{ID: "admin", Role: auth.RoleAdmin})

	want := api.GetSelfUpgrade200JSONResponse{
		Available:         false,
		CurrentVersion:    config.Version,
		State:             api.SelfUpgradeStateIdle,
		UnavailableReason: new(upgrade.ManualUpdateReason),
	}
	before, err := server.GetSelfUpgrade(ctx, api.GetSelfUpgradeRequestObject{})
	require.NoError(t, err)
	assert.Equal(t, want, before)

	response, err := server.StartSelfUpgrade(ctx, api.StartSelfUpgradeRequestObject{})
	assert.Nil(t, response)
	var conflict *apiv1.Error
	require.ErrorAs(t, err, &conflict)
	assert.Equal(t, http.StatusConflict, conflict.HTTPStatus)
	assert.Contains(t, conflict.Message, upgrade.ManualUpdateReason)

	after, err := server.GetSelfUpgrade(ctx, api.GetSelfUpgradeRequestObject{})
	require.NoError(t, err)
	assert.Equal(t, want, after)
}
