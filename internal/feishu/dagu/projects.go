// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package dagu

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/dagucloud/dagu/v2/internal/eventstore"
	"github.com/dagucloud/dagu/v2/internal/feishu"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
)

// ProjectEndpoint belongs to one registered project's own runs. Projects
// share one bot connection, but never a cursor, API or run repository.
type ProjectEndpoint struct {
	API           StepDecider
	Runs          Runs
	Events        *eventstore.Service
	ApprovalScope func(context.Context, feishu.Target, opssettings.FeishuSettings) (feishu.Scope, error)
}

type ProjectResolver func(ctx context.Context, name, id string) (ProjectEndpoint, error)

func (resolve ProjectResolver) lookup(ctx context.Context, name, id string) (ProjectEndpoint, error) {
	if resolve == nil || id == "" || name == "" {
		return ProjectEndpoint{}, errors.New("approval project not configured")
	}
	p, err := resolve(ctx, name, id)
	if err != nil {
		return ProjectEndpoint{}, err
	}
	if p.API == nil || p.Runs == nil || p.Events == nil {
		return ProjectEndpoint{}, errors.New("approval project unavailable")
	}
	return p, nil
}

type projectKey struct{ name, id string }

// Project monitor lifetimes follow the allowlist and registry independently
// of changes to the bot's credentials. A release of a project's API closes
// its reader before a replacement starts at the saved cursor.
func (r *Runtime) followProjects(ctx context.Context, base MonitorConfig) {
	type reader struct {
		events *eventstore.Service
		cancel context.CancelFunc
		done   chan struct{}
	}
	running := map[projectKey]reader{}
	stop := func(key projectKey) {
		entry := running[key]
		entry.cancel()
		<-entry.done
		delete(running, key)
	}
	defer func() {
		for k := range running {
			stop(k)
		}
	}()
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	for {
		settings, err := base.Settings()
		wanted := map[projectKey]ProjectEndpoint{}
		if err == nil {
			for _, route := range settings.Routes {
				key := projectKey{route.Project, route.ProjectID}
				if key.id == "" {
					continue
				}
				if _, ok := wanted[key]; ok {
					continue
				}
				p, err := r.cfg.Project.lookup(ctx, key.name, key.id)
				if err == nil {
					wanted[key] = p
				}
			}
		}
		for k, v := range running {
			if wanted[k].Events != v.events {
				stop(k)
			}
		}
		for k, p := range wanted {
			if _, ok := running[k]; ok {
				continue
			}
			cfg := base
			cfg.Events = p.Events
			cfg.Cards = feishu.ProjectStore(r.store, k.name, k.id)
			cfg.Waits = &Source{Runs: p.Runs, scope: k}
			cfg.project = k
			monitor, err := NewMonitor(cfg)
			if err != nil {
				continue
			}
			runCtx, cancel := context.WithCancel(ctx)
			item := reader{p.Events, cancel, make(chan struct{})}
			running[k] = item
			go func() { defer close(item.done); monitor.Run(runCtx) }()
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		case <-r.routesChanged:
		}
	}
}

func (r *Runtime) runMonitors(ctx context.Context, defaultMonitor *Monitor, base MonitorConfig) {
	var wg sync.WaitGroup
	if r.cfg.Project != nil {
		wg.Go(func() { r.followProjects(ctx, base) })
	}
	defaultMonitor.Run(ctx)
	wg.Wait()
}
