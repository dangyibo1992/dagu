// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package resource

import (
	"slices"
	"sort"
	"time"
)

// Window uses inclusive Unix seconds. Limit selects raw pagination instead of a trend.
type Window struct {
	WorkerID      string
	From, To      int64
	Since, Anchor *int64
	Offset, Limit int
	Trend         bool
}

func (s *Service) Query(w Window) *ResourceHistory {
	store := s.store
	var ids []string
	if w.WorkerID != "" {
		store = nil
	}
	if s.workers != nil {
		s.workers.mu.RLock()
		if h := s.workers.byID[w.WorkerID]; h != nil {
			store = h.store
		}
		if w.Trend {
			for id := range s.workers.byID {
				ids = append(ids, id)
			}
		}
		s.workers.mu.RUnlock()
		slices.Sort(ids)
	}
	h := &ResourceHistory{}
	if store != nil {
		h = store.Query(w)
	}
	h.WorkerIDs = ids
	return h
}

// No reduction through one hour. For longer ranges, bound the number of
// aligned buckets while retaining up to ten distinct instants per bucket.
func bucketWidth(seconds int64) int64 {
	switch {
	case seconds <= 3600:
		return 0
	case seconds <= 90*60:
		return 3
	case seconds <= 2*3600:
		return 5
	case seconds <= 3*3600:
		return 10
	case seconds <= 6*3600:
		return 20
	case seconds <= 12*3600:
		return 30
	case seconds <= 24*3600:
		return 60
	case seconds <= 48*3600:
		return 120
	case seconds <= 72*3600:
		return 180
	default:
		return (seconds + 1439) / 1440
	}
}

func (r *RingBuffer[T]) at(i int) T {
	return r.buffer[(r.head-r.count+len(r.buffer)+i)%len(r.buffer)]
}

func (p Reading) values() [4]float64 { return [4]float64{p.CPU, p.Memory, p.Disk, p.Load} }

func (s *MemoryStore) Query(w Window) *ResourceHistory {
	s.mu.RLock()
	defer s.mu.RUnlock()
	buf := s.buffer
	h := &ResourceHistory{MemoryTotalBytes: s.memoryTotalBytes, MemoryUsedBytes: s.memoryUsedBytes, DiskTotalBytes: s.diskTotalBytes, DiskUsedBytes: s.diskUsedBytes}
	lo := sort.Search(buf.Len(), func(i int) bool { return buf.at(i).Timestamp >= w.From })
	hi := sort.Search(buf.Len(), func(i int) bool { return buf.at(i).Timestamp > w.To })
	if hi <= lo {
		return h
	}
	h.Count = hi - lo
	var width int64
	if w.Limit > 0 {
		offset := w.Offset
		if w.Anchor != nil {
			n := sort.Search(h.Count, func(i int) bool { return buf.at(lo+i).Timestamp > *w.Anchor })
			offset = (h.Count - max(n, 1)) / w.Limit * w.Limit
		}
		h.Offset = min(offset, (h.Count-1)/w.Limit*w.Limit)
		hi -= h.Offset
		lo = max(lo, hi-w.Limit)
	} else if w.Trend {
		width = bucketWidth(w.To - w.From)
		h.BucketSeconds = int(width)
		// Refresh both partial buckets. Complete buckets between them are immutable.
		if w.Since != nil && *w.Since >= w.From && *w.Since <= buf.at(hi-1).Timestamp {
			h.KeepFrom = w.From
			h.ReplaceFrom = *w.Since
			if width > 0 {
				h.KeepFrom = (w.From + width - 1) / width * width
				h.ReplaceFrom = *w.Since / width * width
			}
			if h.KeepFrom >= h.ReplaceFrom {
				h.KeepFrom, h.ReplaceFrom = 0, 0
			}
		}
	}
	if width == 0 {
		if h.ReplaceFrom != 0 {
			lo += sort.Search(hi-lo, func(i int) bool { return buf.at(lo+i).Timestamp >= h.ReplaceFrom })
		}
		h.reserve(hi - lo)
		for i := lo; i < hi; i++ {
			h.add(buf.at(i))
		}
		return h
	}
	h.reserve(min(hi-lo, longestReply(width, w, h)))
	var counts [4]int
	if w.WorkerID == "" {
		h.Averages = s.means(lo, hi)
	}
	for i := lo; i < hi; {
		t := buf.at(i).Timestamp
		boundary := (t/width + 1) * width
		reuse := t >= h.KeepFrom && t < h.ReplaceFrom
		if reuse && w.WorkerID == "" {
			i += sort.Search(hi-i, func(j int) bool { return buf.at(i+j).Timestamp >= h.ReplaceFrom })
			continue
		}
		var chosen [10]int
		values := buf.at(i).values()
		low, high := values, values
		for j := range chosen {
			chosen[j] = i
		}
		for ; i < hi; i++ {
			p := buf.at(i)
			if p.Timestamp >= boundary {
				break
			}
			for j, v := range p.values() {
				if w.WorkerID != "" {
					if v < 0 {
						continue
					}
					h.Averages[j] += v
					counts[j]++
				}
				if v < low[j] || low[j] < 0 {
					low[j] = v
					chosen[2*j+1] = i
				}
				if v > high[j] {
					high[j] = v
					chosen[2*j+2] = i
				}
			}
		}
		if reuse {
			continue
		}
		chosen[9] = i - 1
		slices.Sort(chosen[:])
		for _, k := range slices.Compact(chosen[:]) {
			h.add(buf.at(k))
		}
	}
	for i, n := range counts {
		if n > 0 {
			h.Averages[i] /= float64(n)
		}
	}
	return h
}

func longestReply(width int64, w Window, h *ResourceHistory) int {
	return int(10 * ((w.To-w.From-max(0, h.ReplaceFrom-h.KeepFrom))/width + 3))
}

func (h *ResourceHistory) reserve(n int) {
	h.CPU = make([]MetricPoint, 0, n)
	h.Memory = make([]MetricPoint, 0, n)
	h.Disk = make([]MetricPoint, 0, n)
	h.Load = make([]MetricPoint, 0, n)
}

func (h *ResourceHistory) add(p Reading) {
	if p.CPU >= 0 {
		h.CPU = append(h.CPU, MetricPoint{p.Timestamp, p.CPU})
	}
	if p.Memory >= 0 {
		h.Memory = append(h.Memory, MetricPoint{p.Timestamp, p.Memory})
	}
	if p.Disk >= 0 {
		h.Disk = append(h.Disk, MetricPoint{p.Timestamp, p.Disk})
	}
	if p.Load >= 0 {
		h.Load = append(h.Load, MetricPoint{p.Timestamp, p.Load})
	}
}

func (s *MemoryStore) GetHistory(duration time.Duration) *ResourceHistory {
	now := time.Now()
	return s.Query(Window{From: now.Add(-duration).Unix(), To: now.Unix()})
}
