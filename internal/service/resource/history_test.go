// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package resource

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/stretchr/testify/require"
)

func TestTrendRawBoundary(t *testing.T) {
	s := NewMemoryStore(4*time.Hour, time.Second)
	const base = 1700000000
	for i := int64(0); i <= 3601; i++ {
		p := Reading{base + i, 10, 20, 30, 1}
		if i == 125 {
			p.CPU = 99
		}
		if i == 126 {
			p.Memory = 87
		}
		if i == 127 {
			p.Load = 7
		}
		if i == 128 {
			p.Disk = 0
		}
		s.upsert(p)
	}
	for _, d := range []int64{300, 900, 3599, 3600} {
		h := s.Query(Window{From: base, To: base + d, Trend: true})
		require.Len(t, h.CPU, int(d)+1)
		require.Zero(t, h.BucketSeconds)
	}
	h := s.Query(Window{From: base, To: base + 3601, Trend: true})
	require.Equal(t, 3, h.BucketSeconds)
	require.Equal(t, 3602, h.Count)
	require.Less(t, len(h.CPU), 3000)
	require.InDelta(t, 10+89.0/3602, h.Averages[0], 1e-10)
	require.Contains(t, h.CPU, MetricPoint{base + 125, 99})
	require.Contains(t, h.Memory, MetricPoint{base + 126, 87})
	require.Contains(t, h.Load, MetricPoint{base + 127, 7})
	require.Contains(t, h.Disk, MetricPoint{base + 128, 0})
	for i, p := range h.CPU {
		require.Equal(t, p.Timestamp, h.Memory[i].Timestamp)
		if i > 0 {
			require.Greater(t, p.Timestamp, h.CPU[i-1].Timestamp)
		}
	}
	anchor := int64(base + 151)
	raw := s.Query(Window{From: base, To: base + 3601, Limit: 12, Anchor: &anchor})
	require.Len(t, raw.CPU, 12)
	require.Contains(t, raw.CPU, MetricPoint{anchor, 10})
	require.Equal(t, (3601-151)/12*12, raw.Offset)
}

func TestTrendIncremental(t *testing.T) {
	s := NewMemoryStore(73*time.Hour, time.Second)
	const base = 1700000000
	for i := int64(0); i <= 73*3600; i++ {
		s.upsert(Reading{base + i, float64(i % 73), float64(i % 31), float64(i % 91), float64(i % 7)})
	}
	for _, d := range []int64{900, 3600, 3601, 21600, 86400, 259200} {
		w := Window{From: base + 111, To: base + 111 + d, Trend: true}
		old := s.Query(w)
		cursor := w.To
		w.From += 5
		w.To += 5
		full := s.Query(w)
		w.Since = &cursor
		delta := s.Query(w)
		require.Less(t, len(delta.CPU), 30)
		require.Equal(t, full.Count, delta.Count)
		require.Equal(t, full.Averages, delta.Averages)
		merged := make([]MetricPoint, 0, len(full.CPU))
		for _, p := range delta.CPU {
			if p.Timestamp < delta.KeepFrom {
				merged = append(merged, p)
			}
		}
		for _, p := range old.CPU {
			if p.Timestamp >= delta.KeepFrom && p.Timestamp < delta.ReplaceFrom {
				merged = append(merged, p)
			}
		}
		for _, p := range delta.CPU {
			if p.Timestamp >= delta.ReplaceFrom {
				merged = append(merged, p)
			}
		}
		require.Equal(t, full.CPU, merged)
	}
}

func TestResourceArchive(t *testing.T) {
	ctx := t.Context()
	root := t.TempDir()
	a := NewLocalArchive(root)
	now := time.Now().UTC().Truncate(time.Hour)
	cutoff := now.Add(-72 * time.Hour)
	require.NoError(t, a.Open(ctx, cutoff, func(Reading) { t.Fatal("nonempty") }))
	require.Error(t, NewLocalArchive(root).Open(ctx, cutoff, func(Reading) {}))
	batch := []Reading{{cutoff.Unix() - 1, 0, 0, 0, 0}, {cutoff.Unix(), 1, 2, 3, 4}, {now.Unix() - 1, 5, 6, 7, 8}, {now.Unix(), 9, 10, 11, 12}}
	require.NoError(t, a.Append(ctx, batch))
	require.NoError(t, a.Append(ctx, batch[3:]))
	require.NoError(t, a.Prune(ctx, cutoff))
	require.NoError(t, a.Close())
	dir := filepath.Join(root, "monitoring", "resources", "v1")
	require.NoFileExists(t, filepath.Join(dir, cutoff.Add(-time.Hour).Format(shardLayout)))
	file := filepath.Join(dir, now.Format(shardLayout))
	f, err := os.OpenFile(file, os.O_APPEND|os.O_WRONLY, 0600)
	require.NoError(t, err)
	_, err = f.Write([]byte("partial"))
	require.NoError(t, err)
	require.NoError(t, f.Close())
	var restored []Reading
	a = NewLocalArchive(root)
	require.NoError(t, a.Open(ctx, cutoff, func(p Reading) { restored = append(restored, p) }))
	defer a.Close()
	require.Equal(t, batch[1:], restored)
	require.NoError(t, a.Append(ctx, batch[3:]))
	info, err := os.Stat(file)
	require.NoError(t, err)
	require.Equal(t, int64(recordSize), info.Size())
}

func TestHistoryWindowWrapped(t *testing.T) {
	s := NewMemoryStore(2*time.Hour, time.Second)
	for i := int64(1); i <= 16000; i++ {
		s.upsert(Reading{i, float64(i), 11, 20, 2})
	}
	for _, span := range []int64{3601, 6467, 7200} {
		h := s.Query(Window{From: 16000 - span, To: 16000, Trend: true})
		require.Equal(t, int(span+1), h.Count)
		require.Equal(t, 16000-float64(span)/2, h.Averages[0])
	}
}

func TestResourceArchiveRestart(t *testing.T) {
	cfg := &config.Config{
		Monitoring: config.MonitoringConfig{Interval: time.Second, Retention: 72 * time.Hour},
		Paths:      config.PathsConfig{DataDir: t.TempDir()}}
	root := cfg.Paths.DataDir
	first := NewServiceWithArchive(cfg, NewLocalArchive(root))
	require.NoError(t, first.Start(t.Context()))
	require.Eventually(t, func() bool { _, ok := first.Latest(); return ok }, 3*time.Second, 10*time.Millisecond)
	require.NoError(t, first.Stop(t.Context()))
	stored := first.GetHistory(time.Minute)
	require.NotEmpty(t, stored.CPU)
	files, err := filepath.Glob(filepath.Join(root, "monitoring", "resources", "v1", "??????????.bin"))
	require.NoError(t, err)
	require.NotEmpty(t, files)
	a := NewLocalArchive(root)
	var points []Reading
	require.NoError(t, a.Open(t.Context(), time.Now().Add(-time.Minute), func(p Reading) { points = append(points, p) }))
	require.NoError(t, a.Close())
	require.Len(t, points, len(stored.CPU))
	require.Equal(t, stored.CPU[0].Timestamp, points[0].Timestamp)
}

func BenchmarkTrendIncremental(b *testing.B) {
	s := NewMemoryStore(72*time.Hour, time.Second)
	for i := int64(0); i < 259200; i++ {
		s.upsert(Reading{i, float64(i % 73), float64(i % 31), float64(i % 91), 1})
	}
	cursor := int64(259194)
	w := Window{From: 0, To: 259199, Trend: true, Since: &cursor}
	b.ReportAllocs()
	for b.Loop() {
		s.Query(w)
	}
}
