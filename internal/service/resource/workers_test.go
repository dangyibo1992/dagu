// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package resource

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/dispatch"
	"github.com/stretchr/testify/require"
)

func heartbeat(id string, at time.Time, cpu float64) dispatch.WorkerHeartbeatRecord {
	return dispatch.WorkerHeartbeatRecord{
		WorkerID: id, LastHeartbeatAt: at.UnixMilli(),
		Machine: &dispatch.MachineSample{
			CPUPercent: &cpu,
			Memory:     &dispatch.MachineUsage{UsedPercent: 50, TotalBytes: 200, UsedBytes: 100},
			Disk:       &dispatch.MachineUsage{UsedPercent: 20, TotalBytes: 500, UsedBytes: 100},
		},
	}
}

func TestWorkerHistoryIsolation(t *testing.T) {
	cfg := &config.Config{Monitoring: config.MonitoringConfig{Retention: 2 * time.Hour, Interval: time.Second}}
	s := NewService(cfg)
	now := time.Now().Truncate(time.Second)
	s.store.restore(Reading{Timestamp: now.Unix(), CPU: 99})
	w := Window{From: now.Add(-2 * time.Hour).Unix(), To: now.Unix(), Trend: true}
	s.SetWorkerSource(nil)
	mac := heartbeat("mac", now.Add(-time.Minute), 10)
	other := heartbeat("other", now, 20)
	records := []dispatch.WorkerHeartbeatRecord{mac, other, heartbeat("expired", now.Add(-3*time.Hour), 30), heartbeat("future", now.Add(time.Hour), 40), heartbeat("local", now, 50), {WorkerID: "empty", LastHeartbeatAt: now.UnixMilli()}}
	s.workers.refresh(t.Context(), now, records)
	s.workers.refresh(t.Context(), now, records)
	local := s.Query(w)
	require.Equal(t, []string{"mac", "other"}, local.WorkerIDs)
	require.Equal(t, float64(99), local.CPU[0].Value)
	w.WorkerID = "unknown"
	require.Empty(t, s.Query(w).CPU)
	w.WorkerID = "mac"
	h := s.Query(w)
	require.Equal(t, 1, h.Count)
	require.Equal(t, mac.LastHeartbeatTime().Unix(), h.CPU[0].Timestamp)
	require.Equal(t, uint64(200), h.MemoryTotalBytes)
	require.Equal(t, uint64(100), h.DiskUsedBytes)
	require.Empty(t, h.Load)
	next := heartbeat("mac", now, 30)
	next.Machine.Load = &dispatch.MachineLoad{Load1: 3}
	s.workers.refresh(t.Context(), now, []dispatch.WorkerHeartbeatRecord{next, mac})
	since := now.Unix() - 20
	w.Since = &since
	delta := s.Query(w)
	require.Equal(t, 2, delta.Count)
	require.Equal(t, [4]float64{20, 50, 20, 3}, delta.Averages)
	require.Len(t, delta.CPU, 1)
	page := s.Query(Window{WorkerID: "mac", To: now.Unix(), Limit: 1, Offset: 1})
	require.Equal(t, float64(10), page.CPU[0].Value)
	s.workers.refresh(t.Context(), now.Add(3*time.Hour), nil)
	require.Empty(t, s.Query(w).WorkerIDs)
}

func TestWorkerHistoryRestart(t *testing.T) {
	dir := t.TempDir()
	cfg := &config.Config{Monitoring: config.MonitoringConfig{Retention: time.Hour, Interval: time.Second}}
	now := time.Now().Add(-time.Second)
	const id = "../other/10.0.0.1"
	w := Window{WorkerID: id, From: now.Add(-time.Minute).Unix(), To: now.Unix(), Trend: true}
	start := func(records []dispatch.WorkerHeartbeatRecord) *Service {
		s := NewServiceWithArchive(cfg, NewLocalArchive(dir))
		s.SetWorkerSource(func(context.Context) ([]dispatch.WorkerHeartbeatRecord, error) { return records, nil })
		require.NoError(t, s.Start(t.Context()))
		require.Eventually(t, func() bool { return s.Query(w).Count == 1 }, 5*time.Second, 10*time.Millisecond)
		return s
	}
	s := start([]dispatch.WorkerHeartbeatRecord{heartbeat(id, now, 77)})
	require.NoError(t, s.Stop(t.Context()))
	dirs, err := os.ReadDir(s.workers.root)
	require.NoError(t, err)
	require.Len(t, dirs, 1)
	require.Equal(t, workerDir.EncodeToString([]byte(id)), dirs[0].Name())
	offline := start(nil)
	h := offline.Query(w)
	require.Equal(t, []string{id}, h.WorkerIDs)
	require.Equal(t, []MetricPoint{{Timestamp: now.Unix(), Value: 77}}, h.CPU)
	require.NoError(t, offline.Stop(t.Context()))
	replay := NewServiceWithArchive(cfg, NewLocalArchive(dir))
	replay.SetWorkerSource(nil)
	replay.workers.restore(t.Context(), now)
	replay.workers.refresh(t.Context(), now.Add(2*time.Hour), nil)
	require.Empty(t, replay.Query(w).WorkerIDs)
	entries, err := os.ReadDir(filepath.Join(replay.workers.root, dirs[0].Name()))
	require.NoError(t, err)
	require.Len(t, entries, 1)
	require.Equal(t, "writer.lock", entries[0].Name())
}
