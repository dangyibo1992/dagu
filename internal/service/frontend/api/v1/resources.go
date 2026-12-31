// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"context"
	"math"
	"net/http"
	"time"

	"github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/service/resource"
)

func (a *API) GetResourceHistory(ctx context.Context, request api.GetResourceHistoryRequestObject) (api.GetResourceHistoryResponseObject, error) {
	if err := a.requireDeveloperOrAbove(ctx); err != nil {
		return nil, err
	}

	if a.resourceService == nil {
		return api.GetResourceHistorydefaultJSONResponse{
			Body: api.Error{
				Code:    api.ErrorCodeInternalError,
				Message: "Resource service not available",
			},
			StatusCode: 500,
		}, nil
	}

	p := request.Params
	bad := func(message string) (api.GetResourceHistoryResponseObject, error) {
		return api.GetResourceHistorydefaultJSONResponse{Body: api.Error{Code: api.ErrorCodeBadRequest, Message: message}, StatusCode: http.StatusBadRequest}, nil
	}
	now := time.Now()
	cutoff := now.Add(-a.config.Monitoring.Retention).Unix()
	// Keep the original one-hour default for existing API clients.
	duration := time.Hour
	if p.Duration != nil {
		d, err := time.ParseDuration(*p.Duration)
		if err != nil || d <= 0 {
			return bad("Invalid duration, expected a positive Go duration")
		}
		duration = d
	}
	w := resource.Window{To: now.Unix()}
	if p.WorkerId != nil {
		w.WorkerID = *p.WorkerId
	}
	if p.To != nil {
		w.To = min(w.To, *p.To)
	}
	w.From = time.Unix(w.To, 0).Add(-duration).Unix()
	if p.From != nil {
		if *p.From < 0 || *p.From > w.To {
			return bad("Invalid resource history range")
		}
		w.From = *p.From
	}
	w.From = max(w.From, cutoff)
	if w.To < 0 {
		return bad("Invalid end time")
	}
	view := ""
	if p.View != nil {
		view = *p.View
	}
	switch view {
	case "trend":
		w.Trend = true
		w.Since = p.Since
		if p.Since != nil && *p.Since < 0 {
			return bad("Invalid cursor")
		}
	case "samples":
		w.Limit = 12
		w.Anchor = p.Anchor
		if p.Offset != nil {
			w.Offset = *p.Offset
		}
		if p.Limit != nil {
			w.Limit = *p.Limit
		}
		if w.Limit < 1 || w.Limit > 500 || w.Offset < 0 || (p.Anchor != nil && *p.Anchor < 0) {
			return bad("Invalid sample page")
		}
	case "":
	default:
		return bad("Invalid history view")
	}
	history := a.resourceService.Query(w)

	cpu := convertMetrics(history.CPU)
	mem := convertMetrics(history.Memory)
	disk := convertMetrics(history.Disk)
	load := convertMetrics(history.Load)

	memoryTotalBytes := safeUint64ToInt64(history.MemoryTotalBytes)
	memoryUsedBytes := safeUint64ToInt64(history.MemoryUsedBytes)
	diskTotalBytes := safeUint64ToInt64(history.DiskTotalBytes)
	diskUsedBytes := safeUint64ToInt64(history.DiskUsedBytes)

	resp := api.GetResourceHistory200JSONResponse{
		Cpu:              &cpu,
		Memory:           &mem,
		Disk:             &disk,
		Load:             &load,
		MemoryTotalBytes: &memoryTotalBytes,
		MemoryUsedBytes:  &memoryUsedBytes,
		DiskTotalBytes:   &diskTotalBytes,
		DiskUsedBytes:    &diskUsedBytes,
	}
	if view != "" {
		resp.SampleCount = &history.Count
		resp.BucketSeconds = &history.BucketSeconds
		if w.Trend {
			ids := append([]string{}, history.WorkerIDs...)
			resp.WorkerIds = &ids
			if history.BucketSeconds != 0 {
				averages := history.Averages[:]
				resp.Averages = &averages
			}
			if history.ReplaceFrom != 0 {
				resp.KeepFrom = &history.KeepFrom
				resp.ReplaceFrom = &history.ReplaceFrom
			}
		} else {
			resp.PageOffset = &history.Offset
		}
	}
	return resp, nil
}

func safeUint64ToInt64(v uint64) int64 {
	if v > math.MaxInt64 {
		return math.MaxInt64
	}
	return int64(v)
}

// convertMetrics converts a slice of resource.MetricPoint into a slice of api.MetricPoint by copying each point's Timestamp and Value.
// The resulting slice preserves the input order and has the same length as the input.
func convertMetrics(points []resource.MetricPoint) []api.MetricPoint {
	result := make([]api.MetricPoint, len(points))
	for i := range points {
		result[i] = api.MetricPoint{
			Timestamp: points[i].Timestamp,
			Value:     points[i].Value,
		}
	}
	return result
}
