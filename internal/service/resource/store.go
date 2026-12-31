// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package resource

import (
	"sync"
	"time"
)

// MetricPoint represents a single data point for a metric
type MetricPoint struct {
	Timestamp int64   `json:"timestamp"`
	Value     float64 `json:"value"`
}

// ResourceHistory holds the history of resource usage
type ResourceHistory struct {
	WorkerIDs                    []string `json:"workerIds,omitempty"`
	Count, Offset, BucketSeconds int
	KeepFrom, ReplaceFrom        int64
	Averages                     [4]float64
	CPU                          []MetricPoint `json:"cpu"`
	Memory                       []MetricPoint `json:"memory"`
	Disk                         []MetricPoint `json:"disk"`
	Load                         []MetricPoint `json:"load"`
	MemoryTotalBytes             uint64        `json:"memoryTotalBytes"`
	MemoryUsedBytes              uint64        `json:"memoryUsedBytes"`
	DiskTotalBytes               uint64        `json:"diskTotalBytes"`
	DiskUsedBytes                uint64        `json:"diskUsedBytes"`
}

// Store defines the interface for storing resource metrics
type Store interface {
	Add(cpu, memory, disk, load float64, memTotal, memUsed, diskTotal, diskUsed uint64)
	GetHistory(duration time.Duration) *ResourceHistory
	// DiskUsedPercent returns the latest disk usage in percent, and false
	// before any disk usage has been recorded.
	DiskUsedPercent() (float64, bool)
}

// Reading stores all metrics for a single timestamp
type Reading struct {
	Timestamp int64
	CPU       float64
	Memory    float64
	Disk      float64
	Load      float64
}

// MemoryStore implements Store using a generic ring buffer
type MemoryStore struct {
	mu               sync.RWMutex
	buffer           *RingBuffer[Reading]
	retention        time.Duration
	sums             [][4]float64
	memoryTotalBytes uint64
	memoryUsedBytes  uint64
	diskTotalBytes   uint64
	diskUsedBytes    uint64
	diskUsedPercent  float64
}

var _ Store = (*MemoryStore)(nil)

// NewMemoryStore creates a MemoryStore configured for the given retention and sampling interval.
// Grow on demand for longer retention or when restoring denser readings.
func NewMemoryStore(retention, interval time.Duration) *MemoryStore {
	if interval <= 0 {
		interval = defaultMonitoringInterval
	}
	capacity := int(min(retention/interval, 72*3600)) + 10
	return &MemoryStore{
		retention: retention,
		buffer:    NewRingBuffer[Reading](capacity),
		sums:      make([][4]float64, capacity/blockSize),
	}
}

// Add writes a new data point. Zero allocations, O(1).
func (s *MemoryStore) Add(cpu, memory, disk, load float64, memTotal, memUsed, diskTotal, diskUsed uint64) {
	s.record(Reading{time.Now().Unix(), cpu, memory, disk, load}, memTotal, memUsed, diskTotal, diskUsed, false)
}

func (s *MemoryStore) record(p Reading, memTotal, memUsed, diskTotal, diskUsed uint64, unique bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if unique {
		s.upsert(p)
	} else {
		s.push(p)
	}
	s.memoryTotalBytes = memTotal
	s.memoryUsedBytes = memUsed
	s.diskTotalBytes = diskTotal
	s.diskUsedBytes = diskUsed
	s.diskUsedPercent = p.Disk
}

// DiskUsedPercent implements Store.
func (s *MemoryStore) DiskUsedPercent() (float64, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	// A failed disk read records a zero total.
	return s.diskUsedPercent, s.diskTotalBytes > 0
}

// Keep the ring ordered on restart, clock rollback and repeated seconds.
func (s *MemoryStore) upsert(p Reading) {
	r := s.buffer
	for r.count > 0 && r.at(r.count-1).Timestamp >= p.Timestamp {
		r.head = (r.head + len(r.buffer) - 1) % len(r.buffer)
		r.count--
	}
	if r.count == len(r.buffer) && r.at(0).Timestamp >= p.Timestamp-int64(s.retention/time.Second) {
		capacity := r.count * 2
		s.buffer = NewRingBuffer[Reading](capacity)
		s.sums = make([][4]float64, capacity/blockSize)
		r.ForEach(func(v *Reading) bool { s.push(*v); return true })
	}
	s.push(p)
}

func (s *MemoryStore) restore(p Reading) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.upsert(p)
}

// A complete physical block is immutable until its first entry rolls out of
// the ring. Queries read split blocks at the head and tail directly.
const blockSize = 256

func (s *MemoryStore) push(p Reading) {
	pos := s.buffer.head
	s.buffer.Push(p)
	if (pos+1)%blockSize != 0 {
		return
	}
	var sum [4]float64
	for _, point := range s.buffer.buffer[pos+1-blockSize : pos+1] {
		for j, v := range point.values() {
			sum[j] += v
		}
	}
	s.sums[pos/blockSize] = sum
}

func (s *MemoryStore) means(lo, hi int) [4]float64 {
	var sums [4]float64
	b := s.buffer
	for i := lo; i < hi; {
		pos := (b.head - b.count + len(b.buffer) + i) % len(b.buffer)
		if pos%blockSize == 0 && i+blockSize <= hi && pos+blockSize <= len(b.buffer) {
			for j, v := range s.sums[pos/blockSize] {
				sums[j] += v
			}
			i += blockSize
		} else {
			for j, v := range b.buffer[pos].values() {
				sums[j] += v
			}
			i++
		}
	}
	for i := range sums {
		sums[i] /= float64(hi - lo)
	}
	return sums
}
