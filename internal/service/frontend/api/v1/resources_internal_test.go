// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/service/resource"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type workerResourceMonitor struct{ resource.Service }

func (m *workerResourceMonitor) Query(w resource.Window) *resource.ResourceHistory {
	if w.WorkerID != "mac" {
		return &resource.ResourceHistory{}
	}
	return &resource.ResourceHistory{WorkerIDs: []string{"mac"}, CPU: []resource.MetricPoint{{Timestamp: 1, Value: 40}}}
}

func TestGetResourceHistoryWorker(t *testing.T) {
	a := &API{config: &config.Config{}, resourceService: &workerResourceMonitor{}}
	for _, view := range []string{"trend", "samples"} {
		resp, err := a.GetResourceHistory(t.Context(), api.GetResourceHistoryRequestObject{
			Params: api.GetResourceHistoryParams{WorkerId: ptrOf("mac"), View: &view},
		})
		require.NoError(t, err)
		h := resp.(api.GetResourceHistory200JSONResponse)
		require.Len(t, *h.Cpu, 1)
		if view == "trend" {
			require.Equal(t, []string{"mac"}, *h.WorkerIds)
		} else {
			require.Nil(t, h.WorkerIds)
		}
	}
}

func TestGetResourceHistoryDuration(t *testing.T) {
	t.Parallel()

	a := &API{
		config: &config.Config{
			Monitoring: config.MonitoringConfig{Retention: 24 * time.Hour},
		},
		resourceService: resource.NewService(&config.Config{
			Monitoring: config.MonitoringConfig{Retention: 24 * time.Hour},
		}),
	}

	for _, tc := range []struct {
		name       string
		duration   *string
		wantStatus int
	}{
		{name: "Absent", duration: nil, wantStatus: http.StatusOK},
		{name: "Valid", duration: ptrOf("30m"), wantStatus: http.StatusOK},
		{name: "Invalid", duration: ptrOf("nonsense"), wantStatus: http.StatusBadRequest},
		{name: "Zero", duration: ptrOf("0"), wantStatus: http.StatusBadRequest},
		{name: "Negative", duration: ptrOf("-1m"), wantStatus: http.StatusBadRequest},
	} {
		t.Run(tc.name, func(t *testing.T) {
			resp, err := a.GetResourceHistory(context.Background(), api.GetResourceHistoryRequestObject{
				Params: api.GetResourceHistoryParams{Duration: tc.duration},
			})
			require.NoError(t, err)

			switch tc.wantStatus {
			case http.StatusOK:
				assert.IsType(t, api.GetResourceHistory200JSONResponse{}, resp)
			case http.StatusBadRequest:
				badReq, ok := resp.(api.GetResourceHistorydefaultJSONResponse)
				require.True(t, ok, "expected defaultJSONResponse, got %T", resp)
				assert.Equal(t, http.StatusBadRequest, badReq.StatusCode)
				assert.Equal(t, api.ErrorCodeBadRequest, badReq.Body.Code)
			}
		})
	}
}

func TestHistoryWindowValidation(t *testing.T) {
	cfg := &config.Config{Monitoring: config.MonitoringConfig{Retention: 72 * time.Hour, Interval: time.Second}}
	a := &API{config: cfg, resourceService: resource.NewService(cfg)}
	for _, params := range []api.GetResourceHistoryParams{
		{View: ptrOf("bogus")},
		{View: ptrOf("trend"), Since: ptrOf(int64(-1))},
		{View: ptrOf("samples"), Limit: ptrOf(501)},
		{View: ptrOf("samples"), Offset: ptrOf(-2)},
		{From: ptrOf(int64(100)), To: ptrOf(int64(90))},
	} {
		resp, err := a.GetResourceHistory(t.Context(), api.GetResourceHistoryRequestObject{Params: params})
		require.NoError(t, err)
		require.Equal(t, http.StatusBadRequest, resp.(api.GetResourceHistorydefaultJSONResponse).StatusCode)
	}
}
