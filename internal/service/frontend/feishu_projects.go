// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package frontend

import (
	"context"
	"errors"

	"github.com/dagucloud/dagu/v2/internal/audit"
	bridge "github.com/dagucloud/dagu/v2/internal/feishu/dagu"
	"github.com/dagucloud/dagu/v2/internal/project"
	api "github.com/dagucloud/dagu/v2/internal/service/frontend/api/v1"
)

// A card carries no project input. Resolve the server's stored project ID
// again on every decision, using the same API and grants as its web UI.
func (srv *Server) feishuProject(ctx context.Context, name, id string) (bridge.ProjectEndpoint, error) {
	p, err := srv.approvalProjects.GetByID(ctx, id)
	if err != nil || p.ID != id || p.Name != name || p.Deleting || p.Name == project.DefaultName {
		return bridge.ProjectEndpoint{}, errors.New("approval project is unavailable")
	}
	a, ok := srv.projectAPIs.get(p)
	if !ok || a.ApprovalEvents() == nil {
		return bridge.ProjectEndpoint{}, errors.New("project approval API is unavailable")
	}
	stores, ok := srv.projectAPIs.open(p)
	if !ok || stores.DAGRunRepository == nil {
		return bridge.ProjectEndpoint{}, errors.New("project run repository is unavailable")
	}
	return bridge.ProjectEndpoint{
		API: projectApprovals{a, p}, Runs: stores.DAGRunRepository, Events: a.ApprovalEvents(),
		ApprovalScope: a.FeishuApprovalScope,
	}, nil
}

type projectApprovals struct {
	*api.API
	project project.Project
}

func (a projectApprovals) TrustedUserContext(ctx context.Context, userID string, source audit.SourceContext) (context.Context, error) {
	return a.TrustedProjectUserContext(ctx, userID, source, a.project.Name, a.project.ID)
}
