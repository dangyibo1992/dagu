// SPDX-License-Identifier: GPL-3.0-or-later

package frontend

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/dagucloud/dagu/v2/internal/cmn/logger"
	"github.com/dagucloud/dagu/v2/internal/cmn/logger/tag"
	"github.com/dagucloud/dagu/v2/internal/gitsync"
	"github.com/dagucloud/dagu/v2/internal/gitsync/pushhook"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	"github.com/dagucloud/dagu/v2/internal/project"
	"github.com/dagucloud/dagu/v2/internal/secret"
	secretref "github.com/dagucloud/dagu/v2/internal/secret/ref"
	"github.com/dagucloud/dagu/v2/internal/service/frontend/api/pathutil"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

const gitLabPath = "hooks/gitlab"
const gitLabPrefix = "gitlab-push/"

type pullService interface {
	GetConfig(context.Context) (*gitsync.Config, error)
	Pull(context.Context) (*gitsync.SyncResult, error)
}

type gitLabTarget struct {
	kind    string
	svc     pullService
	secrets secret.Store
}

type gitLabResolver func(context.Context, string, string) (gitLabTarget, error)

type gitLabHooks struct {
	resolve  gitLabResolver
	queue    *pushhook.Coalescer
	requests chan struct{}
}

func newGitLabHooks(resolve gitLabResolver) (*gitLabHooks, error) {
	h := &gitLabHooks{resolve: resolve, requests: make(chan struct{}, 16)}
	q, err := pushhook.NewCoalescer(pushhook.Options{Pull: h.pull})
	h.queue = q
	return h, err
}

// Resolve separately for every delivery and pull. A recreated project with
// the same name must never inherit the original project's callback.
func (srv *Server) gitLabTarget(ctx context.Context, name, source string) (gitLabTarget, error) {
	t := gitLabTarget{svc: srv.syncService, secrets: srv.hookSecrets}
	set := srv.gitSources
	id := project.DefaultName
	if srv.approvalProjects != nil {
		p, err := srv.approvalProjects.Get(ctx, name)
		if err != nil || p.Deleting || p.ID == "" {
			return gitLabTarget{}, project.ErrNotFound
		}
		id = p.ID
		if !strings.EqualFold(p.Name, project.DefaultName) {
			if srv.projectSyncs == nil {
				return gitLabTarget{}, errSyncUnready(p)
			}
			running, err := srv.projectSyncs.lookup(p)
			if err != nil {
				return gitLabTarget{}, err
			}
			set = running.sources
			t.svc = projectSyncService{syncs: srv.projectSyncs, project: p}
			t.secrets = running.stores.SecretStore(ctx)
		}
	} else if name != project.DefaultName {
		return gitLabTarget{}, project.ErrNotFound
	}
	if source != "default" {
		if set == nil || set.index.Load() == nil {
			return gitLabTarget{}, missingSource()
		}
		svc, err := sourceResolver(func() (*sourceSet, error) { return set, nil }).OpenSource(ctx, source)
		if err != nil {
			return gitLabTarget{}, err
		}
		t.svc = svc
	}
	if t.svc == nil {
		return gitLabTarget{}, missingSource()
	}
	t.kind = gitLabPrefix + id + "/" + source
	return t, nil
}

func (t gitLabTarget) token(ctx context.Context, ref string) (string, error) {
	_, token, err := secret.NewProjectReferenceResolver(t.secrets).ReadReference(ctx, secretref.Ref{Ref: ref})
	if err != nil || token == "" || strings.TrimSpace(token) != token || strings.ContainsAny(token, "\r\n") {
		return "", errors.New("webhook secret unavailable")
	}
	return token, nil
}

// Server configuration can change the default project's repositories
// outside storedUpdate. Retire stale callbacks before accepting requests,
// even if no event arrives before the next configuration change.
func retireChangedGitLabHooks(primary *gitsync.Config, sources *sourceSet) error {
	if !opssettings.Configured() {
		return nil
	}
	state, err := opssettings.Read()
	if err != nil {
		return err
	}
	for kind, item := range state.Items {
		if !item.Enabled || !strings.HasPrefix(kind, gitLabPrefix) || !strings.EqualFold(item.Fields["project"], project.DefaultName) {
			continue
		}
		cfg := primary
		if id := item.Fields["source"]; id != "default" {
			cfg = nil
			if source := (*sources.index.Load())[id]; source != nil {
				cfg = source.Config
			}
		}
		if cfg != nil && cfg.PullTarget() == item.Fields["target"] {
			continue
		}
		state, err = opssettings.Commit(state.Revision, "system", "delete", opssettings.Item{Kind: kind})
		if err != nil {
			return err
		}
	}
	return nil
}

type gitLabDraft struct {
	Revision  *int64 `json:"revision"`
	Enabled   *bool  `json:"enabled"`
	ProjectID int64  `json:"gitlabProjectId"`
	SecretRef string `json:"secretRef"`
	Target    string `json:"target"`
}

func (o *operations) gitLabSettings(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	actor := o.admin(w, r)
	if actor == nil {
		return
	}
	ctx := r.Context()
	name, source := r.URL.Query().Get("project"), r.URL.Query().Get("sourceId")
	if name == "" || source == "" {
		opsError(w, 400, "Select a project and repository.")
		return
	}
	target, err := o.gitlab.resolve(ctx, name, source)
	if err != nil {
		opsError(w, 404, "Repository unavailable.")
		return
	}
	cfg, err := target.svc.GetConfig(ctx)
	if err != nil || cfg == nil {
		opsError(w, 503, "Git sync unavailable.")
		return
	}
	st, err := opssettings.Read()
	if err != nil {
		opsError(w, 503, "Configure DAGU_OPS_DIR and DAGU_OPS_KEY_FILE.")
		return
	}
	pin := cfg.PullTarget()
	item := st.Items[target.kind]
	if item.Fields["target"] != pin {
		// Do not prefill credentials from a former repository.
		item = opssettings.Item{}
	}
	if r.Method == http.MethodPut {
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
		dec.DisallowUnknownFields()
		var v gitLabDraft
		if dec.Decode(&v) != nil || dec.Decode(&struct{}{}) != io.EOF || v.Revision == nil || v.Enabled == nil {
			opsError(w, 400, "Invalid webhook settings.")
			return
		}
		if *v.Revision != st.Revision || v.Target != pin {
			opsError(w, 409, "Settings changed. Reload and try again.")
			return
		}
		callback := ""
		if *v.Enabled {
			if v.ProjectID <= 0 || v.ProjectID > 9007199254740991 || secret.ValidateRef(v.SecretRef) != nil || !cfg.Enabled || cfg.Branch == "" || cfg.Repository == "" {
				opsError(w, 400, "Check the repository, GitLab project ID and secret reference.")
				return
			}
			if _, err := target.token(ctx, v.SecretRef); err != nil {
				opsError(w, 422, "Choose an active Dagu secret with a valid token.")
				return
			}
			callback = item.Fields["callback"]
			if callback == "" {
				callback = uuid.NewString()
			}
		} else {
			v.ProjectID, _ = strconv.ParseInt(item.Fields["projectID"], 10, 64)
			v.SecretRef = item.Fields["ref"]
		}
		// Every save gets a unique generation, so the same GitLab event can
		// update two mounts while queued work for a disabled binding expires.
		item = opssettings.Item{Kind: target.kind, Enabled: *v.Enabled, Fields: map[string]string{
			"project": name, "source": source, "branch": cfg.Branch, "target": pin,
			"projectID": strconv.FormatInt(v.ProjectID, 10), "ref": v.SecretRef,
			"callback": callback, "generation": strconv.FormatInt(st.Revision+1, 10),
		}}
		st, err = opssettings.Commit(st.Revision, actor.Username, "save", item)
		if errors.Is(err, opssettings.ErrConflict) {
			opsError(w, 409, "Settings changed. Reload and try again.")
			return
		}
		if err != nil {
			opsError(w, 503, "Cannot save webhook settings.")
			return
		}
	}
	refs := []string{}
	if target.secrets != nil {
		scope := secret.GlobalWorkspace
		list, listErr := target.secrets.List(ctx, secret.ListOptions{Workspace: &scope})
		if listErr == nil {
			for _, s := range list {
				if s.ProviderType == secret.ProviderDaguManaged && s.Status == secret.StatusActive {
					refs = append(refs, s.Ref)
				}
			}
			slices.Sort(refs)
		}
	}
	f := item.Fields
	projectID, _ := strconv.ParseInt(f["projectID"], 10, 64)
	enabled := item.Enabled && cfg.IsValid()
	callback := ""
	if enabled {
		callback = pathutil.BuildPublicEndpointPath(o.base, gitLabPath) + "/" + f["callback"]
		if o.public != "" {
			callback = strings.TrimRight(o.public, "/") + "/" + gitLabPath + "/" + f["callback"]
		}
	}
	replyOps(w, 200, map[string]any{
		"revision": st.Revision, "enabled": enabled, "branch": cfg.Branch, "target": pin,
		"gitlabProjectId": projectID, "secretRef": f["ref"], "secretRefs": refs, "callback": callback,
	})
}

func (h *gitLabHooks) find(ctx context.Context, field, value string) (opssettings.Item, gitLabTarget, error) {
	st, err := opssettings.Read()
	if err != nil {
		return opssettings.Item{}, gitLabTarget{}, err
	}
	for kind, item := range st.Items {
		if !item.Enabled || !strings.HasPrefix(kind, gitLabPrefix) || item.Fields[field] != value {
			continue
		}
		t, err := h.resolve(ctx, item.Fields["project"], item.Fields["source"])
		if err != nil || t.kind != kind {
			break
		}
		cfg, err := t.svc.GetConfig(ctx)
		if err != nil {
			return opssettings.Item{}, gitLabTarget{}, err
		}
		if cfg == nil || !cfg.IsValid() || cfg.PullTarget() != item.Fields["target"] {
			break
		}
		return item, t, nil
	}
	return opssettings.Item{}, gitLabTarget{}, project.ErrNotFound
}

func (h *gitLabHooks) receive(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if len(id) != 36 || uuid.Validate(id) != nil {
		w.WriteHeader(404)
		return
	}
	if r.Header.Get(pushhook.HeaderToken) == "" {
		w.WriteHeader(401)
		return
	}
	select {
	case h.requests <- struct{}{}:
		defer func() { <-h.requests }()
	default:
		w.WriteHeader(503)
		return
	}
	ctx := r.Context()
	item, t, err := h.find(ctx, "callback", id)
	if err != nil {
		w.WriteHeader(404)
		return
	}
	token, err := t.token(ctx, item.Fields["ref"])
	if err != nil {
		w.WriteHeader(503)
		return
	}
	pid, _ := strconv.ParseInt(item.Fields["projectID"], 10, 64)
	v := pushhook.Validate(r.Header, r.Body, pushhook.Config{Token: token, ProjectID: pid, Branch: item.Fields["branch"]})
	status, reason := http.StatusNoContent, v.Reason
	switch v.Action {
	case pushhook.ActionReject:
		switch v.Reason {
		case "invalid_token", "missing_token":
			status = 401
		case "oversized_body":
			status = 413
		default:
			status = 400
		}
	case pushhook.ActionAccept:
		key, err := strconv.ParseInt(item.Fields["generation"], 10, 64)
		if err != nil || key <= 0 {
			w.WriteHeader(503)
			return
		}
		switch h.queue.Submit(key, v.UUID) {
		case pushhook.SubmitStarted:
			status, reason = 202, "scheduled"
		case pushhook.SubmitQueued:
			status, reason = 202, "coalesced"
		case pushhook.SubmitDuplicate:
			reason = "duplicate"
		default:
			status, reason = 503, "unavailable"
		}
	}
	logger.Info(ctx, "GitLab push delivery", tag.String("binding", item.Kind), tag.String("result", reason))
	w.WriteHeader(status)
}

func (h *gitLabHooks) pull(ctx context.Context, generation int64) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	item, t, err := h.find(ctx, "generation", strconv.FormatInt(generation, 10))
	if err != nil {
		logger.Warn(ctx, "GitLab push binding unavailable", tag.String("generation", strconv.FormatInt(generation, 10)))
		return err
	}
	// A pull can wait behind an unrelated Git operation. Check the saved
	// generation again at the point the service is ready to start.
	current := func() bool {
		latest, ok, err := opssettings.Lookup(item.Kind)
		return err == nil && ok && latest.Enabled && latest.Fields["generation"] == item.Fields["generation"]
	}
	result, err := t.svc.Pull(gitsync.WithPullTarget(ctx, item.Fields["target"], current))
	if err != nil || result == nil || !result.Success {
		logger.Warn(ctx, "GitLab push pull failed", tag.String("binding", item.Kind))
		return errors.New("git sync failed")
	}
	logger.Info(ctx, "GitLab push pull completed", tag.String("binding", item.Kind))
	return nil
}
