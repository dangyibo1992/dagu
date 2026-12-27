// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package coordreport_test

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/service/worker/coordreport"
	"github.com/dagucloud/dagu/v2/internal/stepprogress"
	coordinatorv1 "github.com/dagucloud/dagu/v2/proto/coordinator/v1"
	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/proto"
)

func queueProgress(p *coordreport.StatusPusher, step string, rev uint64) {
	p.QueueProgress(&coordinatorv1.StepProgressSnapshot{
		DagName: "patch", DagRunId: "r", AttemptId: "a", StepName: step,
	}, stepprogress.History{Attempt: 1, Revision: rev})
}

func TestStepProgressSlowConsumerAndFinalStatus(t *testing.T) {
	started := make(chan struct{}, 1)
	stopped := make(chan struct{}, 1)
	var final *coordinatorv1.ReportStatusRequest
	client := &mockCoordinatorClient{reportStatusFunc: func(ctx context.Context, req *coordinatorv1.ReportStatusRequest) (*coordinatorv1.ReportStatusResponse, error) {
		if req.Status == nil {
			started <- struct{}{}
			<-ctx.Done()
			stopped <- struct{}{}
			return nil, ctx.Err()
		}
		final = req
		return &coordinatorv1.ReportStatusResponse{Accepted: true, StepProgressAccepted: true}, nil
	}}
	p := coordreport.NewStatusPusher(client, "worker", "claim")
	defer p.CloseProgress()
	queueProgress(p, "first", 1)
	select {
	case <-started:
	case <-time.After(3 * time.Second):
		t.Fatal("no progress request")
	}
	for i := range 100 {
		queueProgress(p, fmt.Sprintf("step-%d", i), 1)
	}
	queueProgress(p, "step-99", 2)
	require.NoError(t, p.Push(t.Context(), ir.DAGRunStatus{Name: "patch", DAGRunID: "r", AttemptID: "a", Status: ir.Succeeded}))
	require.NotNil(t, final)
	require.True(t, final.StepProgressSupported)
	require.Len(t, final.StepProgressSnapshots, 64)
	require.Less(t, proto.Size(final), 4<<20)
	last := final.StepProgressSnapshots[63]
	require.Equal(t, "step-99", last.StepName)
	require.Equal(t, "claim", last.ClaimKey)
	require.Contains(t, string(last.HistoryJson), `"revision":2`)
	p.CloseProgress()
	select {
	case <-stopped:
	case <-time.After(time.Second):
		t.Fatal("task exit did not cancel progress sender")
	}
}

func TestStepProgressAcknowledgesOnlySentRevision(t *testing.T) {
	requests := make(chan *coordinatorv1.ReportStatusRequest, 3)
	proceed := make(chan struct{})
	client := &mockCoordinatorClient{reportStatusFunc: func(ctx context.Context, req *coordinatorv1.ReportStatusRequest) (*coordinatorv1.ReportStatusResponse, error) {
		requests <- req
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-proceed:
		}
		return &coordinatorv1.ReportStatusResponse{Accepted: true, StepProgressAccepted: true}, nil
	}}
	p := coordreport.NewStatusPusher(client, "worker", "claim")
	defer p.CloseProgress()
	wait := func(rev int) {
		t.Helper()
		select {
		case req := <-requests:
			require.Nil(t, req.Status)
			require.Len(t, req.StepProgressSnapshots, 1)
			require.Contains(t, string(req.StepProgressSnapshots[0].HistoryJson), fmt.Sprintf(`"revision":%d`, rev))
		case <-time.After(3 * time.Second):
			t.Fatal("missing snapshot")
		}
	}
	queueProgress(p, "patch", 1)
	wait(1)
	queueProgress(p, "patch", 2)
	queueProgress(p, "patch", 3)
	close(proceed)
	wait(3)
}

func TestStepProgressOldCoordinator(t *testing.T) {
	rejected := make(chan struct{}, 1)
	client := &mockCoordinatorClient{reportStatusFunc: func(_ context.Context, req *coordinatorv1.ReportStatusRequest) (*coordinatorv1.ReportStatusResponse, error) {
		if req.Status == nil {
			rejected <- struct{}{}
			return nil, status.Error(codes.InvalidArgument, "status is required")
		}
		return &coordinatorv1.ReportStatusResponse{Accepted: true}, nil
	}}
	p := coordreport.NewStatusPusher(client, "worker", "claim")
	defer p.CloseProgress()
	queueProgress(p, "patch", 1)
	select {
	case <-rejected:
	case <-time.After(3 * time.Second):
		t.Fatal("no progress request")
	}
	require.NoError(t, p.Push(t.Context(), ir.DAGRunStatus{Name: "patch", DAGRunID: "r", AttemptID: "a", Status: ir.Succeeded}))
}

func TestStepProgressDoesNotBlockTerminalStatusOnSmallMessageLimit(t *testing.T) {
	attempts := 0
	client := &mockCoordinatorClient{reportStatusFunc: func(ctx context.Context, req *coordinatorv1.ReportStatusRequest) (*coordinatorv1.ReportStatusResponse, error) {
		if req.Status == nil {
			<-ctx.Done()
			return nil, ctx.Err()
		}
		attempts++
		if len(req.StepProgressSnapshots) != 0 {
			return nil, status.Error(codes.ResourceExhausted, "message too large")
		}
		return &coordinatorv1.ReportStatusResponse{Accepted: true}, nil
	}}
	p := coordreport.NewStatusPusher(client, "worker", "claim")
	defer p.CloseProgress()
	queueProgress(p, "patch", 1)
	require.NoError(t, p.Push(t.Context(), ir.DAGRunStatus{Name: "patch", DAGRunID: "r", AttemptID: "a", Status: ir.Succeeded}))
	require.Equal(t, 2, attempts)
}
