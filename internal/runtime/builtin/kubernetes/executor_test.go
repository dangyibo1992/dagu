// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package kubernetes

import (
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/runtime"
	"github.com/dagucloud/dagu/v2/internal/spec"
	"github.com/dagucloud/dagu/v2/internal/stepprogress"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"k8s.io/client-go/tools/clientcmd"
	clientcmdapi "k8s.io/client-go/tools/clientcmd/api"
)

func TestCloudToolsRoleOnJob(t *testing.T) {
	dag, err := spec.LoadYAML(t.Context(), []byte(`
cloudtools: {role: RoleReadOnlyAll}
steps:
  - name: inspect
    action: kubernetes.run
    with:
      image: alpine
      active_deadline: 300
      cloudtools: {tag: purpose, key: inspect, platform: aws, min_ttl_seconds: 600}
`))
	require.NoError(t, err)
	exec, err := newKubernetes(t.Context(), dag.Steps[0])
	require.NoError(t, err)
	ct := exec.(*kubernetesExecutor).cfg.CloudTools
	require.NotNil(t, ct)
	require.Equal(t, "RoleReadOnlyAll", ct.role)
}

type stubJobClient struct {
	createJob             func(ctx context.Context, stepName string, command []string) error
	waitForPod            func(ctx context.Context) (string, error)
	streamLogs            func(ctx context.Context, podName string, stdout io.Writer) error
	waitForPodTermination func(ctx context.Context, podName string) error
	getExitCode           func(ctx context.Context, podName string) (int, error)
	waitForCompletion     func(ctx context.Context) error
	deleteJob             func(ctx context.Context) error
	jobName               string
}

func (s *stubJobClient) CreateJob(ctx context.Context, stepName string, command []string) error {
	if s.createJob != nil {
		return s.createJob(ctx, stepName, command)
	}
	return nil
}

func (s *stubJobClient) WaitForPod(ctx context.Context) (string, error) {
	if s.waitForPod != nil {
		return s.waitForPod(ctx)
	}
	return "pod-1", nil
}

func (s *stubJobClient) StreamLogs(ctx context.Context, podName string, stdout io.Writer) error {
	if s.streamLogs != nil {
		return s.streamLogs(ctx, podName, stdout)
	}
	return nil
}

func (s *stubJobClient) WaitForPodTermination(ctx context.Context, podName string) error {
	if s.waitForPodTermination != nil {
		return s.waitForPodTermination(ctx, podName)
	}
	return nil
}

func (s *stubJobClient) GetExitCode(ctx context.Context, podName string) (int, error) {
	if s.getExitCode != nil {
		return s.getExitCode(ctx, podName)
	}
	return 0, nil
}

func (s *stubJobClient) WaitForCompletion(ctx context.Context) error {
	if s.waitForCompletion != nil {
		return s.waitForCompletion(ctx)
	}
	return nil
}

func (s *stubJobClient) DeleteJob(ctx context.Context) error {
	if s.deleteJob != nil {
		return s.deleteJob(ctx)
	}
	return nil
}

func (s *stubJobClient) GetJobName() string {
	return s.jobName
}

// The local runner owns progress. Only the Kubernetes transport is simulated.
func TestStepProgress(t *testing.T) {
	dag, err := spec.Load(t.Context(), "../../../../examples/step-progress/kubernetes.yaml")
	require.NoError(t, err)
	require.Len(t, dag.Steps, 1)
	step := dag.Steps[0]
	step.Output = "RESULT"
	ctx := runtime.NewContext(t.Context(), dag, "run-1", "")
	ctx = runtime.WithEnv(ctx, runtime.NewEnv(ctx, step))
	node := runtime.NewNode(step, runtime.NodeState{})
	require.NoError(t, node.Prepare(ctx, t.TempDir(), "run-1"))
	t.Cleanup(func() { assert.NoError(t, node.Teardown()) })

	chunks := []string{
		"pull complete\n::da",
		`gu::{"event":"phase_start","name":"patch"}` + "\r",
		"\n" + `::dagu::{"version":2,"event":"phase_start","id":"a","name":"work"}` + "\n",
		`::dagu::{"version":2,"event":"phase_start","id":"b","name":"work"}` + "\n",
		`::dagu::{"version":2,"event":"progress","id":"a","current":1,"total":2}` + "\n",
		`::dagu::{"version":2,"event":"phase_end","id":"b","status":"skipped"}` + "\n",
		`::dagu::{"event":"progress","current":2`,
		`6,"total":40,"message":"Applying updates"}` + "\n",
	}
	final := `::dagu::{"event":"phase_end","name":"patch","status":"success"}`
	client := &stubJobClient{
		createJob: func(_ context.Context, _ string, command []string) error {
			require.Len(t, command, 4)
			assert.Equal(t, []string{"python3", "-u", "-c"}, command[:3])
			assert.Contains(t, command[3], `event="phase_start"`)
			return nil
		},
		streamLogs: func(_ context.Context, _ string, combined io.Writer) error {
			for _, chunk := range chunks {
				_, err := io.WriteString(combined, chunk)
				require.NoError(t, err)
			}
			require.Eventually(t, func() bool {
				h, err := stepprogress.Read(node.GetStdout(), 0)
				if err != nil || len(h.Phases) != 3 {
					return false
				}
				if h.Phases[1].Status != "running" || h.Phases[2].Status != "skipped" {
					return false
				}
				p := h.Phases[0]
				return p.Status == "running" && p.Current != nil && *p.Current == 26 && p.Total != nil && *p.Total == 40
			}, 5*time.Second, 25*time.Millisecond)
			_, err := io.WriteString(combined, final)
			return err
		},
		// Even a successful final phase cannot override a failed Job.
		getExitCode: func(context.Context, string) (int, error) { return 7, nil },
		waitForCompletion: func(context.Context) error {
			return errors.New("job failed after patch")
		},
	}
	originalFactory := newJobClient
	t.Cleanup(func() { newJobClient = originalFactory })
	newJobClient = func(*Config) (jobClient, error) { return client, nil }

	require.ErrorContains(t, node.Execute(ctx), "job failed after patch")
	require.Equal(t, 7, node.GetExitCode())
	history, err := stepprogress.Read(node.GetStdout(), 0)
	require.NoError(t, err)
	require.Len(t, history.Phases, 3)
	assert.Equal(t, "a", history.Phases[1].ID)
	assert.Equal(t, "interrupted", history.Phases[1].Status)
	require.NotNil(t, history.Phases[1].Current)
	assert.Equal(t, int64(1), *history.Phases[1].Current)
	assert.Equal(t, "skipped", history.Phases[2].Status)
	assert.Equal(t, "success", history.Phases[0].Status)
	assert.Equal(t, "patch", history.Phases[0].Name)
	assert.NotNil(t, history.Phases[0].FinishedAt)
	expected := strings.Join(chunks, "") + final
	content, err := os.ReadFile(node.GetStdout())
	require.NoError(t, err)
	assert.Equal(t, expected, string(content))
	assert.Equal(t, expected, node.OutputVariablesMap()["RESULT"])
}

func TestKubernetesExecutorRunCancellationUsesBackgroundCleanupContext(t *testing.T) {
	originalFactory := newJobClient
	t.Cleanup(func() {
		newJobClient = originalFactory
	})

	waitStarted := make(chan struct{})
	deleteCalled := make(chan struct{})
	var (
		deleteCtxErr      error
		deleteHasDeadline bool
	)

	client := &stubJobClient{
		jobName: "job-1",
		waitForPodTermination: func(ctx context.Context, _ string) error {
			close(waitStarted)
			<-ctx.Done()
			return ctx.Err()
		},
		deleteJob: func(ctx context.Context) error {
			deleteCtxErr = ctx.Err()
			_, deleteHasDeadline = ctx.Deadline()
			close(deleteCalled)
			return nil
		},
	}
	newJobClient = func(_ *Config) (jobClient, error) {
		return client, nil
	}

	exec, err := newKubernetes(context.Background(), ir.Step{
		Name: "run-in-k8s",
		ExecutorConfig: ir.ExecutorConfig{
			Type: "kubernetes",
			Config: map[string]any{
				"image": "busybox",
			},
		},
	})
	require.NoError(t, err)

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() {
		done <- exec.Run(ctx)
	}()

	<-waitStarted
	cancel()

	require.ErrorIs(t, <-done, context.Canceled)
	<-deleteCalled
	assert.NoError(t, deleteCtxErr)
	assert.True(t, deleteHasDeadline)
}

func TestKubernetesExecutorKillUsesBackgroundCleanupContext(t *testing.T) {
	deleteCalled := false
	var (
		deleteCtxErr      error
		deleteHasDeadline bool
		cancelCalled      bool
	)

	exec := &kubernetesExecutor{
		cfg: &Config{
			CleanupPolicy: cleanupPolicyKeep,
		},
		client: &stubJobClient{
			jobName: "job-1",
			deleteJob: func(ctx context.Context) error {
				deleteCalled = true
				deleteCtxErr = ctx.Err()
				_, deleteHasDeadline = ctx.Deadline()
				return nil
			},
		},
		cancel: func() {
			cancelCalled = true
		},
	}

	require.NoError(t, exec.Kill(os.Interrupt))
	assert.True(t, cancelCalled)
	assert.True(t, deleteCalled)
	assert.NoError(t, deleteCtxErr)
	assert.True(t, deleteHasDeadline)
}

func TestKubernetesExecutorWaitForCompletionContextCancellationForcesCleanup(t *testing.T) {
	originalFactory := newJobClient
	t.Cleanup(func() {
		newJobClient = originalFactory
	})

	deleteCalled := make(chan struct{})
	var deleteCtxErr error
	client := &stubJobClient{
		jobName: "job-1",
		waitForCompletion: func(ctx context.Context) error {
			<-ctx.Done()
			return ctx.Err()
		},
		deleteJob: func(ctx context.Context) error {
			deleteCtxErr = ctx.Err()
			close(deleteCalled)
			return nil
		},
	}
	newJobClient = func(_ *Config) (jobClient, error) {
		return client, nil
	}

	exec, err := newKubernetes(context.Background(), ir.Step{
		Name: "run-in-k8s",
		ExecutorConfig: ir.ExecutorConfig{
			Type: "kubernetes",
			Config: map[string]any{
				"image": "busybox",
			},
		},
	})
	require.NoError(t, err)

	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	err = exec.Run(ctx)
	require.ErrorIs(t, err, context.Canceled)
	<-deleteCalled
	assert.NoError(t, deleteCtxErr)
}

func TestKubernetesExecutorValidateStepRequiresConfig(t *testing.T) {
	err := validateStep(ir.Step{
		ExecutorConfig: ir.ExecutorConfig{
			Type: "kubernetes",
		},
	})

	require.Error(t, err)
	assert.Contains(t, err.Error(), "field 'with.image': image is required")
	assert.NotContains(t, err.Error(), "executor")
}

func TestKubernetesExecutorWaitForCompletionReturnsJobFailure(t *testing.T) {
	originalFactory := newJobClient
	t.Cleanup(func() {
		newJobClient = originalFactory
	})

	client := &stubJobClient{
		jobName: "job-1",
		waitForCompletion: func(context.Context) error {
			return errors.New("job failed: exit 1")
		},
	}
	newJobClient = func(_ *Config) (jobClient, error) {
		return client, nil
	}

	exec, err := newKubernetes(context.Background(), ir.Step{
		Name: "run-in-k8s",
		ExecutorConfig: ir.ExecutorConfig{
			Type: "kubernetes",
			Config: map[string]any{
				"image":          "busybox",
				"cleanup_policy": cleanupPolicyKeep,
			},
		},
	})
	require.NoError(t, err)

	err = exec.Run(context.Background())
	require.Error(t, err)
	assert.Contains(t, err.Error(), "job failed: exit 1")
}

func TestKubernetesExecutorPodSchedulingFailureRespectsCleanupPolicy(t *testing.T) {
	tests := []struct {
		name          string
		cleanupPolicy string
		wantDelete    bool
	}{
		{name: "DeletePolicy", cleanupPolicy: cleanupPolicyDelete, wantDelete: true},
		{name: "KeepPolicy", cleanupPolicy: cleanupPolicyKeep, wantDelete: false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			originalFactory := newJobClient
			t.Cleanup(func() {
				newJobClient = originalFactory
			})

			deleteCalled := false
			client := &stubJobClient{
				jobName: "job-1",
				waitForPod: func(context.Context) (string, error) {
					return "", errors.New("unschedulable")
				},
				deleteJob: func(context.Context) error {
					deleteCalled = true
					return nil
				},
			}
			newJobClient = func(_ *Config) (jobClient, error) {
				return client, nil
			}

			exec, err := newKubernetes(context.Background(), ir.Step{
				Name: "run-in-k8s",
				ExecutorConfig: ir.ExecutorConfig{
					Type: "kubernetes",
					Config: map[string]any{
						"image":          "busybox",
						"cleanup_policy": tt.cleanupPolicy,
					},
				},
			})
			require.NoError(t, err)

			err = exec.Run(context.Background())
			require.Error(t, err)
			assert.Contains(t, err.Error(), "pod scheduling failed")
			assert.Equal(t, tt.wantDelete, deleteCalled)
		})
	}
}

// A relative with.kubeconfig names a file under the step working directory.
// An empty value keeps default discovery.
func TestNewKubernetesKubeconfigPath(t *testing.T) {
	workDir := t.TempDir()
	kubeconfigPath := filepath.Join(workDir, "kube", "config")
	require.NoError(t, os.MkdirAll(filepath.Dir(kubeconfigPath), 0o750))

	apiCfg := clientcmdapi.NewConfig()
	apiCfg.Clusters["test-cluster"] = &clientcmdapi.Cluster{Server: "https://k8s.example.com:6443"}
	apiCfg.Contexts["test-ctx"] = &clientcmdapi.Context{Cluster: "test-cluster"}
	apiCfg.CurrentContext = "test-ctx"
	require.NoError(t, clientcmd.WriteToFile(*apiCfg, kubeconfigPath))

	dag := &ir.DAG{Name: "k8s-test", WorkingDir: workDir, WorkingDirExplicit: true}

	tests := []struct {
		name       string
		kubeconfig string
		want       string
	}{
		{"Relative", filepath.Join("kube", "config"), kubeconfigPath},
		{"Absolute", kubeconfigPath, kubeconfigPath},
		{"Empty", "", ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			step := ir.Step{
				Name: "run-in-k8s",
				ExecutorConfig: ir.ExecutorConfig{
					Type:   "kubernetes",
					Config: map[string]any{"image": "busybox", "kubeconfig": tt.kubeconfig},
				},
			}
			ctx := runtime.NewContext(context.Background(), dag, "run-1", "")
			ctx = runtime.WithEnv(ctx, runtime.NewEnv(ctx, step))

			exec, err := newKubernetes(ctx, step)
			require.NoError(t, err)
			cfg := exec.(*kubernetesExecutor).cfg
			assert.Equal(t, tt.want, cfg.Kubeconfig)
			if tt.want == "" {
				return
			}

			restCfg, err := buildRESTConfig(cfg)
			require.NoError(t, err)
			assert.Equal(t, "https://k8s.example.com:6443", restCfg.Host)
		})
	}
}

func TestKubernetesExecutorKillBeforeRun(t *testing.T) {
	originalFactory := newJobClient
	t.Cleanup(func() {
		newJobClient = originalFactory
	})

	jobCreated := false
	newJobClient = func(_ *Config) (jobClient, error) {
		return &stubJobClient{
			jobName: "job-1",
			createJob: func(context.Context, string, []string) error {
				jobCreated = true
				return nil
			},
		}, nil
	}

	exec, err := newKubernetes(context.Background(), ir.Step{
		Name: "run-in-k8s",
		ExecutorConfig: ir.ExecutorConfig{
			Type:   "kubernetes",
			Config: map[string]any{"image": "busybox"},
		},
	})
	require.NoError(t, err)

	require.NoError(t, exec.Kill(os.Interrupt))
	require.ErrorIs(t, exec.Run(context.Background()), context.Canceled)
	assert.False(t, jobCreated)
}
