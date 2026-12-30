// SPDX-License-Identifier: GPL-3.0-or-later

package pushhook

import (
	"context"
	"errors"
	"sync"
	"time"
)

const (
	defaultDedupTTL      = 10 * time.Minute
	defaultMaxDedup      = 4096
	defaultMaxConcurrent = 8
	maxUUIDKeyLen        = 256
)

// Options configures a Coalescer. Pull is required; the remaining fields have
// bounded defaults.
type Options struct {
	Pull          func(ctx context.Context, projectID int64) error
	Now           func() time.Time
	DedupTTL      time.Duration
	MaxDedup      int
	MaxConcurrent int
}

// SubmitStatus describes how a push event was handled by a Coalescer.
type SubmitStatus int

const (
	// SubmitStarted started a pull immediately.
	SubmitStarted SubmitStatus = iota
	// SubmitQueued merged the event into the single trailing pull.
	SubmitQueued
	// SubmitDuplicate ignored a replay of a UUID seen within the dedup TTL.
	SubmitDuplicate
	// SubmitInvalid rejected an event without a usable UUID.
	SubmitInvalid
	// SubmitClosed rejected an event after the Coalescer was closed.
	SubmitClosed
)

type dedupKey struct {
	projectID int64
	uuid      string
}

type dedupEntry struct {
	seen time.Time
	seq  uint64
}

type projectState struct {
	running  bool
	trailing bool
}

// Coalescer bounds concurrent pull work, deduplicates push events per project
// for a bounded time and count, and collapses event bursts into one trailing
// pull per project.
type Coalescer struct {
	opts   Options
	ctx    context.Context
	cancel context.CancelFunc
	sem    chan struct{}

	mu       sync.Mutex
	closed   bool
	seq      uint64
	dedup    map[dedupKey]dedupEntry
	projects map[int64]*projectState
	wg       sync.WaitGroup
}

// NewCoalescer creates a Coalescer. Call Close to cancel active pulls and wait
// for all work to stop.
func NewCoalescer(opts Options) (*Coalescer, error) {
	if opts.Pull == nil {
		return nil, errors.New("pushhook: Pull is required")
	}
	if opts.Now == nil {
		opts.Now = time.Now
	}
	if opts.DedupTTL <= 0 {
		opts.DedupTTL = defaultDedupTTL
	}
	if opts.MaxDedup <= 0 {
		opts.MaxDedup = defaultMaxDedup
	}
	if opts.MaxConcurrent <= 0 {
		opts.MaxConcurrent = defaultMaxConcurrent
	}
	ctx, cancel := context.WithCancel(context.Background())
	return &Coalescer{
		opts:     opts,
		ctx:      ctx,
		cancel:   cancel,
		sem:      make(chan struct{}, opts.MaxConcurrent),
		dedup:    make(map[dedupKey]dedupEntry),
		projects: make(map[int64]*projectState),
	}, nil
}

// Submit records a validated push event for projectID. It never blocks on pull
// work. Duplicate UUIDs within the dedup TTL are ignored; events arriving for a
// project with an active pull are merged into at most one trailing pull.
func (c *Coalescer) Submit(projectID int64, eventUUID string) SubmitStatus {
	c.mu.Lock()
	defer c.mu.Unlock()

	if c.closed {
		return SubmitClosed
	}
	if eventUUID == "" || len(eventUUID) > maxUUIDKeyLen {
		return SubmitInvalid
	}

	now := c.opts.Now()
	key := dedupKey{projectID: projectID, uuid: eventUUID}
	if entry, ok := c.dedup[key]; ok {
		if now.Sub(entry.seen) < c.opts.DedupTTL {
			return SubmitDuplicate
		}
		delete(c.dedup, key)
	}
	c.recordDedupLocked(key, now)

	st := c.projects[projectID]
	if st != nil && st.running {
		st.trailing = true
		return SubmitQueued
	}
	if st == nil {
		st = &projectState{}
		c.projects[projectID] = st
	}
	c.startLocked(projectID, st)
	return SubmitStarted
}

// Wait blocks until all currently started pull workers have finished. Do not
// call it concurrently with Submit.
func (c *Coalescer) Wait() {
	c.wg.Wait()
}

// Close cancels active pulls, drops pending trailing work and waits for all
// workers to exit. It is safe to call more than once.
func (c *Coalescer) Close() {
	c.mu.Lock()
	if !c.closed {
		c.closed = true
		c.cancel()
	}
	c.mu.Unlock()
	c.wg.Wait()
}

func (c *Coalescer) recordDedupLocked(key dedupKey, now time.Time) {
	if len(c.dedup) >= c.opts.MaxDedup {
		for k, entry := range c.dedup {
			if now.Sub(entry.seen) >= c.opts.DedupTTL {
				delete(c.dedup, k)
			}
		}
		for len(c.dedup) >= c.opts.MaxDedup {
			var oldestKey dedupKey
			var oldest dedupEntry
			first := true
			for k, entry := range c.dedup {
				if first || entry.seen.Before(oldest.seen) ||
					(entry.seen.Equal(oldest.seen) && entry.seq < oldest.seq) {
					oldestKey, oldest, first = k, entry, false
				}
			}
			delete(c.dedup, oldestKey)
		}
	}
	c.seq++
	c.dedup[key] = dedupEntry{seen: now, seq: c.seq}
}

func (c *Coalescer) startLocked(projectID int64, st *projectState) {
	st.running = true
	c.wg.Add(1)
	go c.worker(projectID, st)
}

func (c *Coalescer) worker(projectID int64, st *projectState) {
	defer c.wg.Done()
	for {
		_ = c.pullOnce(projectID)

		c.mu.Lock()
		if c.closed || c.ctx.Err() != nil {
			st.running = false
			st.trailing = false
			c.dropProjectLocked(projectID, st)
			c.mu.Unlock()
			return
		}
		if st.trailing {
			st.trailing = false
			c.mu.Unlock()
			continue
		}
		st.running = false
		c.dropProjectLocked(projectID, st)
		c.mu.Unlock()
		return
	}
}

func (c *Coalescer) dropProjectLocked(projectID int64, st *projectState) {
	if cur, ok := c.projects[projectID]; ok && cur == st {
		delete(c.projects, projectID)
	}
}

func (c *Coalescer) pullOnce(projectID int64) (err error) {
	select {
	case c.sem <- struct{}{}:
		defer func() { <-c.sem }()
	case <-c.ctx.Done():
		return c.ctx.Err()
	}
	defer func() {
		if r := recover(); r != nil {
			err = errors.New("pushhook: pull panicked")
		}
	}()
	return c.opts.Pull(c.ctx, projectID)
}
