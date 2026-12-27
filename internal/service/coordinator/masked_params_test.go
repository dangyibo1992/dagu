// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package coordinator

import (
	"testing"

	"github.com/dagucloud/dagu/v2/internal/dispatch"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/proto/convert"
	coordinatorv1 "github.com/dagucloud/dagu/v2/proto/coordinator/v1"
	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

func TestRetryMaskedParams(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name                        string
		params, item                string
		masked, maskedItem, refused bool
	}{
		{"missing", "", "", true, false, true},
		{"blank", "  ", "", true, false, true},
		{"missing item", "key=fresh", "", false, true, true},
		{"item cannot replace params", "", "fresh", true, true, true},
		{"resolved", "key=fresh", "", true, false, false},
		{"resolved item only", "", "fresh", false, true, false},
		{"resolved both", "key=fresh", "fresh", true, true, false},
		{"literal mask", "", "", false, false, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			saved := &ir.DAGRunStatus{MaskedParams: tc.masked, MaskedParallelItem: tc.maskedItem, ParallelItem: "*******", ParamsList: []string{"key=old"}}
			if tc.masked {
				saved.ParamsList[0] = "key=*******"
			}
			// An existing bundle skips workspace preparation, never validation.
			client := &clientImpl{}
			err := client.prepareTaskWorkspace(t.Context(), &dispatch.DispatchTask{
				Operation: dispatch.DispatchOperationRetry, Params: tc.params, ParallelItem: tc.item, PreviousStatus: saved, WorkspaceBundleDigest: "staged",
			})
			if tc.refused {
				require.ErrorIs(t, err, ir.ErrMaskedParams)
			} else {
				require.NoError(t, err)
			}

			task := repeatTask("child")
			task.Operation = coordinatorv1.Operation_OPERATION_RETRY
			task.Params = tc.params
			task.ParallelItem = tc.item
			task.Definition = "params:\n  - key: default\n" + repeatDefinition
			task.PreviousStatus, err = convert.DAGRunStatusToProto(saved)
			require.NoError(t, err)
			_, err = taskDefinitionLoadOptionsWithParams(task)
			if tc.refused {
				require.ErrorIs(t, err, ir.ErrMaskedParams)
				f := newHoldFixture(t, 0)
				_, err = f.h.Dispatch(t.Context(), &coordinatorv1.DispatchRequest{Task: task})
				require.Equal(t, codes.InvalidArgument, status.Code(err))
				require.Nil(t, f.attempt("child"))
				return
			}
			require.NoError(t, err)
			attempt := &mockAttempt{}
			h := NewHandler(HandlerConfig{})
			require.NoError(t, h.writeInitialStatus(t.Context(), attempt, task, "child", ir.DAGRunRef{}, nil))
			initial, err := attempt.ReadStatus(t.Context())
			require.NoError(t, err)
			require.Equal(t, tc.masked, initial.MaskedParams)
			require.Equal(t, tc.maskedItem, initial.MaskedParallelItem)
			require.Empty(t, initial.ParallelItem)
			require.Empty(t, initial.Params)
			require.Empty(t, initial.ParamsList)
		})
	}
}

// A worker that predates MaskedParams may echo the fresh arguments in a
// report. Neither the saved status nor its outputs may publish them.
func TestReportStatusKeepsMaskedParams(t *testing.T) {
	t.Parallel()
	store := newMockDAGRunStore()
	h := NewHandler(HandlerConfig{DAGRunRepository: store.repository})
	ref := ir.DAGRunRef{Name: "etl", ID: "run-1"}
	attempt := store.addAttempt(ref, &ir.DAGRunStatus{
		Name: ref.Name, DAGRunID: ref.ID, AttemptID: "attempt-1", Status: ir.Running,
		MaskedParams: true, Params: "key=*******", ParamsList: []string{"key=*******"},
		MaskedParallelItem: true, ParallelItem: "*******",
	})
	result := "hello"
	protoStatus, err := convert.DAGRunStatusToProto(&ir.DAGRunStatus{
		Name: ref.Name, DAGRunID: ref.ID, AttemptID: "attempt-1", Status: ir.Succeeded,
		Params: "key=fresh", ParamsList: []string{"key=fresh"},
		ParallelItem: "fresh",
		Nodes:        []*ir.Node{{Step: ir.Step{Name: "fetch", Output: "RESULT"}, Status: ir.NodeSucceeded, OutputValue: &result}},
	})
	require.NoError(t, err)
	resp, err := h.ReportStatus(t.Context(), &coordinatorv1.ReportStatusRequest{Status: protoStatus})
	require.NoError(t, err)
	require.True(t, resp.Accepted, resp.Error)
	saved, err := attempt.ReadStatus(t.Context())
	require.NoError(t, err)
	require.True(t, saved.MaskedParams)
	require.True(t, saved.MaskedParallelItem)
	require.Equal(t, "*******", saved.ParallelItem)
	require.Equal(t, "key=*******", saved.Params)
	require.Equal(t, []string{"key=*******"}, saved.ParamsList)
	outputs, err := attempt.ReadOutputs(t.Context())
	require.NoError(t, err)
	require.NotNil(t, outputs)
	require.Equal(t, `["key=*******"]`, outputs.Metadata.Params)
}
