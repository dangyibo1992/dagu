// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package scheduler

import (
	"log/slog"

	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	notificationmodel "github.com/dagucloud/dagu/v2/internal/notification"
	"github.com/dagucloud/dagu/v2/internal/persis"
	"github.com/dagucloud/dagu/v2/internal/service/chatbridge"
	notificationservice "github.com/dagucloud/dagu/v2/internal/service/notification"
)

func newNotificationMonitor(cfg *config.Config, deps Dependencies, projectID, projectName string, displayName func() string) *chatbridge.NotificationMonitor {
	if deps.NotificationStore == nil || deps.NotificationState == nil {
		return nil
	}
	var lease chatbridge.Lease
	if deps.NewNotificationLease != nil {
		lease = deps.NewNotificationLease()
	}
	service := newNotificationService(cfg, deps.NotificationStore, deps.DAGRepository, deps.DAGRunRepository,
		notificationservice.WithConnections(deps.NotificationConnections),
		notificationservice.WithProject(projectName),
		notificationservice.WithProjectID(projectID),
		notificationservice.WithProjectDisplayName(displayName))
	return chatbridge.NewNotificationMonitor(
		deps.EventService,
		deps.NotificationState,
		lease,
		service,
		slog.Default(),
		chatbridge.DefaultNotificationMonitorConfig(),
	)
}

func newNotificationService(
	cfg *config.Config,
	store notificationmodel.Store,
	dagRepository *persis.DAGRepository,
	dagRunRepository *persis.DAGRunRepository,
	opts ...notificationservice.Option,
) *notificationservice.Service {
	base := []notificationservice.Option{
		notificationservice.WithPublicURL(cfg.Server.PublicURL),
		notificationservice.WithCardRuns(dagRunRepository),
		notificationservice.WithProjectsEnabled(cfg.ProjectsEnabled),
	}
	// Command channels run shell commands, so they need the same server
	// permissions as writing and running DAGs.
	if cfg.Server.Permissions[config.PermissionWriteDAGs] && cfg.Server.Permissions[config.PermissionRunDAGs] {
		base = append(base, notificationservice.WithCommandChannels(cfg.Core.BaseEnv.WithoutCredentials(), dagRunRepository))
	}
	return notificationservice.New(store, dagRepository, append(base, opts...)...)
}
