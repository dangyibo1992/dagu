// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package worker_test

import (
	"context"
	"errors"
	"testing"

	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/service/worker"
	coordinatorv1 "github.com/dagucloud/dagu/v2/proto/coordinator/v1"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTaskFailureMasksParentSecrets(t *testing.T) {
	t.Parallel()
	for _, report := range []func(context.Context, *coordinatorv1.Task, ir.DAGRunRef, ir.DAGRunRef, error, string) (*ir.DAGRunStatus, error){
		worker.ReportTaskLoadFailureStatusForTest, worker.ReportTaskInitFailureStatusForTest,
	} {
		task := &coordinatorv1.Task{
			Target: "child", DagRunId: "run-1", AttemptId: "attempt-1",
			ParentSecrets: []string{`a<"b`},
			Params:        `TOKEN="a<\"b"`, ParallelItem: `{"key":"a\u003c\"b"}`,
		}
		failure := errors.New(`failed to resolve a<"b`)
		parent := ir.NewDAGRunRef("parent", "parent-run")
		status, err := report(t.Context(), task, parent, parent, failure, "")
		require.NoError(t, err)
		assert.Equal(t, `TOKEN="*******"`, status.Params)
		assert.True(t, status.MaskedParams)
		assert.True(t, status.MaskedParallelItem)
		assert.Equal(t, `{"key":"*******"}`, status.ParallelItem)
		assert.Equal(t, "failed to resolve *******", status.Error)
		assert.Equal(t, `TOKEN="a<\"b"`, task.Params)
		assert.Equal(t, `{"key":"a\u003c\"b"}`, task.ParallelItem)

		task.Params = "REGION=east"
		status, err = report(t.Context(), task, parent, parent, failure, "")
		require.NoError(t, err)
		assert.False(t, status.MaskedParams)
		assert.True(t, status.MaskedParallelItem)
		assert.Equal(t, "REGION=east", status.Params)
		assert.Equal(t, `{"key":"*******"}`, status.ParallelItem)
	}
}

func TestReportTaskLoadFailurePreservesProfileName(t *testing.T) {
	t.Parallel()

	status, err := worker.ReportTaskLoadFailureStatusForTest(
		context.Background(),
		&coordinatorv1.Task{
			Target:      "child",
			DagRunId:    "run-1",
			AttemptId:   "attempt-1",
			Params:      "ENV=prod",
			TriggerType: "manual",
		},
		ir.NewDAGRunRef("root", "root-run"),
		ir.NewDAGRunRef("parent", "parent-run"),
		errors.New("load failed"),
		"prod",
	)
	require.NoError(t, err)

	assert.Equal(t, ir.Failed, status.Status)
	assert.Equal(t, "prod", status.ProfileName)
	assert.Equal(t, ir.TriggerTypeManual, status.TriggerType)
	assert.Equal(t, ir.NewDAGRunRef("root", "root-run"), status.Root)
	assert.Equal(t, ir.NewDAGRunRef("parent", "parent-run"), status.Parent)
}

func TestReportTaskInitFailurePreservesProfileName(t *testing.T) {
	t.Parallel()

	status, err := worker.ReportTaskInitFailureStatusForTest(
		context.Background(),
		&coordinatorv1.Task{
			Target:      "child",
			DagRunId:    "run-1",
			AttemptId:   "attempt-1",
			Params:      "ENV=prod",
			TriggerType: "manual",
		},
		ir.NewDAGRunRef("root", "root-run"),
		ir.NewDAGRunRef("parent", "parent-run"),
		errors.New("init failed"),
		"prod",
	)
	require.NoError(t, err)

	assert.Equal(t, ir.Failed, status.Status)
	assert.Equal(t, "prod", status.ProfileName)
	assert.Equal(t, ir.TriggerTypeManual, status.TriggerType)
	assert.Equal(t, ir.NewDAGRunRef("root", "root-run"), status.Root)
	assert.Equal(t, ir.NewDAGRunRef("parent", "parent-run"), status.Parent)
}

// A run that fails before its first step is still one whose model usage was
// recorded: it used none.
func TestTaskFailureStatusesRecordModelUsage(t *testing.T) {
	t.Parallel()

	task := &coordinatorv1.Task{Target: "child", DagRunId: "run-1", AttemptId: "attempt-1"}
	loaded, err := worker.ReportTaskLoadFailureStatusForTest(context.Background(), task, ir.DAGRunRef{}, ir.DAGRunRef{}, errors.New("load failed"), "")
	require.NoError(t, err)
	assert.True(t, loaded.ModelUsageRecorded, "load failure")

	initialized, err := worker.ReportTaskInitFailureStatusForTest(context.Background(), task, ir.DAGRunRef{}, ir.DAGRunRef{}, errors.New("init failed"), "")
	require.NoError(t, err)
	assert.True(t, initialized.ModelUsageRecorded, "init failure")
}

// A narrowed run that fails before its first step keeps its node list, so a
// retry of it stays narrowed.
func TestTaskFailureStatusesKeepNodeList(t *testing.T) {
	t.Parallel()

	task := &coordinatorv1.Task{Target: "deploy", DagRunId: "run-1", AttemptId: "attempt-1", TargetNodes: []string{"web01"}}
	loaded, err := worker.ReportTaskLoadFailureStatusForTest(context.Background(), task, ir.DAGRunRef{}, ir.DAGRunRef{}, errors.New("load failed"), "")
	require.NoError(t, err)
	assert.Equal(t, []string{"web01"}, loaded.TargetNodes, "load failure")

	initialized, err := worker.ReportTaskInitFailureStatusForTest(context.Background(), task, ir.DAGRunRef{}, ir.DAGRunRef{}, errors.New("init failed"), "")
	require.NoError(t, err)
	assert.Equal(t, []string{"web01"}, initialized.TargetNodes, "init failure")
}
