// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package runtime

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"os"
	goruntime "runtime"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/executor/registry"
	"github.com/dagucloud/dagu/v2/internal/runctx"

	"github.com/dagucloud/dagu/v2/internal/ir"
	executorpkg "github.com/dagucloud/dagu/v2/internal/runtime/executor"
	"github.com/dagucloud/dagu/v2/internal/stepprogress"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func outputCommandTimeout() time.Duration {
	if goruntime.GOOS == "windows" {
		return 30 * time.Second
	}
	return 10 * time.Second
}

func outputCommandCleanupWait() time.Duration {
	return 2 * time.Second
}

func executeNodeWithTimeout(t *testing.T, node *Node, ctx context.Context) error {
	t.Helper()

	execCtx, cancel := context.WithTimeout(ctx, outputCommandTimeout())
	defer cancel()

	done := make(chan error, 1)
	go func() {
		done <- node.Execute(execCtx)
	}()

	select {
	case err := <-done:
		require.NoError(t, node.Teardown())
		return err
	case <-execCtx.Done():
		_ = node.Teardown()
		select {
		case err := <-done:
			t.Fatalf("node execution exceeded %s and returned after teardown: %v", outputCommandTimeout(), err)
		case <-time.After(outputCommandCleanupWait()):
			t.Fatalf("node execution did not finish within %s", outputCommandTimeout())
		}
	}

	return execCtx.Err()
}

type outputTestExecutor struct {
	stdout io.Writer
	stderr io.Writer
	run    func(context.Context, *outputTestExecutor) error
}

func (e *outputTestExecutor) SetStdout(out io.Writer) {
	e.stdout = out
}

func (e *outputTestExecutor) SetStderr(out io.Writer) {
	e.stderr = out
}

func (e *outputTestExecutor) Kill(_ os.Signal) error {
	return nil
}

func (e *outputTestExecutor) Run(ctx context.Context) error {
	if e.run != nil {
		return e.run(ctx, e)
	}
	return nil
}

var outputTestExecutorSeq atomic.Int64

func registerOutputTestExecutor(t *testing.T, run func(context.Context, *outputTestExecutor) error) string {
	t.Helper()

	executorType := fmt.Sprintf("__output_test_%d", outputTestExecutorSeq.Add(1))
	executorpkg.RegisterExecutor(executorType, func(context.Context, ir.Step) (executorpkg.Executor, error) {
		return &outputTestExecutor{run: run}, nil
	}, nil, registry.ExecutorCapabilities{})
	t.Cleanup(func() {
		executorpkg.UnregisterExecutor(executorType)
	})
	return executorType
}

func requireNodeOutputVariable(t *testing.T, node *Node, name string) string {
	t.Helper()

	nodeData := node.NodeData()
	require.NotNil(t, nodeData.State.OutputVariables, "OutputVariables should not be nil")
	v, ok := nodeData.State.OutputVariables.Load(name)
	require.True(t, ok, "%s variable should be present", name)

	output, ok := v.(string)
	require.True(t, ok, "%s variable should be stored as a string", name)

	key, value, found := strings.Cut(output, "=")
	require.True(t, found, "%s variable should be encoded as KEY=value", name)
	require.Equal(t, name, key, "encoded output variable key should match map key")
	return value
}

func writeRepeatedX(ctx context.Context, w io.Writer, size int) error {
	if size <= 0 {
		return nil
	}

	chunk := strings.Repeat("x", 8*1024)
	remaining := size
	for remaining > 0 {
		select {
		case <-ctx.Done():
			return ctx.Err()
		default:
		}

		n := min(remaining, len(chunk))
		if _, err := io.WriteString(w, chunk[:n]); err != nil {
			return err
		}
		remaining -= n
	}
	return nil
}

func writeProcessLikeOutput(ctx context.Context, w io.Writer, processes, bytesPerProcess int) error {
	for i := 1; i <= processes; i++ {
		if _, err := fmt.Fprintf(w, "Process %d: ", i); err != nil {
			return err
		}
		if err := writeRepeatedX(ctx, w, bytesPerProcess); err != nil {
			return err
		}
		if _, err := io.WriteString(w, "\n"); err != nil {
			return err
		}
	}
	return nil
}

func TestStepProgressStreams(t *testing.T) {
	const start = `::dagu::{"event":"phase_start","name":"setup"}`
	const update = `::dagu::{"event":"progress","current":26,"total":40,"message":"s3cr\u0033t"}`
	const end = `::dagu::{"event":"phase_end","name":"setup","status":"failed"}`
	live := make(chan struct{}, 1)
	executorType := registerOutputTestExecutor(t, func(ctx context.Context, e *outputTestExecutor) error {
		// The merged file interleaves streams. Only stdout contains this
		// complete start event; stderr reports the update and the tail.
		_, _ = io.WriteString(e.stdout, start[:5])
		_, _ = io.WriteString(e.stderr, "note s3cr3t\n")
		_, _ = io.WriteString(e.stdout, start[5:]+"\r\n")
		_, _ = io.WriteString(e.stderr, update+"\n")
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-live:
		}
		_, err := io.WriteString(e.stderr, end)
		return err
	})
	step := ir.Step{
		Name: "install", Progress: true, LogOutput: ir.LogOutputMerged, Output: "RESULT",
		ExecutorConfig: ir.ExecutorConfig{Type: executorType},
	}
	node := NewNode(step, NodeState{Status: ir.NodeRunning})
	ctx, cancel := context.WithTimeout(t.Context(), outputCommandTimeout())
	defer cancel()
	ctx = NewContext(ctx, &ir.DAG{Name: "test"}, "run", "test.log", runctx.WithSecrets([]string{"TOKEN=s3cr3t"}))
	require.NoError(t, node.Prepare(ctx, t.TempDir(), "run"))
	t.Cleanup(func() { require.NoError(t, node.Teardown()) })
	path := node.GetStdout()
	require.Equal(t, path, node.GetStderr())
	err := NewStepExecutor().ExecuteWithProgress(ctx, node, nil, func() {
		h, err := stepprogress.Read(path, 0)
		if err == nil && len(h.Phases) == 1 && h.Phases[0].Status == "running" && h.Phases[0].Current != nil {
			select {
			case live <- struct{}{}:
			default:
			}
		}
	})
	require.NoError(t, err)
	require.Equal(t, 0, node.State().ExitCode, "a failed phase cannot fail a command")
	require.Equal(t, start, requireNodeOutputVariable(t, node, "RESULT"))
	log, err := os.ReadFile(path)
	require.NoError(t, err)
	require.Equal(t, start[:5]+"note *******\n"+start[5:]+"\r\n"+update+"\n"+end, string(log))
	h, err := stepprogress.Read(path, 0)
	require.NoError(t, err)
	require.Len(t, h.Phases, 1)
	phase := h.Phases[0]
	require.Equal(t, "failed", phase.Status)
	require.Equal(t, "*******", phase.Message)
	require.Equal(t, int64(26), *phase.Current)
	require.Equal(t, int64(40), *phase.Total)
}

func TestStepProgressQuotedSecrets(t *testing.T) {
	// A quoted parameter can appear in both a phase name and a message.
	// The log sees JSON escapes, the tracker sees the decoded fields.
	const line = `::dagu::{"event":"phase_start","name":"job s\\\"key\\x5c","message":"PW=\"s\\\"key\\x5c\""}`
	executorType := registerOutputTestExecutor(t, func(_ context.Context, e *outputTestExecutor) error {
		for i := range len(line) {
			if _, err := io.WriteString(e.stdout, line[i:i+1]); err != nil {
				return err
			}
		}
		return nil
	})
	node := NewNode(ir.Step{
		Name: "job", Progress: true, ExecutorConfig: ir.ExecutorConfig{Type: executorType},
	}, NodeState{Status: ir.NodeRunning})
	ctx := NewContext(t.Context(), &ir.DAG{Name: "test"}, "run", "test.log", runctx.WithSecrets([]string{`PW=s"key\`}))
	require.NoError(t, node.Prepare(ctx, t.TempDir(), "run"))
	path := node.GetStdout()
	require.NoError(t, executeNodeWithTimeout(t, node, ctx))
	log, err := os.ReadFile(path)
	require.NoError(t, err)
	assert.Equal(t, `::dagu::{"event":"phase_start","name":"job *******","message":"PW=\"*******\""}`, string(log))
	h, err := stepprogress.Read(path, 0)
	require.NoError(t, err)
	require.Len(t, h.Phases, 1)
	assert.Equal(t, "job *******", h.Phases[0].Name)
	assert.Equal(t, `PW="*******"`, h.Phases[0].Message)
}

func TestStepProgressOff(t *testing.T) {
	const event = `::dagu::{"event":"phase_start","name":"plain"}`
	executorType := registerOutputTestExecutor(t, func(_ context.Context, e *outputTestExecutor) error {
		_, err := io.WriteString(e.stdout, event)
		return err
	})
	for _, remote := range []bool{false, true} {
		t.Run(fmt.Sprintf("remote=%t", remote), func(t *testing.T) {
			step := ir.Step{
				Name: "job", Progress: remote, Output: "RESULT",
				ExecutorConfig: ir.ExecutorConfig{Type: executorType},
			}
			node := NewNode(step, NodeState{})
			var opts []ContextOption
			if remote {
				opts = append(opts, WithLogWriterFactory(newMockLogWriterFactory()))
			}
			ctx := NewContext(t.Context(), &ir.DAG{Name: "test"}, "run", "test.log", opts...)
			require.NoError(t, node.Prepare(ctx, t.TempDir(), "run"))
			require.NoError(t, executeNodeWithTimeout(t, node, ctx))
			require.Equal(t, event, requireNodeOutputVariable(t, node, "RESULT"))
			_, err := stepprogress.Read(node.GetStdout(), 0)
			require.ErrorIs(t, err, os.ErrNotExist)
		})
	}
}

func TestStepProgressAttemptScope(t *testing.T) {
	const event = `::dagu::{"event":"phase_start","name":"install"}`
	executions := 0
	executorType := registerOutputTestExecutor(t, func(_ context.Context, e *outputTestExecutor) error {
		executions++
		if executions == 2 {
			return nil // An inline retry with no events must still clear the view.
		}
		_, err := io.WriteString(e.stdout, event)
		return err
	})
	step := ir.Step{Name: "job", Progress: true, ExecutorConfig: ir.ExecutorConfig{Type: executorType}}
	// Manual retries can keep the previous retry budget and repeat index.
	node := NewNode(step, NodeState{Status: ir.NodeRunning, RetryCount: 3, DoneCount: 5})
	ctx := NewContext(t.Context(), &ir.DAG{Name: "test"}, "run", "test.log")
	require.NoError(t, node.Prepare(ctx, t.TempDir(), "run"))
	t.Cleanup(func() { require.NoError(t, node.Teardown()) })
	require.NoError(t, node.Execute(ctx))
	firstPath := node.GetStdout()
	first, err := stepprogress.Read(firstPath, 0)
	require.NoError(t, err)
	require.Equal(t, 1, first.Attempt)

	node.IncRetryCount()
	node.resetForAttempt(step)
	var resets atomic.Int32
	require.NoError(t, NewStepExecutor().ExecuteWithProgress(ctx, node, nil, func() {
		resets.Add(1)
	}))
	require.Equal(t, int32(1), resets.Load())
	retry, err := stepprogress.Read(firstPath, 0)
	require.NoError(t, err)
	require.Equal(t, 2, retry.Attempt)
	require.Empty(t, retry.Phases)
	require.NoError(t, node.Teardown())

	node.resetForAttempt(step)
	require.NoError(t, node.Prepare(ctx, t.TempDir(), "run"))
	require.NoError(t, node.Execute(ctx))
	require.NotEqual(t, firstPath, node.GetStdout())
	fresh, err := stepprogress.Read(node.GetStdout(), 0)
	require.NoError(t, err)
	require.Equal(t, 1, fresh.Attempt)
	require.Len(t, fresh.Phases, 1)
}

func TestStepProgressTermination(t *testing.T) {
	for _, tc := range []struct {
		name, status string
		exitCode     int
	}{
		{"cancel", "canceled", 1},
		{"timeout", "interrupted", 124},
		{"fail_on", "interrupted", 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			executorType := registerOutputTestExecutor(t, func(ctx context.Context, e *outputTestExecutor) error {
				_, _ = io.WriteString(e.stdout, `::dagu::{"event":"phase_start","name":"unfinished"}`)
				switch tc.name {
				case "cancel":
					cancel()
				case "timeout":
					<-ctx.Done()
				}
				return ctx.Err()
			})
			step := ir.Step{
				Name: "job", Progress: true,
				ExecutorConfig: ir.ExecutorConfig{Type: executorType},
			}
			if tc.name == "timeout" {
				step.Timeout = 250 * time.Millisecond
			}
			if tc.name == "fail_on" {
				step.FailOn.Output = []string{"unfinished"}
			}
			node := NewNode(step, NodeState{Status: ir.NodeRunning})
			ctx = NewContext(ctx, &ir.DAG{Name: "test"}, "run", "test.log")
			require.NoError(t, node.Prepare(ctx, t.TempDir(), "run"))
			t.Cleanup(func() { require.NoError(t, node.Teardown()) })
			require.Error(t, node.Execute(ctx))
			require.Equal(t, tc.exitCode, node.State().ExitCode)
			h, err := stepprogress.Read(node.GetStdout(), 0)
			require.NoError(t, err)
			require.Len(t, h.Phases, 1)
			require.Equal(t, tc.status, h.Phases[0].Status)
			require.NotNil(t, h.Phases[0].FinishedAt)
		})
	}
}

func TestNode_LargeOutput(t *testing.T) {
	tests := []struct {
		name       string
		outputSize int
	}{
		{
			name:       "SmallOutput",
			outputSize: 1024,
		},
		{
			name:       "MediumOutput",
			outputSize: 32 * 1024,
		},
		{
			name:       "LargeOutputJustBelow64KB",
			outputSize: 63 * 1024,
		},
		{
			name:       "LargeOutputAt64KB",
			outputSize: 64 * 1024,
		},
		{
			name:       "LargeOutputAbove64KB",
			outputSize: 128 * 1024,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			executorType := registerOutputTestExecutor(t, func(ctx context.Context, exec *outputTestExecutor) error {
				return writeRepeatedX(ctx, exec.stdout, tt.outputSize)
			})
			step := ir.Step{
				Name:           "test",
				Output:         "RESULT",
				ExecutorConfig: ir.ExecutorConfig{Type: executorType},
			}

			node := NewNode(step, NodeState{})
			ctx := context.Background()
			dag := &ir.DAG{Name: "test"}
			ctx = NewContext(ctx, dag, "test-run", "test.log")

			tmpDir := t.TempDir()
			err := node.Prepare(ctx, tmpDir, "test-run")
			require.NoError(t, err)

			err = executeNodeWithTimeout(t, node, ctx)
			require.NoError(t, err)

			output := requireNodeOutputVariable(t, node, "RESULT")
			assert.Len(t, output, tt.outputSize, "output should be captured completely")
			assert.True(t, strings.HasPrefix(output, "xxx"), "output should start with x's")
		})
	}
}

func TestNode_OutputCaptureDeadlock(t *testing.T) {
	executorType := registerOutputTestExecutor(t, func(ctx context.Context, exec *outputTestExecutor) error {
		return writeRepeatedX(ctx, exec.stdout, 64*1024+1)
	})

	// Test specifically for the pipe deadlock issue
	step := ir.Step{
		Name:           "deadlock-test",
		Output:         "RESULT",
		ExecutorConfig: ir.ExecutorConfig{Type: executorType},
	}

	node := NewNode(step, NodeState{})
	ctx := context.Background()
	dag := &ir.DAG{Name: "test"}
	ctx = NewContext(ctx, dag, "deadlock-test", "test.log")

	tmpDir := t.TempDir()
	err := node.Prepare(ctx, tmpDir, "deadlock-test")
	require.NoError(t, err)

	err = executeNodeWithTimeout(t, node, ctx)
	require.NoError(t, err, "command should complete successfully")

	output := requireNodeOutputVariable(t, node, "RESULT")
	assert.Len(t, output, 64*1024+1, "output should be exactly 64KB + 1 byte")
}

// With secrets declared, a final line without a newline reaches the step log
// once the attempt ends. The log is read before teardown because continue_on
// output patterns are checked then.
func TestNode_MaskedLogFinalLine(t *testing.T) {
	executorType := registerOutputTestExecutor(t, func(_ context.Context, exec *outputTestExecutor) error {
		_, err := io.WriteString(exec.stdout, "first\nlast s3cr3t")
		return err
	})
	step := ir.Step{
		Name:           "masked-log",
		ExecutorConfig: ir.ExecutorConfig{Type: executorType},
	}

	node := NewNode(step, NodeState{})
	ctx := NewContext(context.Background(), &ir.DAG{Name: "test"}, "masked-log", "test.log",
		runctx.WithSecrets([]string{"TOKEN=s3cr3t"}))
	require.NoError(t, node.Prepare(ctx, t.TempDir(), "masked-log"))
	t.Cleanup(func() { require.NoError(t, node.Teardown()) })

	require.NoError(t, node.Execute(ctx))

	content, err := os.ReadFile(node.StdoutFile())
	require.NoError(t, err)
	assert.Equal(t, "first\nlast *******", string(content))
}

// A step on a worker streams its logs to the coordinator through the log
// writer factory. Secrets are masked there as in local logs, the final partial
// line is sent when the attempt ends, and both streams are closed on teardown.
func TestNode_MaskedRemoteLog(t *testing.T) {
	executorType := registerOutputTestExecutor(t, func(_ context.Context, exec *outputTestExecutor) error {
		if _, err := io.WriteString(exec.stdout, "out s3cr3t\nlast s3cr3t"); err != nil {
			return err
		}
		_, err := io.WriteString(exec.stderr, "err s3cr3t\n")
		return err
	})
	step := ir.Step{
		Name:           "masked-remote-log",
		ExecutorConfig: ir.ExecutorConfig{Type: executorType},
	}

	factory := newMockLogWriterFactory()
	node := NewNode(step, NodeState{})
	ctx := NewContext(context.Background(), &ir.DAG{Name: "test"}, "masked-remote-log", "test.log",
		runctx.WithSecrets([]string{"TOKEN=s3cr3t"}),
		WithLogWriterFactory(factory))
	require.NoError(t, node.Prepare(ctx, t.TempDir(), "masked-remote-log"))

	require.NoError(t, node.Execute(ctx))
	require.NoError(t, node.Teardown())

	assert.Equal(t, "out *******\nlast *******", factory.stdoutWriter.buf.String())
	assert.Equal(t, "err *******\n", factory.stderrWriter.buf.String())
	assert.True(t, factory.stdoutWriter.closed)
	assert.True(t, factory.stderrWriter.closed)
}

func TestNode_OutputExceedsLimit(t *testing.T) {
	executorType := registerOutputTestExecutor(t, func(ctx context.Context, exec *outputTestExecutor) error {
		return writeRepeatedX(ctx, exec.stdout, 2*1024*1024)
	})

	// Test that output exceeding the limit returns an error
	step := ir.Step{
		Name:           "exceed-limit-test",
		Output:         "RESULT",
		ExecutorConfig: ir.ExecutorConfig{Type: executorType},
	}

	node := NewNode(step, NodeState{})
	ctx := context.Background()
	// Set up environment context with proper DAG
	dag := &ir.DAG{Name: "test"}
	ctx = NewContext(ctx, dag, "exceed-limit-test", "test.log")

	tmpDir := t.TempDir()
	err := node.Prepare(ctx, tmpDir, "exceed-limit-test")
	require.NoError(t, err)

	// Execute should fail with output limit error
	err = node.Execute(ctx)
	if err != nil {
		t.Logf("Error: %v", err)
	}
	assert.Error(t, err, "should return error when output exceeds limit")
	assert.Contains(t, err.Error(), "output exceeded maximum size limit", "error should mention output size limit")

	require.ErrorContains(t, node.Teardown(), "output exceeded maximum size limit")
}

func TestNode_CustomOutputLimit(t *testing.T) {
	executorType := registerOutputTestExecutor(t, func(ctx context.Context, exec *outputTestExecutor) error {
		return writeRepeatedX(ctx, exec.stdout, 100*1024)
	})

	// Test with custom output limit
	step := ir.Step{
		Name:           "custom-limit-test",
		Output:         "RESULT",
		ExecutorConfig: ir.ExecutorConfig{Type: executorType},
	}

	node := NewNode(step, NodeState{})
	ctx := context.Background()
	// Set up environment context with custom limit of 50KB
	dag := &ir.DAG{
		Name:          "test",
		MaxOutputSize: 50 * 1024, // 50KB limit
	}
	ctx = NewContext(ctx, dag, "custom-limit-test", "test.log")

	tmpDir := t.TempDir()
	err := node.Prepare(ctx, tmpDir, "custom-limit-test")
	require.NoError(t, err)

	// Execute should fail with output limit error
	err = node.Execute(ctx)
	if err != nil {
		t.Logf("Error with custom limit: %v", err)
	}
	assert.Error(t, err, "should return error when output exceeds custom limit")
	assert.Contains(t, err.Error(), "output exceeded maximum size limit", "error should mention output size limit")

	_ = node.Teardown()
}

func TestNode_ConcurrentOutputCapture(t *testing.T) {
	executorType := registerOutputTestExecutor(t, func(ctx context.Context, exec *outputTestExecutor) error {
		return writeProcessLikeOutput(ctx, exec.stdout, 10, 10000)
	})

	// Test that output capture doesn't interfere with concurrent writes
	step := ir.Step{
		Name:           "concurrent-test",
		ExecutorConfig: ir.ExecutorConfig{Type: executorType},
		Output:         "RESULT",
	}

	node := NewNode(step, NodeState{})
	ctx := context.Background()
	// Set up environment context with proper DAG
	dag := &ir.DAG{Name: "test"}
	ctx = NewContext(ctx, dag, "concurrent-test", "test.log")

	tmpDir := t.TempDir()
	err := node.Prepare(ctx, tmpDir, "concurrent-test")
	require.NoError(t, err)

	err = node.Execute(ctx)
	assert.NoError(t, err, "concurrent output should be handled correctly")

	// Access the output variable through NodeData
	nodeData := node.NodeData()
	require.NotNil(t, nodeData.State.OutputVariables, "OutputVariables should not be nil")
	v, ok := nodeData.State.OutputVariables.Load("RESULT")
	require.True(t, ok, "RESULT variable should be present")
	output := v.(string)
	// Extract the value part after the = sign
	if idx := strings.Index(output, "="); idx != -1 {
		output = output[idx+1:]
	}
	assert.NotEmpty(t, output, "output should be captured")
	assert.Contains(t, output, "Process", "output should contain process output")

	_ = node.Teardown()
}

func TestOutputCapture_BasicCapture(t *testing.T) {
	t.Parallel()

	t.Run("CapturesSmallOutput", func(t *testing.T) {
		t.Parallel()

		oc := newOutputCapture(1024 * 1024) // 1MB limit

		// Create a pipe to simulate output
		reader, writer, err := os.Pipe()
		require.NoError(t, err)

		ctx := context.Background()
		oc.start(ctx, reader)

		// Write test data
		testData := "Hello, World!"
		_, err = writer.WriteString(testData)
		require.NoError(t, err)
		_ = writer.Close()

		// Wait for capture
		output, err := oc.wait()
		assert.NoError(t, err)
		assert.Equal(t, testData, output)
	})

	t.Run("CapturesLargeOutput", func(t *testing.T) {
		t.Parallel()

		oc := newOutputCapture(1024 * 1024) // 1MB limit

		reader, writer, err := os.Pipe()
		require.NoError(t, err)

		ctx := context.Background()
		oc.start(ctx, reader)

		// Write 100KB of data
		testData := strings.Repeat("x", 100*1024)
		_, err = writer.WriteString(testData)
		require.NoError(t, err)
		_ = writer.Close()

		output, err := oc.wait()
		assert.NoError(t, err)
		assert.Equal(t, testData, output)
	})

	t.Run("TruncatesExcessOutput", func(t *testing.T) {
		t.Parallel()

		maxSize := int64(1024) // 1KB limit
		oc := newOutputCapture(maxSize)

		reader, writer, err := os.Pipe()
		require.NoError(t, err)

		ctx := context.Background()
		oc.start(ctx, reader)

		// Write data larger than limit
		testData := strings.Repeat("x", 2048) // 2KB
		_, err = writer.WriteString(testData)
		require.NoError(t, err)
		_ = writer.Close()

		output, err := oc.wait()
		assert.Error(t, err)
		assert.Contains(t, err.Error(), "exceeded maximum size limit")
		assert.Equal(t, int(maxSize), len(output))
	})

	t.Run("HandlesEmptyOutput", func(t *testing.T) {
		t.Parallel()

		oc := newOutputCapture(1024)

		reader, writer, err := os.Pipe()
		require.NoError(t, err)

		ctx := context.Background()
		oc.start(ctx, reader)

		// Close writer immediately with no data
		_ = writer.Close()

		output, err := oc.wait()
		assert.NoError(t, err)
		assert.Empty(t, output)
	})
}

func TestOutputCoordinator_StdoutFile(t *testing.T) {
	t.Parallel()

	t.Run("ReturnsFileName", func(t *testing.T) {
		t.Parallel()

		oc := &OutputCoordinator{
			stdoutFileName: "/var/log/test.stdout.log",
		}

		result := oc.StdoutFile()
		assert.Equal(t, "/var/log/test.stdout.log", result)
	})

	t.Run("ReturnsEmptyWhenNotSet", func(t *testing.T) {
		t.Parallel()

		oc := &OutputCoordinator{}

		result := oc.StdoutFile()
		assert.Empty(t, result)
	})
}

func TestOutputCoordinator_FlushWriters(t *testing.T) {
	t.Parallel()

	t.Run("NoErrorWhenClosed", func(t *testing.T) {
		t.Parallel()

		oc := &OutputCoordinator{
			closed: true,
		}

		err := oc.flushWriters()
		assert.NoError(t, err)
	})

	t.Run("NoErrorWithNilWriters", func(t *testing.T) {
		t.Parallel()

		oc := &OutputCoordinator{}

		err := oc.flushWriters()
		assert.NoError(t, err)
	})
}

func TestOutputCoordinator_CloseResources(t *testing.T) {
	t.Parallel()

	t.Run("NoErrorWhenAlreadyClosed", func(t *testing.T) {
		t.Parallel()

		oc := &OutputCoordinator{
			closed: true,
		}

		err := oc.closeResources()
		assert.NoError(t, err)
	})

	t.Run("MarksAsClosed", func(t *testing.T) {
		t.Parallel()

		oc := &OutputCoordinator{}

		_ = oc.closeResources()
		assert.True(t, oc.closed)
	})

	t.Run("NoSyncErrorOnPipe", func(t *testing.T) {
		t.Parallel()

		tests := []struct {
			name string
			oc   func(*os.File) *OutputCoordinator
		}{
			{
				name: "Stdout",
				oc:   func(f *os.File) *OutputCoordinator { return &OutputCoordinator{stdoutRedirectFile: f} },
			},
			{
				name: "Stderr",
				oc:   func(f *os.File) *OutputCoordinator { return &OutputCoordinator{StderrRedirectFile: f} },
			},
		}
		for _, tt := range tests {
			t.Run(tt.name, func(t *testing.T) {
				t.Parallel()

				reader, writer, err := os.Pipe()
				require.NoError(t, err)
				t.Cleanup(func() { _ = reader.Close() })

				assert.NoError(t, tt.oc(writer).closeResources())
			})
		}
	})
}

func TestCaptureRetryAfterLimit(t *testing.T) {
	t.Parallel()
	for _, source := range []string{"stdout", "stderr"} {
		t.Run(source, func(t *testing.T) {
			t.Parallel()
			oc := &OutputCoordinator{stdoutWriter: io.Discard, stderrWriter: io.Discard}
			t.Cleanup(func() { require.NoError(t, oc.closeResources()) })
			ctx := NewContext(t.Context(), &ir.DAG{MaxOutputSize: 16}, "capture-retry", "test.log")
			data := NodeData{Step: ir.Step{
				StructuredOutput: map[string]ir.StepOutputEntry{"value": {From: source}},
			}}
			cmd := &outputTestExecutor{}
			capture := oc.capturedOutput
			if source == "stderr" {
				capture = oc.capturedStderr
			}
			for _, output := range []string{strings.Repeat("x", 32), "retry"} {
				require.NoError(t, oc.setupExecutorIO(ctx, cmd, data))
				writer := cmd.stdout
				if source == "stderr" {
					writer = cmd.stderr
				}
				_, err := io.WriteString(writer, output)
				require.NoError(t, err)
				got, err := capture(ctx)
				if output == "retry" {
					require.NoError(t, err)
					assert.Equal(t, output, got)
				} else {
					require.ErrorContains(t, err, "maximum size limit")
				}
			}
		})
	}
}

// mockWriteCloser is a test implementation of io.WriteCloser
type mockWriteCloser struct {
	buf    *bytes.Buffer
	closed bool
}

func newMockWriteCloser() *mockWriteCloser {
	return &mockWriteCloser{buf: &bytes.Buffer{}}
}

func (m *mockWriteCloser) Write(p []byte) (int, error) {
	return m.buf.Write(p)
}

func (m *mockWriteCloser) Close() error {
	m.closed = true
	return nil
}

// mockLogWriterFactory is a test implementation of LogWriterFactory
type mockLogWriterFactory struct {
	stdoutWriter *mockWriteCloser
	stderrWriter *mockWriteCloser
}

func newMockLogWriterFactory() *mockLogWriterFactory {
	return &mockLogWriterFactory{
		stdoutWriter: newMockWriteCloser(),
		stderrWriter: newMockWriteCloser(),
	}
}

func (m *mockLogWriterFactory) NewStepWriter(_ context.Context, _ string, streamType int) io.WriteCloser {
	if streamType == runctx.StreamTypeStdout {
		return m.stdoutWriter
	}
	return m.stderrWriter
}

func TestOutputCoordinator_SetupRemoteWriters(t *testing.T) {
	t.Parallel()

	t.Run("CreatesSeparateWritersForStdoutAndStderr", func(t *testing.T) {
		t.Parallel()

		oc := &OutputCoordinator{}
		factory := newMockLogWriterFactory()
		ctx := context.Background()

		data := NodeData{
			Step: ir.Step{Name: "test-step"},
			State: NodeState{
				Stdout: "/path/to/stdout.log",
				Stderr: "/path/to/stderr.log",
			},
		}

		err := oc.setupRemoteWriters(ctx, data, factory)
		require.NoError(t, err)

		// Verify writers were created
		assert.NotNil(t, oc.stdoutWriter)
		assert.NotNil(t, oc.stderrWriter)
		assert.Equal(t, "/path/to/stdout.log", oc.stdoutFileName)
		assert.Equal(t, "/path/to/stderr.log", oc.stderrFileName)

		// Verify stdout and stderr writers are different
		assert.NotSame(t, oc.stdoutWriter, oc.stderrWriter)
	})

	t.Run("MergesWritersWhenPathsMatch", func(t *testing.T) {
		t.Parallel()

		oc := &OutputCoordinator{}
		factory := newMockLogWriterFactory()
		ctx := context.Background()

		// Same path for both stdout and stderr
		data := NodeData{
			Step: ir.Step{Name: "test-step"},
			State: NodeState{
				Stdout: "/path/to/combined.log",
				Stderr: "/path/to/combined.log",
			},
		}

		err := oc.setupRemoteWriters(ctx, data, factory)
		require.NoError(t, err)

		// When paths are the same, stderr should use the same writer as stdout
		assert.Same(t, oc.stdoutWriter, oc.stderrWriter)
	})
}

func TestOutputCoordinator_CapturedOutput(t *testing.T) {
	t.Parallel()

	t.Run("ReturnsCachedResult", func(t *testing.T) {
		t.Parallel()

		oc := &OutputCoordinator{
			outputCaptured: true,
			outputData:     "cached output",
		}
		ctx := context.Background()

		output, err := oc.capturedOutput(ctx)
		assert.NoError(t, err)
		assert.Equal(t, "cached output", output)
	})

	t.Run("ReturnsEmptyWhenNoCapture", func(t *testing.T) {
		t.Parallel()

		oc := &OutputCoordinator{}
		ctx := context.Background()

		output, err := oc.capturedOutput(ctx)
		assert.NoError(t, err)
		assert.Empty(t, output)
	})

	t.Run("CapturesFromOutputCapture", func(t *testing.T) {
		t.Parallel()

		// Create a pipe for output
		reader, writer, err := os.Pipe()
		require.NoError(t, err)

		oc := &OutputCoordinator{
			outputCapture: newOutputCapture(1024 * 1024),
			outputReader:  reader,
			outputWriter:  writer,
		}

		ctx := context.Background()

		// Start capturing
		oc.outputCapture.start(ctx, reader)

		// Write test data
		testData := "captured test output"
		_, err = writer.WriteString(testData)
		require.NoError(t, err)

		// Get captured output (this will close the writer)
		output, err := oc.capturedOutput(ctx)
		assert.NoError(t, err)
		assert.Equal(t, testData, output)

		// Verify caching works
		assert.True(t, oc.outputCaptured)
	})

	t.Run("DiscardsUnreadOutputOnRetry", func(t *testing.T) {
		t.Parallel()

		var stdoutLog, stderrLog bytes.Buffer
		oc := &OutputCoordinator{stdoutWriter: &stdoutLog, stderrWriter: &stderrLog}
		t.Cleanup(func() { require.NoError(t, oc.closeResources()) })
		ctx := NewContext(t.Context(), &ir.DAG{MaxOutputSize: 16}, "retry", "test.log")
		data := NodeData{Step: ir.Step{StructuredOutput: map[string]ir.StepOutputEntry{
			"result":  {From: ir.StepOutputSourceStdout},
			"warning": {From: ir.StepOutputSourceStderr},
		}}}
		cmd := &outputTestExecutor{}

		require.NoError(t, oc.setupExecutorIO(ctx, cmd, data))
		_, err := io.WriteString(cmd.stdout, "failed attempt exceeded limit\n")
		require.NoError(t, err)
		_, err = io.WriteString(cmd.stderr, "failed attempt exceeded limit\n")
		require.NoError(t, err)

		require.NoError(t, oc.setupExecutorIO(ctx, cmd, data))
		_, err = io.WriteString(cmd.stdout, "success\n")
		require.NoError(t, err)
		_, err = io.WriteString(cmd.stderr, "warning\n")
		require.NoError(t, err)
		output, err := oc.capturedOutput(ctx)
		require.NoError(t, err)
		assert.Equal(t, "success", output)
		warning, err := oc.capturedStderr(ctx)
		require.NoError(t, err)
		assert.Equal(t, "warning", warning)
		assert.Equal(t, "failed attempt exceeded limit\nsuccess\n", stdoutLog.String())
		assert.Equal(t, "failed attempt exceeded limit\nwarning\n", stderrLog.String())
	})
}

func TestOutputCoordinator_CapturedStderr(t *testing.T) {
	t.Parallel()

	t.Run("ReturnsCachedResult", func(t *testing.T) {
		t.Parallel()

		oc := &OutputCoordinator{
			stderrOutputCaptured: true,
			stderrOutputData:     "cached stderr",
		}
		ctx := context.Background()

		output, err := oc.capturedStderr(ctx)
		assert.NoError(t, err)
		assert.Equal(t, "cached stderr", output)
	})

	t.Run("ReturnsEmptyWhenNoCapture", func(t *testing.T) {
		t.Parallel()

		oc := &OutputCoordinator{}
		ctx := context.Background()

		output, err := oc.capturedStderr(ctx)
		assert.NoError(t, err)
		assert.Empty(t, output)
	})

	t.Run("CapturesFromStderrCapture", func(t *testing.T) {
		t.Parallel()

		reader, writer, err := os.Pipe()
		require.NoError(t, err)

		oc := &OutputCoordinator{
			stderrCapture:      newOutputCapture(1024 * 1024),
			stderrOutputReader: reader,
			stderrOutputWriter: writer,
		}

		ctx := context.Background()
		oc.stderrCapture.start(ctx, reader)

		_, err = writer.WriteString("captured stderr")
		require.NoError(t, err)

		output, err := oc.capturedStderr(ctx)
		assert.NoError(t, err)
		assert.Equal(t, "captured stderr", output)
		assert.True(t, oc.stderrOutputCaptured)
	})

	t.Run("ReplacesPreviousAttemptOnRetry", func(t *testing.T) {
		t.Parallel()

		oc := &OutputCoordinator{
			stderrWriter:         io.Discard,
			stderrOutputData:     "first attempt",
			stderrOutputCaptured: true,
		}
		t.Cleanup(func() {
			_ = oc.closeResources()
		})

		cmd := &outputTestExecutor{}
		data := NodeData{
			Step: ir.Step{
				Name: "stderr-structured-output",
				StructuredOutput: map[string]ir.StepOutputEntry{
					"warning": {From: ir.StepOutputSourceStderr},
				},
			},
		}
		ctx := context.Background()

		err := oc.setupExecutorIO(ctx, cmd, data)
		require.NoError(t, err)
		require.NotNil(t, cmd.stderr)

		_, err = io.WriteString(cmd.stderr, "second attempt")
		require.NoError(t, err)

		output, err := oc.capturedStderr(ctx)
		require.NoError(t, err)
		assert.Equal(t, "second attempt", output)
	})
}
