// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package frontend

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"

	"github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/cmn/fileutil"
	"github.com/dagucloud/dagu/v2/internal/cmn/gitmount"
	"github.com/dagucloud/dagu/v2/internal/cmn/logger"
	"github.com/dagucloud/dagu/v2/internal/cmn/logger/tag"
	"github.com/dagucloud/dagu/v2/internal/gitsync"
	"github.com/dagucloud/dagu/v2/internal/persis/store"
	"github.com/dagucloud/dagu/v2/internal/project"
	apiv1 "github.com/dagucloud/dagu/v2/internal/service/frontend/api/v1"
)

// sourceSet owns only one project's extra repositories. The primary service
// reads reservations without taking a lock: ReserveMount publishes the new
// snapshot while holding that service's operation lock.
type sourceSet struct {
	ctx                            context.Context
	projectName, dags, state, data string
	open                           func() (*store.GitSyncStore, error)
	locks                          gitsync.DAGFileLocks
	tokens                         gitsync.TokenSource
	projects                       *projectSyncs
	protected                      []string
	primary                        func() gitsync.Service

	mu      sync.Mutex // settings and shutdown; operations lock only their own binding
	stopped bool
	index   atomic.Pointer[sourceIndex]
}
type sourceIndex map[string]*sourceBinding

type sourceBinding struct {
	gitsync.Source
	owner    *sourceSet
	svc      gitsync.Service
	ops      sync.RWMutex
	retired  bool
	cancel   context.CancelFunc
	starting sync.WaitGroup
}

func (r *sourceBinding) start() {
	if r.svc == nil || !autoStarts(r.Config) {
		return
	}
	ctx, cancel := context.WithCancel(r.owner.ctx)
	r.cancel = cancel
	r.starting.Go(func() {
		if err := r.svc.Start(ctx); err != nil {
			logger.Warn(ctx, "Failed to start repository sync", tag.Error(err))
		}
	})
}

// stop waits for the initial pull as well as the periodic loop. Caller
// holds ops exclusively, so a previously selected source cannot be reused.
func (r *sourceBinding) stop() {
	if r.cancel != nil {
		r.cancel()
		r.starting.Wait()
	}
	if r.svc != nil {
		_ = r.svc.Stop()
	}
}

func (r *sourceBinding) use(fn func(gitsync.Service) error) error {
	r.ops.RLock()
	defer r.ops.RUnlock()
	if r.retired {
		return missingSource()
	}
	return fn(r.svc)
}

func missingSource() error {
	return &apiv1.Error{HTTPStatus: http.StatusNotFound, Code: api.ErrorCodeNotFound, Message: "Git source not found"}
}
func sourceConflict(message string) error {
	return &apiv1.Error{HTTPStatus: http.StatusConflict, Code: api.ErrorCodeConflict, Message: message}
}

func (s *sourceSet) binding(src gitsync.Source) *sourceBinding {
	r := &sourceBinding{Source: src, owner: s}
	if src.Config != nil {
		r.svc = gitsync.NewService(src.Config, filepath.Join(s.dags, src.Mount), "", "", gitsync.SourceStateDir(s.state, src.ID),
			gitsync.WithTokenSource(s.tokens), gitsync.WithDAGFileLocks(s.locks), gitsync.WithSourceMount(s.dags, src.ID))
	}
	return r
}

func (s *sourceSet) excluded(cfg *gitsync.Config) ([]string, error) {
	var result []string
	for _, r := range *s.index.Load() {
		result = append(result, path.Join(cfg.Path, r.Mount))
	}
	return result, nil
}

func (s *sourceSet) stop() {
	if s == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.stopped {
		return
	}
	s.stopped = true
	for _, r := range *s.index.Load() {
		r.ops.Lock()
		r.retired = true
		r.stop()
		r.ops.Unlock()
	}
}

// load runs before the primary is allowed to pull. A server-managed source
// persists its reservation only; the credentials stay in server config.
func (s *sourceSet) load(primary *gitsync.Config, configured []config.GitSyncRepository) error {
	idx := make(sourceIndex)
	s.index.Store(&idx)
	if s.open == nil {
		if len(configured) != 0 {
			return fmt.Errorf("Git source settings unavailable")
		}
		return nil
	}
	st, err := s.open()
	if err != nil {
		return err
	}
	stored, err := st.Sources(s.ctx)
	if err != nil {
		return err
	}
	if len(stored) == 0 && len(configured) == 0 {
		return nil
	}
	lock, err := lockSettings(s.ctx, s.data)
	if err != nil {
		return err
	}
	defer func() { _ = lock.Unlock() }()
	stored, err = st.Sources(s.ctx)
	if err != nil {
		return err
	}
	for _, src := range stored {
		idx[src.ID] = s.binding(src)
	}
	// Validate every binding before reserving any of the configured mounts.
	pending := map[string]bool{}
	for _, item := range configured {
		if !config.ValidGitSourceID(item.ID) {
			return fmt.Errorf("invalid Git source ID")
		}
		prev := idx[item.ID]
		if prev != nil && prev.Config != nil {
			return fmt.Errorf("Git source %q already exists in project settings", item.ID)
		}
		src := gitsync.Source{ID: item.ID, Mount: "repos/" + item.ID, Managed: true, Config: gitsync.NewConfigFromGlobal(item.GitSyncConfig)}
		pending[item.ID] = prev == nil || !prev.Managed
		idx[item.ID] = s.binding(src)
	}
	others := map[string]*gitsync.Config{"primary": primary}
	if p := s.projects; p != nil {
		persisted, err := p.stores.StoredGitSync(s.ctx)
		if err != nil {
			return err
		}
		for key, c := range persisted {
			if !strings.HasPrefix(key, s.projectName+"/") {
				others[key] = c
			}
		}
		if s.projectName != project.DefaultName {
			others[project.DefaultName] = p.gitSync
			p.sources.addConfigs(others, "")
		}
	}
	ids := slices.Sorted(maps.Keys(idx))
	for _, id := range ids {
		r := idx[id]
		if r.Config == nil {
			continue
		}
		if err := s.checkMount(r.Mount); err != nil {
			return err
		}
		if err := gitsync.CheckSource(r.Source, others); err != nil {
			return err
		}
		others[s.projectName+"/"+id] = r.Config
	}
	for _, id := range ids {
		r := idx[id]
		if !r.Managed {
			continue
		}
		// Removing a file-managed source leaves the same reservation as
		// unlinking it in the UI. Re-adding it requires a free directory.
		if r.Config == nil {
			r.Managed = false
			if err := st.SaveSource(s.ctx, r.Source); err != nil {
				return err
			}
			continue
		}
		if pending[id] {
			if err := gitsync.ReserveMount(gitsync.NewService(primary, s.dags, "", "", s.state), r.Mount, func() error {
				return st.SaveSource(s.ctx, r.Source)
			}); err != nil {
				return err
			}
		}
		// A config-file edit bypasses change. Don't treat state left by a
		// different remote as evidence that local changes can be discarded.
		dir := gitsync.SourceStateDir(s.state, id)
		state, err := gitsync.NewStateManager(dir).GetState()
		if err != nil {
			return err
		}
		if pending[id] || state.Repository != "" && (state.Repository != r.Config.Repository || state.Branch != r.Config.Branch) {
			if err := fileutil.RemoveAll(dir); err != nil {
				return err
			}
		}
	}
	for _, r := range idx {
		if err := gitmount.Set(s.state, r.ID, r.Config != nil); err != nil {
			return err
		}
	}
	return nil
}

func (s *sourceSet) start() {
	if s == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.stopped {
		for _, r := range *s.index.Load() {
			r.start()
		}
	}
}

// A request resolves its project through the live cache. It never captures
// a previous project's service after a release and re-open.
type sourceResolver func() (*sourceSet, error)

func (p *projectSyncs) sourcesFor(proj project.Project) sourceResolver {
	return func() (*sourceSet, error) {
		running, err := p.lookup(proj)
		if err != nil {
			return nil, err
		}
		if running.sources == nil {
			return nil, errSyncUnready(proj)
		}
		return running.sources, nil
	}
}

func (f sourceResolver) ListSources(context.Context) ([]gitsync.Source, error) {
	s, err := f()
	if err != nil {
		return nil, err
	}
	idx := *s.index.Load()
	sources := make([]gitsync.Source, 0, len(idx))
	for _, id := range slices.Sorted(maps.Keys(idx)) {
		r := idx[id]
		if r.Config != nil {
			src, cfg := r.Source, *r.Config
			src.Config = &cfg
			sources = append(sources, src)
		}
	}
	return sources, nil
}

func (f sourceResolver) OpenSource(_ context.Context, id string) (apiv1.SyncService, error) {
	s, err := f()
	if err != nil {
		return nil, err
	}
	r := (*s.index.Load())[id]
	if r == nil || r.Config == nil {
		return nil, missingSource()
	}
	return projectSyncService{source: r}, nil
}

func (f sourceResolver) CreateSource(ctx context.Context, id string, update func(*gitsync.Config) error) error {
	s, err := f()
	if err != nil {
		return err
	}
	_, err = s.change(ctx, id, nil, update)
	return err
}

func (f sourceResolver) DeleteSource(ctx context.Context, id string) error {
	s, err := f()
	if err != nil {
		return err
	}
	prev := (*s.index.Load())[id]
	if prev == nil || prev.Config == nil {
		return missingSource()
	}
	_, err = s.change(ctx, id, prev, nil)
	return err
}

func (s *sourceSet) addConfigs(dst map[string]*gitsync.Config, exclude string) {
	if s == nil {
		return
	}
	for id, r := range *s.index.Load() {
		if r.Config != nil && id != exclude {
			dst[s.projectName+"/"+id] = r.Config
		}
	}
}

func (s *sourceSet) checkPrimary(c *gitsync.Config) error {
	if s == nil {
		return nil
	}
	others := make(map[string]*gitsync.Config)
	s.addConfigs(others, "")
	if len(others) == 0 {
		return nil
	}
	return gitsync.CheckProjectSync(nil, s.projectName, c, others)
}

func (s *sourceSet) checkMount(mount string) error {
	target := filepath.Join(s.dags, mount)
	for _, other := range s.protected {
		if other == "" {
			continue
		}
		inside := func(a, b string) bool {
			rel, err := filepath.Rel(a, b)
			return err == nil && filepath.IsLocal(rel)
		}
		if inside(other, target) || inside(target, other) {
			return &gitsync.ValidationError{Field: "mount", Message: "repository mount overlaps a reserved directory"}
		}
	}
	return nil
}

// change serializes settings with primary saves and other servers sharing
// data. An edit is tied to the binding selected at the start of the request.
func (s *sourceSet) change(ctx context.Context, id string, prev *sourceBinding, update func(*gitsync.Config) error) (*gitsync.Config, error) {
	if !config.ValidGitSourceID(id) {
		return nil, &gitsync.ValidationError{Field: "id", Message: "invalid source ID"}
	}
	if s.projects != nil {
		s.projects.saves.Lock()
		defer s.projects.saves.Unlock()
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.stopped || s.open == nil {
		return nil, missingSource()
	}
	idx := *s.index.Load()
	old := idx[id]
	if prev == nil && old != nil && old.Config != nil {
		return nil, sourceConflict("Git source already exists")
	}
	if prev != nil && old != prev {
		return nil, sourceConflict("Git source changed; reload it before saving")
	}
	if old != nil && old.Managed && old.Config != nil {
		return nil, sourceConflict("Edit this Git source in server configuration")
	}
	st, err := s.open()
	if err != nil {
		return nil, err
	}
	lock, err := lockSettings(ctx, s.data)
	if err != nil {
		return nil, err
	}
	defer func() { _ = lock.Unlock() }()
	stored, err := st.Sources(ctx)
	if err != nil {
		return nil, err
	}
	others := make(map[string]*gitsync.Config)
	var saved *gitsync.Config
	for _, item := range stored {
		if item.ID == id {
			saved = item.Config
			continue
		}
		others[s.projectName+"/"+item.ID] = item.Config
	}
	if (saved != nil) != (prev != nil) || (saved != nil && *saved != *prev.Config) {
		return nil, sourceConflict("Git source changed on another server; reload before saving")
	}
	primary := s.primary()
	if primary == nil {
		primary = gitsync.NewService(&gitsync.Config{}, s.dags, "", "", s.state)
	}
	src := gitsync.Source{ID: id, Mount: "repos/" + id}
	if update != nil {
		if err := s.checkMount(src.Mount); err != nil {
			return nil, err
		}
		c := gitsync.Config{Branch: "main"}
		if saved != nil {
			c = *saved
		}
		if err := storedUpdate(update)(&c); err != nil {
			return nil, err
		}
		src.Config = &c
		if s.projects != nil {
			p := s.projects
			persisted, err := p.stores.StoredGitSync(ctx)
			if err != nil {
				return nil, err
			}
			delete(persisted, s.projectName+"/"+id)
			for name, c := range persisted {
				others["stored "+name] = c
			}
			p.mu.Lock()
			known := p.known
			others[project.DefaultName] = p.gitSync
			for k, r := range p.running {
				others[p.names[k]] = p.settings[k]
				if r.sources != s {
					r.sources.addConfigs(others, "")
				}
			}
			p.mu.Unlock()
			if !known {
				return nil, errSettingsNotKnown
			}
			if p.sources != s {
				p.sources.addConfigs(others, "")
			}
		}
		s.addConfigs(others, id)
		if s.projects != nil && s.projectName != project.DefaultName && s.projects.defaultStore != nil {
			defaultStore, err := s.projects.defaultStore()
			if err != nil {
				return nil, err
			}
			extra, err := defaultStore.Sources(ctx)
			if err != nil {
				return nil, err
			}
			for _, item := range extra {
				if item.Config != nil {
					others["stored default/"+item.ID] = item.Config
				}
			}
		}
		cfg, err := primary.GetConfig(ctx)
		if err != nil {
			return nil, err
		}
		others["current primary"] = cfg
		if err := gitsync.CheckSource(src, others); err != nil {
			return nil, err
		}
	}
	if prev != nil {
		prev.ops.Lock()
		defer prev.ops.Unlock()
		prev.stop()
		defer func() {
			if !prev.retired {
				prev.start()
			}
		}()
	}
	commit := func() error { return s.commit(ctx, st, src, prev) }
	if prev == nil {
		err = gitsync.ReserveMount(primary, src.Mount, commit)
	} else {
		err = commit()
	}
	if err != nil {
		return nil, err
	}
	if src.Config == nil {
		return nil, nil
	}
	result := *src.Config
	return &result, nil
}

// commit is called with settings and any previous binding locked.
// Restore the previous clone and configuration on persistence failure.
func (s *sourceSet) commit(ctx context.Context, st *store.GitSyncStore, src gitsync.Source, prev *sourceBinding) error {
	id := src.ID
	// A clone and its state belong to a single remote. Never reuse a
	// previous binding's tracking state for a different repository.
	reset := src.Config != nil && (prev == nil || prev.Config.Repository != src.Config.Repository || prev.Config.Branch != src.Config.Branch)
	dir := gitsync.SourceStateDir(s.state, id)
	aside := dir + ".previous"
	moved := false
	if reset {
		if err := fileutil.RemoveAll(aside); err != nil {
			return err
		}
		err := fileutil.Rename(dir, aside)
		if err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
		moved = err == nil
	}
	success := false
	defer func() {
		if moved {
			if success {
				_ = fileutil.RemoveAll(aside)
			} else if err := fileutil.Rename(aside, dir); err != nil {
				logger.Error(ctx, "Failed to restore Git repository state", tag.Error(err))
			}
		}
	}()
	if err := st.SaveSource(ctx, src); err != nil {
		return err
	}
	if err := gitmount.Set(s.state, id, src.Config != nil); err != nil {
		rollback := gitsync.Source{ID: id}
		if prev != nil {
			rollback = prev.Source
		}
		return errors.Join(err, st.SaveSource(context.WithoutCancel(ctx), rollback))
	}
	if prev != nil {
		prev.retired = true
	}
	next := maps.Clone(*s.index.Load())
	next[id] = s.binding(src)
	s.index.Store(&next)
	success = true
	next[id].start()
	return nil
}
