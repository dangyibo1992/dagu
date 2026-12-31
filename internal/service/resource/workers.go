// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package resource

import (
	"context"
	"encoding/base32"
	"math"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/dagucloud/dagu/v2/internal/cmn/logger"
	"github.com/dagucloud/dagu/v2/internal/cmn/logger/tag"
	"github.com/dagucloud/dagu/v2/internal/dispatch"
)

// SetWorkerSource connects the server to the coordinator's persisted heartbeats
// before Start. Standalone workers only collect their own metrics.
func (s *Service) SetWorkerSource(list func(context.Context) ([]dispatch.WorkerHeartbeatRecord, error)) {
	s.workers = &workerHistories{
		list:      list,
		retention: s.config.Monitoring.Retention,
		byID:      make(map[string]*workerHistory),
	}
	if a, ok := s.archive.(*localArchive); ok {
		s.workers.root = filepath.Join(a.dir, "workers")
	}
}

type workerHistories struct {
	list      func(context.Context) ([]dispatch.WorkerHeartbeatRecord, error)
	root      string
	retention time.Duration
	// Only run writes. Queries hold the lock just to select a store.
	mu   sync.RWMutex
	byID map[string]*workerHistory
}

type workerHistory struct {
	historyWriter
	store *MemoryStore
	last  int64
}

const workerPoll = 5 * time.Second

// Encode IDs as single path components even on case-insensitive filesystems.
var workerDir = base32.HexEncoding.WithPadding(base32.NoPadding)

func (w *workerHistories) run(ctx context.Context) {
	w.restore(ctx, time.Now())
	defer w.close(context.WithoutCancel(ctx))
	ticker := time.NewTicker(workerPoll)
	defer ticker.Stop()
	for {
		records, err := w.list(ctx)
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			logger.Warn(ctx, "Reading worker resource samples", tag.Error(err))
		}
		w.refresh(ctx, time.Now(), records)
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (w *workerHistories) restore(ctx context.Context, now time.Time) {
	if w.root == "" {
		return
	}
	dirs, err := os.ReadDir(w.root)
	if err != nil && !os.IsNotExist(err) {
		logger.Warn(ctx, "Listing worker resource history", tag.Error(err))
	}
	for _, dir := range dirs {
		if ctx.Err() != nil {
			return
		}
		if !dir.IsDir() {
			continue
		}
		id, err := workerDir.DecodeString(dir.Name())
		if err != nil || !dispatch.IsRemoteWorkerID(string(id)) || workerDir.EncodeToString(id) != dir.Name() {
			continue
		}
		h := w.open(ctx, string(id), now)
		if h.last == 0 {
			h.expire(ctx, now)
			continue
		}
		w.mu.Lock()
		w.byID[string(id)] = h
		w.mu.Unlock()
	}
}

func (w *workerHistories) open(ctx context.Context, id string, now time.Time) *workerHistory {
	h := &workerHistory{
		historyWriter: historyWriter{retention: w.retention},
		// Allocate the ring gradually, including when replaying a dense archive.
		store: NewMemoryStore(w.retention, max(workerPoll, w.retention/128)),
	}
	if w.root != "" {
		a := &localArchive{dir: filepath.Join(w.root, workerDir.EncodeToString([]byte(id)))}
		err := a.Open(ctx, now.Add(-w.retention), func(r Reading) {
			h.store.restore(r)
			h.last = r.Timestamp
		})
		if err == nil {
			h.archive = a
			h.prune(ctx)
		} else {
			logger.Warn(ctx, "Worker history unavailable, collecting in memory only", tag.Error(err))
		}
	}
	return h
}

func (w *workerHistories) refresh(ctx context.Context, now time.Time, records []dispatch.WorkerHeartbeatRecord) {
	cutoff := now.Add(-w.retention).Unix()
	for _, rec := range records {
		id, m := rec.WorkerID, rec.Machine
		ts := rec.LastHeartbeatTime().Unix()
		if !dispatch.IsRemoteWorkerID(id) || m == nil || ts < cutoff || ts > now.Unix() {
			continue
		}
		h := w.byID[id]
		if h != nil && ts < h.last {
			continue
		}
		// An absent metric is a gap, not a measurement of zero.
		p := Reading{Timestamp: ts, CPU: -1, Memory: -1, Disk: -1, Load: -1}
		var memTotal, memUsed, diskTotal, diskUsed uint64
		if m.CPUPercent != nil {
			p.CPU = metricValue(*m.CPUPercent)
		}
		if m.Memory != nil {
			p.Memory = metricValue(m.Memory.UsedPercent)
			memTotal, memUsed = m.Memory.TotalBytes, m.Memory.UsedBytes
		}
		if m.Disk != nil {
			p.Disk = metricValue(m.Disk.UsedPercent)
			diskTotal, diskUsed = m.Disk.TotalBytes, m.Disk.UsedBytes
		}
		if m.Load != nil {
			p.Load = metricValue(m.Load.Load1)
		}
		if max(p.CPU, p.Memory, p.Disk, p.Load) < 0 {
			continue
		}
		if h == nil {
			h = w.open(ctx, id, now)
			w.mu.Lock()
			w.byID[id] = h
			w.mu.Unlock()
		}
		// A repeated heartbeat can restore byte totals after restart but
		// must not create a new sample or make an offline worker look live.
		if ts >= h.last {
			h.store.record(p, memTotal, memUsed, diskTotal, diskUsed, true)
			if ts > h.last && h.archive != nil {
				h.pending = append(h.pending, p)
			}
			h.last = ts
		}
	}
	for id, h := range w.byID {
		if h.last < cutoff {
			w.mu.Lock()
			delete(w.byID, id)
			w.mu.Unlock()
			h.expire(ctx, now)
		} else if h.archive != nil {
			h.flush(ctx)
		}
	}
}

func metricValue(v float64) float64 {
	if v < 0 || math.IsNaN(v) || math.IsInf(v, 0) {
		return -1
	}
	return v
}

// Prune the final partial shard too. No future poll will visit a retired store.
func (h *workerHistory) expire(ctx context.Context, now time.Time) {
	if h.archive != nil {
		h.pending = nil
		if err := h.archive.Prune(ctx, now); err != nil {
			logger.Warn(ctx, "Pruning expired worker resource history", tag.Error(err))
		}
		h.close(ctx)
	}
}

func (h *workerHistory) close(ctx context.Context) {
	if h.archive != nil {
		h.flush(ctx)
		if err := h.archive.Close(); err != nil {
			logger.Warn(ctx, "Closing worker resource history", tag.Error(err))
		}
	}
}

func (w *workerHistories) close(ctx context.Context) {
	for _, h := range w.byID {
		h.close(ctx)
	}
}
