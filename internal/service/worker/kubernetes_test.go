// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package worker

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/dagucloud/dagu/v2/internal/connection/kubeconfig"
	coordinatorv1 "github.com/dagucloud/dagu/v2/proto/coordinator/v1"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestKubernetesWorkerFreshBinding(t *testing.T) {
	data := []byte(`apiVersion: v1
kind: Config
clusters:
- name: c
  cluster: {server: https://kube.example}
users:
- name: sa
  user: {token: test-credential}
contexts:
- name: build
  context: {cluster: c, user: sa}
current-context: build
`)
	id := uuid.NewString()
	k, _, err := kubeconfig.Import(data, "build")
	require.NoError(t, err)
	b := &coordinatorv1.KubernetesBinding{ConnectionId: id, Mode: k.Mode, Context: k.Context, DefaultNamespace: "ops", Fingerprint: kubeconfig.Fingerprint(k)}
	fake := &tokenCoordinator{respond: func(req *coordinatorv1.ResolveConnectionTokenRequest) (*coordinatorv1.ResolveConnectionTokenResponse, error) {
		require.True(t, req.CheckOnly)
		require.NotEmpty(t, req.AttemptId)
		return &coordinatorv1.ResolveConnectionTokenResponse{Binding: &coordinatorv1.ConnectionBinding{Provider: "kubernetes", Kubernetes: b}}, nil
	}}
	src, _ := newTestConnections(fake)
	dir := t.TempDir()
	t.Setenv("DAGU_KUBERNETES_CONNECTION_DIR", dir)
	_, err = src.Kubernetes(t.Context(), "cluster")
	require.ErrorContains(t, err, "missing or mismatched")
	require.NoError(t, os.WriteFile(filepath.Join(dir, id+".yaml"), data, 0600))
	resolved, err := src.Kubernetes(t.Context(), "cluster")
	require.NoError(t, err)
	require.Equal(t, "ops", resolved.DefaultNamespace)
	k.Token = "rotated"
	b.Fingerprint = kubeconfig.Fingerprint(k)
	_, err = src.Kubernetes(t.Context(), "cluster")
	require.ErrorContains(t, err, "missing or mismatched")
	require.Len(t, fake.requests, 3)
}
