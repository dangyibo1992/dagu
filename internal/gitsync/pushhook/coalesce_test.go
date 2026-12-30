// SPDX-License-Identifier: GPL-3.0-or-later

package pushhook

import (
	"context"
	"errors"
	"strconv"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestCoalescerCoalescesEventStorm(t *testing.T) {
	var calls int32
	started := make(chan int64, 8)
	gate := make(chan struct{}, 8)
	c, err := NewCoalescer(Options{
		Pull: func(ctx context.Context, projectID int64) error {
			atomic.AddInt32(&calls, 1)
			started <- projectID
			select {
			case <-gate:
				return nil
			case <-ctx.Done():
				return ctx.Err()
			}
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()

	if got := c.Submit(1, "event-0"); got != SubmitStarted {
		t.Fatalf("Submit = %v", got)
	}
	if id := <-started; id != 1 {
		t.Fatalf("started project = %d", id)
	}
	for i := 1; i < 200; i++ {
		if got := c.Submit(1, "event-"+strconv.Itoa(i)); got != SubmitQueued {
			t.Fatalf("Submit %d = %v", i, got)
		}
	}

	select {
	case id := <-started:
		t.Fatalf("unexpected concurrent pull for project %d", id)
	default:
	}

	gate <- struct{}{}
	if id := <-started; id != 1 {
		t.Fatalf("trailing started project = %d", id)
	}
	gate <- struct{}{}
	c.Wait()
	if n := atomic.LoadInt32(&calls); n != 2 {
		t.Fatalf("pulls = %d, want 2", n)
	}
}

func TestCoalescerDeduplicatesReplaysWithTTL(t *testing.T) {
	var calls int32
	now := time.Unix(1_700_000_000, 0)
	c, err := NewCoalescer(Options{
		Pull: func(context.Context, int64) error {
			atomic.AddInt32(&calls, 1)
			return nil
		},
		Now:      func() time.Time { return now },
		DedupTTL: time.Minute,
	})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()

	if got := c.Submit(1, "u1"); got != SubmitStarted {
		t.Fatalf("first Submit = %v", got)
	}
	c.Wait()
	if got := c.Submit(1, "u1"); got != SubmitDuplicate {
		t.Fatalf("replay Submit = %v", got)
	}
	c.Wait()
	if n := atomic.LoadInt32(&calls); n != 1 {
		t.Fatalf("pulls after replay = %d", n)
	}

	now = now.Add(2 * time.Minute)
	if got := c.Submit(1, "u1"); got != SubmitStarted {
		t.Fatalf("expired replay Submit = %v", got)
	}
	c.Wait()
	if n := atomic.LoadInt32(&calls); n != 2 {
		t.Fatalf("pulls after expiry = %d", n)
	}
}

func TestCoalescerBoundsDedupCount(t *testing.T) {
	var calls int32
	c, err := NewCoalescer(Options{
		Pull: func(context.Context, int64) error {
			atomic.AddInt32(&calls, 1)
			return nil
		},
		DedupTTL: time.Hour,
		MaxDedup: 2,
	})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()

	for _, uuid := range []string{"a", "b", "c"} {
		if got := c.Submit(1, uuid); got != SubmitStarted {
			t.Fatalf("Submit %q = %v", uuid, got)
		}
		c.Wait()
	}
	if got := c.Submit(1, "c"); got != SubmitDuplicate {
		t.Fatalf("latest replay = %v", got)
	}
	if got := c.Submit(1, "a"); got != SubmitStarted {
		t.Fatalf("evicted event = %v", got)
	}
	c.Wait()
}

func TestCoalescerRecoversFromFailure(t *testing.T) {
	var calls int32
	started := make(chan int64, 8)
	gate := make(chan struct{}, 8)
	c, err := NewCoalescer(Options{
		Pull: func(ctx context.Context, projectID int64) error {
			started <- projectID
			select {
			case <-gate:
			case <-ctx.Done():
				return ctx.Err()
			}
			if atomic.AddInt32(&calls, 1) == 1 {
				return errors.New("pull failed")
			}
			return nil
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()

	if got := c.Submit(1, "e1"); got != SubmitStarted {
		t.Fatalf("Submit = %v", got)
	}
	<-started
	if got := c.Submit(1, "e2"); got != SubmitQueued {
		t.Fatalf("Submit trailing = %v", got)
	}
	gate <- struct{}{}
	if id := <-started; id != 1 {
		t.Fatalf("trailing project = %d", id)
	}
	gate <- struct{}{}
	c.Wait()
	if n := atomic.LoadInt32(&calls); n != 2 {
		t.Fatalf("pulls after failure = %d", n)
	}

	if got := c.Submit(1, "e2"); got != SubmitDuplicate {
		t.Fatalf("replay of successful trailing event = %v", got)
	}
	if got := c.Submit(1, "e1"); got != SubmitStarted {
		t.Fatalf("replay of failed event = %v", got)
	}
	<-started
	gate <- struct{}{}
	c.Wait()
	if n := atomic.LoadInt32(&calls); n != 3 {
		t.Fatalf("pulls after recovery = %d", n)
	}
	if got := c.Submit(1, "e1"); got != SubmitDuplicate {
		t.Fatalf("replay after recovery = %v", got)
	}
}

func TestCoalescerReplayAfterPanic(t *testing.T) {
	var calls int
	c, err := NewCoalescer(Options{
		MaxDedup: 2,
		Pull: func(context.Context, int64) error {
			calls++
			if calls == 2 {
				panic("pull interrupted")
			}
			return nil
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	c.Submit(1, "a")
	c.Wait()
	c.Submit(2, "a")
	c.Wait()
	if got := c.Submit(1, "a"); got != SubmitDuplicate {
		t.Fatalf("replay in unaffected project = %v", got)
	}
	if got := c.Submit(2, "a"); got != SubmitStarted {
		t.Fatalf("replay after panic = %v", got)
	}
	c.Wait()
	if got := c.Submit(2, "a"); got != SubmitDuplicate {
		t.Fatalf("replay after success = %v", got)
	}
}

func TestCoalescerTrailingFailure(t *testing.T) {
	gate := make(chan struct{})
	var calls int
	c, err := NewCoalescer(Options{
		Pull: func(ctx context.Context, _ int64) error {
			calls++
			select {
			case <-gate:
			case <-ctx.Done():
				return ctx.Err()
			}
			if calls == 2 {
				return errors.New("trailing pull failed")
			}
			return nil
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	if got := c.Submit(1, "a"); got != SubmitStarted {
		t.Fatalf("first Submit = %v", got)
	}
	for _, id := range []string{"b", "c"} {
		if got := c.Submit(1, id); got != SubmitQueued {
			t.Fatalf("trailing Submit %q = %v", id, got)
		}
		if got := c.Submit(1, id); got != SubmitDuplicate {
			t.Fatalf("queued replay %q = %v", id, got)
		}
	}
	close(gate)
	c.Wait()
	if calls != 2 {
		t.Fatalf("pulls = %d, want 2", calls)
	}
	if got := c.Submit(1, "a"); got != SubmitDuplicate {
		t.Fatalf("successful event replay = %v", got)
	}
	for _, id := range []string{"b", "c"} {
		if got := c.Submit(1, id); got != SubmitStarted {
			t.Fatalf("failed trailing replay %q = %v", id, got)
		}
		c.Wait()
	}
}

// A failed pull must not invalidate a newer delivery with the same UUID.
func TestCoalescerReplacedEvent(t *testing.T) {
	for _, tc := range []string{"expiry", "eviction"} {
		t.Run(tc, func(t *testing.T) {
			now := time.Unix(1_700_000_000, 0)
			gate := make(chan struct{})
			var calls int
			c, err := NewCoalescer(Options{
				MaxDedup: 1,
				Now:      func() time.Time { return now },
				Pull: func(ctx context.Context, _ int64) error {
					calls++
					if calls == 1 {
						select {
						case <-gate:
							return errors.New("first pull failed")
						case <-ctx.Done():
							return ctx.Err()
						}
					}
					return nil
				},
			})
			if err != nil {
				t.Fatal(err)
			}
			defer c.Close()
			c.Submit(1, "a")
			if tc == "expiry" {
				now = now.Add(time.Hour)
			} else {
				c.Submit(1, "b")
			}
			if got := c.Submit(1, "a"); got != SubmitQueued {
				t.Fatalf("replacement = %v", got)
			}
			close(gate)
			c.Wait()
			if got := c.Submit(1, "a"); got != SubmitDuplicate {
				t.Fatalf("replacement replay = %v", got)
			}
		})
	}
}

func TestCoalescerSeparatesRepositories(t *testing.T) {
	var mu sync.Mutex
	perProject := make(map[int64]int)
	started := make(chan int64, 8)
	gate := make(chan struct{}, 8)
	c, err := NewCoalescer(Options{
		Pull: func(ctx context.Context, projectID int64) error {
			mu.Lock()
			perProject[projectID]++
			mu.Unlock()
			started <- projectID
			select {
			case <-gate:
				return nil
			case <-ctx.Done():
				return ctx.Err()
			}
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()

	if got := c.Submit(1, "shared-uuid"); got != SubmitStarted {
		t.Fatalf("project 1 Submit = %v", got)
	}
	if id := <-started; id != 1 {
		t.Fatalf("started = %d", id)
	}
	if got := c.Submit(2, "shared-uuid"); got != SubmitStarted {
		t.Fatalf("project 2 Submit = %v", got)
	}
	if id := <-started; id != 2 {
		t.Fatalf("started = %d", id)
	}
	if got := c.Submit(1, "shared-uuid"); got != SubmitDuplicate {
		t.Fatalf("project 1 replay = %v", got)
	}
	if got := c.Submit(2, "shared-uuid"); got != SubmitDuplicate {
		t.Fatalf("project 2 replay = %v", got)
	}

	gate <- struct{}{}
	gate <- struct{}{}
	c.Wait()
	mu.Lock()
	defer mu.Unlock()
	if perProject[1] != 1 || perProject[2] != 1 {
		t.Fatalf("pulls per project = %v", perProject)
	}
}

func TestCoalescerBoundsGlobalConcurrency(t *testing.T) {
	var active, maxActive int32
	started := make(chan int64, 8)
	gate := make(chan struct{}, 8)
	c, err := NewCoalescer(Options{
		Pull: func(ctx context.Context, projectID int64) error {
			cur := atomic.AddInt32(&active, 1)
			for {
				prev := atomic.LoadInt32(&maxActive)
				if cur <= prev || atomic.CompareAndSwapInt32(&maxActive, prev, cur) {
					break
				}
			}
			started <- projectID
			select {
			case <-gate:
				atomic.AddInt32(&active, -1)
				return nil
			case <-ctx.Done():
				atomic.AddInt32(&active, -1)
				return ctx.Err()
			}
		},
		MaxConcurrent: 1,
	})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()

	if got := c.Submit(1, "p1-e1"); got != SubmitStarted {
		t.Fatalf("Submit = %v", got)
	}
	if id := <-started; id != 1 {
		t.Fatalf("started = %d", id)
	}
	if got := c.Submit(2, "p2-e1"); got != SubmitStarted {
		t.Fatalf("Submit = %v", got)
	}
	select {
	case id := <-started:
		t.Fatalf("project %d bypassed concurrency bound", id)
	case <-time.After(25 * time.Millisecond):
	}

	gate <- struct{}{}
	if id := <-started; id != 2 {
		t.Fatalf("second started = %d", id)
	}
	gate <- struct{}{}
	c.Wait()
	if got := atomic.LoadInt32(&maxActive); got != 1 {
		t.Fatalf("max active = %d, want 1", got)
	}
}

func TestCoalescerCloseCancelsAndDropsTrailing(t *testing.T) {
	var calls int32
	started := make(chan struct{}, 4)
	canceled := make(chan struct{}, 4)
	c, err := NewCoalescer(Options{
		Pull: func(ctx context.Context, projectID int64) error {
			atomic.AddInt32(&calls, 1)
			started <- struct{}{}
			<-ctx.Done()
			canceled <- struct{}{}
			return ctx.Err()
		},
	})
	if err != nil {
		t.Fatal(err)
	}

	if got := c.Submit(1, "e1"); got != SubmitStarted {
		t.Fatalf("Submit = %v", got)
	}
	<-started
	if got := c.Submit(1, "e2"); got != SubmitQueued {
		t.Fatalf("Submit trailing = %v", got)
	}
	c.Close()
	select {
	case <-canceled:
	default:
		t.Fatal("active pull was not canceled")
	}
	if n := atomic.LoadInt32(&calls); n != 1 {
		t.Fatalf("pulls after Close = %d, want 1", n)
	}
	if got := c.Submit(1, "e3"); got != SubmitClosed {
		t.Fatalf("Submit after Close = %v", got)
	}
	c.Close()
}

func TestCoalescerRejectsInvalidSubmit(t *testing.T) {
	c, err := NewCoalescer(Options{Pull: func(context.Context, int64) error { return nil }})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	if got := c.Submit(1, ""); got != SubmitInvalid {
		t.Fatalf("Submit empty uuid = %v", got)
	}
	if _, err := NewCoalescer(Options{}); err == nil {
		t.Fatal("expected error without Pull")
	}
}
