// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api_test

import (
	"context"
	"encoding/json"
	"github.com/dagucloud/dagu/v2/internal/connection/kubeconfig"
	"github.com/dagucloud/dagu/v2/internal/secret"
	apiv1 "github.com/dagucloud/dagu/v2/internal/service/frontend/api/v1"
	"os"
	"path/filepath"
	"strings"
	"testing"

	apigen "github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/connection"
	"github.com/stretchr/testify/require"
)

const clusterDoc = `apiVersion: v1
kind: Config
clusters:
- name: build
  cluster:
    server: https://kube.example.org
users:
- name: ci
  user:
    token: test-cluster-secret
contexts:
- name: pipeline
  context: {cluster: build, user: ci, namespace: builds}
current-context: pipeline
`

func TestKubernetesConnectionLifecycle(t *testing.T) {
	f := newConnectionsFixture(t)
	ctx := f.admin()
	ws := new("ops")
	name := "cluster"
	body := &apigen.KubernetesDraft{Mode: "kubeconfig", Kubeconfig: new(clusterDoc)}
	preview, err := f.api.PreviewKubernetesConnection(ctx, apigen.PreviewKubernetesConnectionRequestObject{Params: apigen.PreviewKubernetesConnectionParams{Workspace: ws}, Body: body})
	require.NoError(t, err)
	p := preview.(apigen.PreviewKubernetesConnection200JSONResponse)
	require.Equal(t, "builds", p.DefaultNamespace)
	require.Equal(t, []string{"pipeline"}, p.Contexts)
	req := apigen.SaveKubernetesConnectionRequestObject{Name: name, Params: apigen.SaveKubernetesConnectionParams{Workspace: ws}, Body: body}
	response, err := f.api.SaveKubernetesConnection(ctx, req)
	require.NoError(t, err)
	saved := response.(apigen.SaveKubernetesConnection200JSONResponse)
	require.NotNil(t, saved.Kubernetes)
	require.Equal(t, "https://kube.example.org", saved.Kubernetes.Server)
	list, err := f.api.ListConnections(ctx, apigen.ListConnectionsRequestObject{Params: apigen.ListConnectionsParams{Workspace: ws}})
	require.NoError(t, err)
	for _, v := range []any{preview, response, list} {
		encoded, err := json.Marshal(v)
		require.NoError(t, err)
		require.NotContains(t, string(encoded), "test-cluster-secret")
	}
	require.NoError(t, filepath.WalkDir(f.dataDir, func(path string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		data, err := os.ReadFile(path)
		require.NotContains(t, string(data), "test-cluster-secret")
		return err
	}))
	users := []connection.Consumer{{Name: connection.KubernetesConsumer}}
	require.NoError(t, connection.Admit(ctx, f.store, "ops", name, users, nil, nil))
	require.ErrorIs(t, connection.Admit(ctx, f.store, "other", name, users, nil, nil), connection.ErrNotFound)
	require.Error(t, connection.Admit(ctx, f.store, "ops", name, []connection.Consumer{{Name: "http.request"}}, nil, nil))
	_, err = f.api.DeleteConnection(ctx, apigen.DeleteConnectionRequestObject{Name: name, Params: apigen.DeleteConnectionParams{Workspace: ws}})
	require.Error(t, err)
	body.Id = &saved.Kubernetes.Id
	body.Generation = saved.Generation
	body.Kubeconfig = nil
	body.DefaultNamespace = new("builds")
	body.AllowedNamespaces = &[]string{"qa"}
	body.Disabled = new(true)
	edited, err := f.api.SaveKubernetesConnection(ctx, req)
	require.NoError(t, err)
	require.ErrorContains(t, connection.Admit(ctx, f.store, "ops", name, users, nil, nil), "disabled")
	_, err = f.api.SaveKubernetesConnection(ctx, req)
	require.ErrorContains(t, err, "changed")
	body.Generation = edited.(apigen.SaveKubernetesConnection200JSONResponse).Generation
	body.Disabled = new(false)
	body.Kubeconfig = new(strings.Replace(clusterDoc, "test-cluster-secret", "rotated-secret", 1))
	_, err = f.api.SaveKubernetesConnection(ctx, req)
	require.NoError(t, err)
	c, err := f.store.Get(ctx, connection.Key{Workspace: "ops", Name: name})
	require.NoError(t, err)
	k, err := connection.LoadKubernetes(ctx, f.store, c)
	require.NoError(t, err)
	require.Equal(t, "rotated-secret", k.Token)
	_, err = k.Namespace("qa")
	require.NoError(t, err)
	_, err = k.Namespace("other")
	require.Error(t, err)
	_, err = f.api.DeleteKubernetesConnection(ctx, apigen.DeleteKubernetesConnectionRequestObject{Name: name, Params: apigen.DeleteKubernetesConnectionParams{Workspace: ws, Id: c.ID}})
	require.NoError(t, err)
	require.ErrorIs(t, connection.Admit(ctx, f.store, "ops", name, users, nil, nil), connection.ErrNotFound)
}

type clusterStore struct {
	secret.Store
	value string
}

func (s *clusterStore) GetByRef(_ context.Context, ws, ref string) (*secret.Secret, error) {
	if ws != "ops" || ref != "clusters/ci" {
		return nil, secret.ErrNotFound
	}
	return &secret.Secret{ID: "cluster", ProviderType: secret.ProviderDaguManaged}, nil
}
func (s *clusterStore) ResolveValue(_ context.Context, id string) (string, *secret.VersionMetadata, error) {
	if id != "cluster" {
		return "", nil, secret.ErrNotFound
	}
	return s.value, nil, nil
}

func TestKubernetesSecretRef(t *testing.T) {
	store := &clusterStore{value: clusterDoc}
	f := newConnectionsFixture(t, apiv1.WithSecretStore(store))
	ctx := f.admin()
	ws := new("ops")
	body := &apigen.KubernetesDraft{Mode: "kubeconfig", SecretRef: new("clusters/ci"), DefaultNamespace: new("locked")}
	preview := apigen.PreviewKubernetesConnectionRequestObject{Params: apigen.PreviewKubernetesConnectionParams{Workspace: ws}, Body: body}
	result, err := f.api.PreviewKubernetesConnection(ctx, preview)
	require.NoError(t, err)
	require.Equal(t, "pipeline", result.(apigen.PreviewKubernetesConnection200JSONResponse).Context)
	body.Kubeconfig = new(clusterDoc)
	_, err = f.api.PreviewKubernetesConnection(ctx, preview)
	require.Error(t, err)
	body.Kubeconfig = nil
	body.Mode = "inCluster"
	_, err = f.api.PreviewKubernetesConnection(ctx, preview)
	require.Error(t, err)
	body.Mode = "kubeconfig"
	req := apigen.SaveKubernetesConnectionRequestObject{Name: "build", Params: apigen.SaveKubernetesConnectionParams{Workspace: ws}, Body: body}
	result2, err := f.api.SaveKubernetesConnection(ctx, req)
	require.NoError(t, err)
	require.Equal(t, body.SecretRef, result2.(apigen.SaveKubernetesConnection200JSONResponse).Kubernetes.SecretRef)
	conn, err := f.store.Get(ctx, connection.Key{Workspace: *ws, Name: "build"})
	require.NoError(t, err)
	saved, err := connection.LoadKubernetes(ctx, f.store, conn)
	require.NoError(t, err)
	require.Empty(t, saved.Token)
	require.Empty(t, saved.Key)
	require.Empty(t, saved.Certificate)
	require.Empty(t, saved.CA)
	resolver := secret.NewReferenceResolver(store, *ws)
	store.value = strings.Replace(clusterDoc, "test-cluster-secret", "new-token", 1)
	k, err := kubeconfig.ResolveSecret(ctx, resolver, saved)
	require.NoError(t, err)
	require.Equal(t, "new-token", k.Token)
	require.Equal(t, "locked", k.DefaultNamespace)
	_, err = kubeconfig.ResolveSecret(ctx, secret.NewReferenceResolver(store, "other"), saved)
	require.Error(t, err)
	store.value = strings.Replace(clusterDoc, "kube.example.org", "other.example.org", 1)
	_, err = kubeconfig.ResolveSecret(ctx, resolver, saved)
	require.Error(t, err)
	store.value = "malformed-sensitive-data"
	_, err = f.api.PreviewKubernetesConnection(ctx, preview)
	require.Error(t, err)
	require.NotContains(t, err.Error(), store.value)
}
