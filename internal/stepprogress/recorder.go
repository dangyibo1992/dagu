// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package stepprogress

import (
	"context"
	"io/fs"
	"sync"
	"time"
)

// RemoteSink lets a worker log factory accept an already masked snapshot.
// ReportStepProgress must not wait for a network call or retain the context.
type RemoteSink interface {
	ReportStepProgress(ctx context.Context, step string, history History)
}

const (
	updateInterval = time.Second / 2
	// Bound disk traffic even when every input line switches phases.
	transitionInterval = 50 * time.Millisecond
	// A step without a repeat limit can run for years (Spec 083).
	continuousAttempts = 10
)

// Recorder observes the two log streams of one attempt. A single writer
// coalesces notifications, so a slow disk never backs up the output pipe.
type Recorder struct {
	Stdout, Stderr       *Stream
	tracker              *Tracker
	updates, transitions chan struct{}
	stop, done           chan struct{}
	finish               sync.Once
	publish              func(History)
}

// NewRecorder resets progress before the executor starts. changed invalidates
// live run details after a successful write. warn is called at most once.
func NewRecorder(stdoutPath string, attempt int, mask func(string) string, warn func(error), changed func()) *Recorder {
	return newRecorder(stdoutPath, History{Attempt: attempt}, mask, warn, changed)
}

// NewContinuousRecorder keeps a rolling window for unbounded repeats. The
// runner already publishes periodic status changes for these steps. Avoid
// forcing a full status write on every execution of a short health check.
func NewContinuousRecorder(stdoutPath string, attempt int, mask func(string) string, warn func(error), changed func()) *Recorder {
	h := History{Attempt: attempt, EarliestAttempt: max(1, attempt-continuousAttempts+1)}
	return newRecorder(stdoutPath, h, mask, warn, changed)
}

func makeRecorder(mask func(string) string) *Recorder {
	r := &Recorder{
		updates:     make(chan struct{}, 1),
		transitions: make(chan struct{}, 1),
		stop:        make(chan struct{}),
		done:        make(chan struct{}),
	}
	r.tracker = NewTracker(mask, r.notify)
	r.Stdout, r.Stderr = r.tracker.Stream(), r.tracker.Stream()
	return r
}

// NewRemoteRecorder uses the same stream parser, mask, retention limits and
// coalescing as a local execution. The coordinator owns the output files.
func NewRemoteRecorder(attempt int, continuous bool, mask func(string) string, publish func(History)) *Recorder {
	r := makeRecorder(mask)
	r.publish = publish
	history := History{Attempt: attempt, Phases: []Phase{}}
	if continuous {
		history.EarliestAttempt = max(1, attempt-continuousAttempts+1)
	}
	if attempt > 1 {
		// Clear an earlier phase even when the next execution stays silent.
		history.Revision++
		publish(history)
	}
	go r.run("", history, false, nil, nil)
	return r
}

func newRecorder(stdoutPath string, history History, mask func(string) string, warn func(error), changed func()) *Recorder {
	r := makeRecorder(mask)
	if stdoutPath == "" || history.Attempt < 1 {
		if warn != nil {
			warn(fs.ErrInvalid)
		}
		close(r.done)
		return r
	}
	history.Phases = []Phase{}
	reset, err := beginAttempt(stdoutPath, history)
	if err != nil && warn != nil {
		warn(err)
		warn = nil
	}
	go r.run(stdoutPath, history, reset, warn, changed)
	return r
}

func (r *Recorder) notify(transition bool) {
	ch := r.updates
	if transition {
		ch = r.transitions
	}
	select {
	case ch <- struct{}{}:
	default:
	}
}

// Finish processes unterminated lines, closes any remaining phase, and
// flushes the last snapshot before the runner publishes its terminal state.
func (r *Recorder) Finish(canceled bool) {
	r.finish.Do(func() {
		r.Stdout.Finish()
		r.Stderr.Finish()
		r.tracker.Finish(canceled)
		close(r.stop)
		<-r.done
	})
}

func (r *Recorder) run(stdout string, history History, reset bool, warn func(error), changed func()) {
	defer close(r.done)
	path := snapshotPath(stdout, 0)
	save := func(final bool) {
		history.Phases, history.Truncated = r.tracker.Snapshot()
		if len(history.Phases) == 0 {
			return
		}
		if r.publish != nil {
			history.Revision++
			r.publish(history)
			return
		}
		if err := writeHistory(path, history); err != nil {
			if warn != nil {
				warn(err)
				warn = nil
			}
			return
		}
		if !final && changed != nil {
			changed()
		}
	}

	// Give a short continuous check time to finish. A single early phase
	// in a longer execution must still reach the page without a second event.
	if history.EarliestAttempt > 0 {
		timer := time.NewTimer(updateInterval)
		select {
		case <-r.stop:
			timer.Stop()
			save(true)
			return
		case <-timer.C:
		}
	}
	if reset && changed != nil {
		changed()
	}
	var last time.Time
	for {
		var interval time.Duration
		select {
		case <-r.stop:
			save(true)
			return
		case <-r.transitions:
			interval = transitionInterval
		case <-r.updates:
			interval = updateInterval
		}
		// While waiting for a numeric flush, a transition can bring it
		// forward. Leave subsequent update notifications coalesced.
		if delay := time.Until(last.Add(interval)); delay > 0 {
			timer := time.NewTimer(delay)
			var urgent <-chan struct{}
			if interval == updateInterval {
				urgent = r.transitions
			}
			select {
			case <-r.stop:
				timer.Stop()
				save(true)
				return
			case <-urgent:
				timer.Stop()
				r.notify(true)
				continue
			case <-timer.C:
			}
		}
		// The snapshot includes all input up to this point. Drain pending
		// signals before copying, so nothing written after it gets lost.
		select {
		case <-r.updates:
		default:
		}
		select {
		case <-r.transitions:
		default:
		}
		select {
		case <-r.stop:
			save(true)
			return
		default:
			save(false)
			last = time.Now()
		}
	}
}
