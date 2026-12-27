// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package coordreport

import (
	"context"
	"encoding/json"
	"slices"
	"sync"
	"time"

	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/stepprogress"
	coordinatorv1 "github.com/dagucloud/dagu/v2/proto/coordinator/v1"
	"google.golang.org/grpc/codes"
	grpcstatus "google.golang.org/grpc/status"
	"google.golang.org/protobuf/proto"
)

// Leave room for project routing metadata below gRPC's default 4 MiB.
const maxAttachedBytes = (4 << 20) - 4096

type pendingSnapshot struct {
	frame   *coordinatorv1.StepProgressSnapshot
	attempt int
	bytes   int
}

func sameStep(a, b *coordinatorv1.StepProgressSnapshot) bool {
	return a.DagName == b.DagName && a.DagRunId == b.DagRunId &&
		a.AttemptId == b.AttemptId && a.StepName == b.StepName
}

// A task's reporter also serves inline descendants. Only the latest snapshot
// per step execution needs retransmission. Keep earlier executions until ack.
type progressQueue struct {
	mu      sync.Mutex
	pending []pendingSnapshot
	bytes   int
	cancel  context.CancelFunc
	closed  bool
}

// CloseProgress ends the sender on task exit even if the coordinator is down.
func (p *StatusPusher) CloseProgress() {
	q := &p.progress
	q.mu.Lock()
	defer q.mu.Unlock()
	q.closed = true
	if q.cancel != nil {
		q.cancel()
	}
	q.pending = nil
	q.bytes = 0
}

// QueueProgress receives the immutable masked snapshot from the recorder.
// The caller never waits for the coordinator or a pending transmission.
func (p *StatusPusher) QueueProgress(frame *coordinatorv1.StepProgressSnapshot, history stepprogress.History) {
	data, err := json.Marshal(history)
	if err != nil || len(data) > stepprogress.MaxRemoteBytes {
		return
	}
	frame.HistoryJson = data
	frame.ClaimKey = p.claimKey
	entry := pendingSnapshot{frame: frame, attempt: history.Attempt, bytes: proto.Size(frame) + 8}
	if entry.bytes > stepprogress.MaxBatchBytes {
		return
	}
	q := &p.progress
	q.mu.Lock()
	defer q.mu.Unlock()
	if q.closed {
		return
	}
	for i, older := range q.pending {
		if older.attempt == entry.attempt && sameStep(older.frame, frame) {
			q.remove(i)
			break
		}
	}
	for len(q.pending) >= stepprogress.MaxBatchSnapshots || q.bytes+entry.bytes > stepprogress.MaxBatchBytes {
		q.remove(0)
	}
	q.pending = append(q.pending, entry)
	q.bytes += entry.bytes
	if q.cancel == nil {
		ctx, cancel := context.WithCancel(context.Background())
		q.cancel = cancel
		go p.sendProgress(ctx)
	}
}

// A step can briefly report before its status has reached the coordinator.
// Let ready steps proceed, keeping retries for each step in execution order.
func (q *progressQueue) deferStep(frame *coordinatorv1.StepProgressSnapshot) {
	q.mu.Lock()
	defer q.mu.Unlock()
	if len(q.pending) < 2 || q.pending[0].frame != frame {
		return
	}
	slices.SortStableFunc(q.pending, func(a, b pendingSnapshot) int {
		x, y := sameStep(a.frame, frame), sameStep(b.frame, frame)
		switch {
		case x == y:
			return 0
		case x:
			return 1
		default:
			return -1
		}
	})
}

func (q *progressQueue) remove(i int) {
	q.bytes -= q.pending[i].bytes
	q.pending = slices.Delete(q.pending, i, i+1)
}

// ack drops only the exact versions sent. A newer revision can arrive while
// the RPC is in flight and must survive its predecessor's acknowledgment.
func (q *progressQueue) ack(frames []*coordinatorv1.StepProgressSnapshot) {
	q.mu.Lock()
	defer q.mu.Unlock()
	for i := len(q.pending) - 1; i >= 0; i-- {
		if slices.Contains(frames, q.pending[i].frame) {
			q.remove(i)
		}
	}
}

// A status-less report can only store progress. It cannot end a run or
// refresh a lease. An older coordinator rejects it as a missing status.
func (p *StatusPusher) sendProgress(ctx context.Context) {
	q := &p.progress
	for {
		q.mu.Lock()
		if q.closed || len(q.pending) == 0 {
			q.cancel()
			q.cancel = nil
			q.mu.Unlock()
			return
		}
		frame := q.pending[0].frame
		q.mu.Unlock()
		req := &coordinatorv1.ReportStatusRequest{
			WorkerId: p.workerID, OwnerCoordinatorId: p.owner.ID,
			StepProgressSnapshots: []*coordinatorv1.StepProgressSnapshot{frame},
		}
		rpcCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
		resp, err := p.report(rpcCtx, req)
		cancel()
		if resp.GetStepProgressAccepted() {
			q.ack(req.StepProgressSnapshots)
			continue
		}
		if grpcstatus.Code(err) == codes.InvalidArgument {
			p.CloseProgress()
			return
		}
		q.deferStep(frame)
		// Back off a disconnected transport. A snapshot sent before the
		// run's first status can also be refused until its step is known.
		select {
		case <-ctx.Done():
			return
		case <-time.After(500 * time.Millisecond):
		}
	}
}

// attachProgress piggybacks any unacknowledged frames on the last status
// before its lease is released. Progress never makes a large status unsendable.
func (p *StatusPusher) attachProgress(req *coordinatorv1.ReportStatusRequest, status ir.DAGRunStatus) {
	if !status.Status.IsTerminal() && status.Status != ir.Waiting && status.Status != ir.Queued {
		return
	}
	q := &p.progress
	q.mu.Lock()
	defer q.mu.Unlock()
	if len(q.pending) == 0 {
		return
	}
	remaining := maxAttachedBytes - proto.Size(req)
	for _, entry := range q.pending {
		f := entry.frame
		if f.DagName == status.Name && f.DagRunId == status.DAGRunID && f.AttemptId == status.AttemptID && entry.bytes <= remaining {
			req.StepProgressSnapshots = append(req.StepProgressSnapshots, f)
			remaining -= entry.bytes
		}
	}
}

func (p *StatusPusher) report(ctx context.Context, req *coordinatorv1.ReportStatusRequest) (*coordinatorv1.ReportStatusResponse, error) {
	if p.owner.Host != "" {
		return p.client.ReportStatusTo(ctx, p.owner, req)
	}
	return p.client.ReportStatus(ctx, req)
}
