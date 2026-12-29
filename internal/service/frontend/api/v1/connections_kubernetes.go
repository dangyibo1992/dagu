// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"context"
	"errors"
	"math"
	"net/http"
	"slices"
	"time"

	"github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/audit"
	"github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/connection"
	"github.com/dagucloud/dagu/v2/internal/connection/kubeconfig"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/pagination"
	"github.com/dagucloud/dagu/v2/internal/persis"
	"github.com/dagucloud/dagu/v2/internal/secret"
	"github.com/dagucloud/dagu/v2/internal/workspace"
)

func (a *API) kubernetesOwner(ctx context.Context, ws *string) (string, error) {
	if err := a.requireAdmin(ctx); err != nil {
		return "", err
	}
	owner, err := a.connectionWorkspace(ctx, ws, auth.Role.CanManageAudit)
	if err != nil {
		return "", err
	}
	return owner, a.requireWorkspaceExists(ctx, owner)
}

func (a *API) kubernetesConnection(ctx context.Context, name string, ws *string) (*connection.Connection, error) {
	owner, err := a.kubernetesOwner(ctx, ws)
	if err != nil {
		return nil, err
	}
	c, err := a.connectionStore.Get(ctx, connection.Key{Workspace: owner, Name: name})
	if errors.Is(err, connection.ErrNotFound) || (err == nil && c.Provider != connection.ProviderKubernetes) {
		return nil, errConnectionNotFound
	}
	return c, err
}

func kubernetesSettings(k *connection.KubernetesCredential, id string, contexts []string) *api.KubernetesSettings {
	var ref *string
	if k.SecretRef != "" {
		ref = &k.SecretRef
	}
	return &api.KubernetesSettings{SecretRef: ref, Id: id, Mode: k.Mode, Context: k.Context, Contexts: nonNil(contexts), Server: k.Server, DefaultNamespace: k.DefaultNamespace, AllowedNamespaces: nonNil(k.AllowedNamespaces), Disabled: k.Disabled}
}

func (a *API) clusterSecrets(ws string) *secret.ReferenceResolver {
	if a.connectionProject() != "" {
		return secret.NewProjectReferenceResolver(a.secretStore)
	}
	return secret.NewReferenceResolver(a.secretStore, ws)
}

func (a *API) parseKubernetesDraft(ctx context.Context, ws string, body *api.KubernetesDraft) (*connection.KubernetesCredential, []string, error) {
	if body == nil {
		return nil, nil, badConnectionRequest("missing Kubernetes configuration")
	}
	if body.SecretRef != nil {
		if body.Kubeconfig != nil || string(body.Mode) != kubeconfig.Imported {
			return nil, nil, badConnectionRequest("secretRef requires kubeconfig mode without a file")
		}
		k, names, err := kubeconfig.FromSecret(ctx, a.clusterSecrets(ws), *body.SecretRef, valueOf(body.Context))
		if err != nil {
			return nil, nil, badConnectionRequest(err.Error())
		}
		return k, names, nil
	}
	switch string(body.Mode) {
	case kubeconfig.Imported:
		k, contexts, err := kubeconfig.Import([]byte(valueOf(body.Kubeconfig)), valueOf(body.Context))
		if err != nil {
			return nil, nil, badConnectionRequest(kubeconfig.ErrInvalid.Error())
		}
		return k, contexts, nil
	case kubeconfig.InCluster:
		if body.Kubeconfig != nil || valueOf(body.Context) != "" {
			return nil, nil, badConnectionRequest("in-cluster mode takes no kubeconfig or context")
		}
		k, err := kubeconfig.Discover()
		if err != nil {
			return nil, nil, badConnectionRequest("in-cluster ServiceAccount not available on this server")
		}
		return k, nil, nil
	default:
		return nil, nil, badConnectionRequest("unknown Kubernetes authentication mode")
	}
}

func (a *API) PreviewKubernetesConnection(ctx context.Context, r api.PreviewKubernetesConnectionRequestObject) (api.PreviewKubernetesConnectionResponseObject, error) {
	ws, err := a.kubernetesOwner(ctx, r.Params.Workspace)
	if err != nil {
		return nil, err
	}
	k, contexts, err := a.parseKubernetesDraft(ctx, ws, r.Body)
	if err != nil {
		return nil, err
	}
	return api.PreviewKubernetesConnection200JSONResponse(*kubernetesSettings(k, "", contexts)), nil
}

var errKubernetesChanged = &Error{HTTPStatus: http.StatusConflict, Code: api.ErrorCodeConflict, Message: "Kubernetes connection changed. Reload before editing."}

func (a *API) SaveKubernetesConnection(ctx context.Context, r api.SaveKubernetesConnectionRequestObject) (api.SaveKubernetesConnectionResponseObject, error) {
	ws, err := a.kubernetesOwner(ctx, r.Params.Workspace)
	if err != nil {
		return nil, err
	}
	b := r.Body
	if b == nil || connection.ValidateName(r.Name) != nil || (b.Generation == nil) != (b.Id == nil) {
		return nil, badConnectionRequest("invalid connection name or revision")
	}
	creating := b.Generation == nil
	var c *connection.Connection
	var k *connection.KubernetesCredential
	if !creating {
		c, err = a.kubernetesConnection(ctx, r.Name, r.Params.Workspace)
		if err != nil {
			return nil, err
		}
		if c.ID != *b.Id {
			return nil, errKubernetesChanged
		}
		if b.Kubeconfig == nil && b.SecretRef == nil {
			s, err := a.connectionStore.TokenState(ctx, c)
			if err != nil || s.Kubernetes == nil {
				return nil, badConnectionRequest("Kubernetes connection is unavailable")
			}
			if s.Kubernetes.Mode == string(b.Mode) {
				if b.Context != nil && *b.Context != s.Kubernetes.Context {
					return nil, badConnectionRequest("a new kubeconfig is required to change context")
				}
				copy := *s.Kubernetes
				k = &copy
			}
		}
		if valueOf(b.DefaultNamespace) == "" || b.AllowedNamespaces == nil || b.Disabled == nil {
			return nil, badConnectionRequest("editing requires the complete namespace and enablement policy")
		}
	}
	if k == nil {
		var contexts []string
		k, contexts, err = a.parseKubernetesDraft(ctx, ws, b)
		if len(contexts) > 1 && valueOf(b.Context) == "" {
			return nil, badConnectionRequest("select a kubeconfig context")
		}
		if err != nil {
			return nil, err
		}
	}
	if err := kubeconfig.SetPolicy(k, valueOf(b.DefaultNamespace), valueOf(b.AllowedNamespaces), valueOf(b.Disabled)); err != nil {
		return nil, badConnectionRequest(err.Error())
	}
	if creating {
		c, err = a.storeConnection(ctx, &connection.Connection{Name: r.Name, Workspace: ws, Provider: connection.ProviderKubernetes, Grant: connection.GrantNone, Holder: connection.HolderLocal})
		if err != nil {
			return nil, err
		}
	}
	state, err := a.connectionStore.UpdateTokenState(ctx, c, func(st *connection.TokenState) error {
		if st.Generation != valueOf(b.Generation) || (creating && st.Kubernetes != nil) {
			return errKubernetesChanged
		}
		st.Kubernetes = k
		st.Generation++
		st.Status = connection.TokenStatusConnected
		st.RefreshedAt = time.Now().UTC()
		return nil
	})
	if err != nil {
		if creating {
			err = errors.Join(err, a.connectEngine.Remove(context.WithoutCancel(ctx), c))
		}
		if errors.Is(err, errKubernetesChanged) {
			return nil, errKubernetesChanged
		}
		return nil, connectionWriteError("save Kubernetes connection", err)
	}
	a.logAudit(ctx, audit.CategoryConnection, "connection_kubernetes_save", connectionAuditDetails(c))
	resp := toConnectionResponse(c, state)
	if a.connectionProject() != "" {
		resp.Workspace = globalConnectionWorkspace
	}
	return api.SaveKubernetesConnection200JSONResponse(resp), nil
}

func (a *API) TestKubernetesConnection(ctx context.Context, r api.TestKubernetesConnectionRequestObject) (api.TestKubernetesConnectionResponseObject, error) {
	c, err := a.kubernetesConnection(ctx, r.Name, r.Params.Workspace)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, badConnectionRequest("missing Kubernetes check options")
	}
	k, err := connection.LoadKubernetes(ctx, a.connectionStore, c)
	if err == nil && k.SecretRef != "" {
		k, err = kubeconfig.ResolveSecret(ctx, a.clusterSecrets(c.Workspace), k)
	}
	if err != nil {
		return nil, badConnectionRequest(err.Error())
	}
	ns, err := k.Namespace(valueOf(r.Body.Namespace))
	if err != nil {
		return nil, badConnectionRequest(err.Error())
	}
	result, missing := kubeconfig.Check(ctx, k, ns, valueOf(r.Body.CloudTools))
	a.logAudit(ctx, audit.CategoryConnection, "connection_kubernetes_test", connectionAuditDetails(c))
	return api.TestKubernetesConnection200JSONResponse{Location: "server", Namespace: ns, Result: api.KubernetesResultResult(result), Missing: nonNil(missing)}, nil
}

func (a *API) DeleteKubernetesConnection(ctx context.Context, r api.DeleteKubernetesConnectionRequestObject) (api.DeleteKubernetesConnectionResponseObject, error) {
	c, err := a.kubernetesConnection(ctx, r.Name, r.Params.Workspace)
	if err != nil {
		return nil, err
	}
	if c.ID != r.Params.Id {
		return nil, errKubernetesChanged
	}
	if err := a.removeConnection(ctx, c); err != nil {
		return nil, err
	}
	return api.DeleteKubernetesConnection204Response{}, nil
}

// Scan only on demand. The listing index alone can omit local DAGs.
func (a *API) KubernetesConnectionUsage(ctx context.Context, r api.KubernetesConnectionUsageRequestObject) (api.KubernetesConnectionUsageResponseObject, error) {
	c, err := a.kubernetesConnection(ctx, r.Name, r.Params.Workspace)
	if err != nil {
		return nil, err
	}
	result := api.KubernetesConnectionUsage200JSONResponse{Workflows: []string{}}
	if a.dagRepository == nil {
		result.Incomplete = true
		return result, nil
	}
	ctx = persis.WithDAGLookupScope(ctx)
	// The repository builds the complete catalog before slicing it. Read
	// it once, including secondary DAG directories, like calendar removal.
	pg := pagination.NewPaginator(1, math.MaxInt)
	dags, issues, err := a.dagRepository.ListIncludingSearchPaths(ctx, persis.DAGListOptions{Paginator: &pg})
	if err != nil {
		return nil, err
	}
	result.Incomplete = len(issues) > 0
	for _, entry := range dags.Items {
		dag, err := a.dagRepository.GetDetails(ctx, entry.ID, persis.DAGLoadOptions{})
		if err != nil || dag == nil {
			result.Incomplete = true
			continue
		}
		if referencesCluster(dag, c, a.connectionProject() != "") {
			result.Workflows = append(result.Workflows, dag.Name)
		}
	}
	slices.Sort(result.Workflows)
	return result, nil
}

func referencesCluster(dag *ir.DAG, c *connection.Connection, project bool) bool {
	ws, state := workspace.WorkspaceLabelFromLabels(dag.Labels)
	if project || (state != workspace.WorkspaceLabelInvalid && secret.NormalizeWorkspace(ws) == c.Workspace) {
		for _, ref := range dag.Connections {
			if ref.Name == c.Name && slices.Contains(ref.Consumers, connection.KubernetesConsumer) {
				return true
			}
		}
	}
	for _, local := range dag.LocalDAGs {
		if referencesCluster(local, c, project) {
			return true
		}
	}
	return false
}
