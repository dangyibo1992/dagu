// SPDX-License-Identifier: GPL-3.0-or-later
package frontend

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"net/http"
	"slices"
	"strings"
	"time"

	model "github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/feishu"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	"github.com/dagucloud/dagu/v2/internal/project"
)

// feishuLink checks enterprise app credentials and reports connection status.
// These operations must not send messages or disclose credentials.
type feishuLink interface {
	DiscoverTenant(context.Context, opssettings.FeishuSettings) (string, error)
	// Probe checks the connection with the given credentials.
	Probe(ctx context.Context, s opssettings.FeishuSettings) error
	// Status reports the connection state to administrators.
	Status() opssettings.FeishuStatus
}

// resolveFeishuTenant runs only for a new credential pair with no manual tenant.
// Never forward a saved secret to discover the identity of a replacement app.
func (o *operations) resolveFeishuTenant(ctx context.Context, item *opssettings.Item) error {
	fields := item.Fields
	appID := strings.TrimSpace(fields["app_id"])
	secret := item.Secrets["app_secret"]
	platform := strings.TrimSpace(fields["platform"])
	if appID == "" || strings.TrimSpace(secret) == "" || strings.ContainsRune(secret, 0) || (platform != "" && platform != "feishu" && platform != "lark") {
		return nil
	}
	if o.feishu == nil {
		return errors.New("Feishu is unavailable. Enter the tenant key in Advanced settings.")
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	key, err := o.feishu.DiscoverTenant(ctx, opssettings.FeishuSettings{Platform: platform, AppID: appID, AppSecret: secret})
	if errors.Is(err, feishu.ErrTenantLookup) || (err == nil && key == "") {
		return errors.New("Allow the app to read tenant information or enter the tenant key in Advanced settings.")
	}
	if err != nil {
		return errors.New("Could not authenticate with Feishu. Check the platform, credentials and connection.")
	}
	fields["tenant_key"] = key
	return nil
}

// validateFeishu checks a feishu draft against the directory. The structure
// must parse, and every bound user must exist and be active. A binding is
// only ever the immutable user ID: a username or e-mail address names no
// user, so identity is never inferred from one.
func validateFeishu(v *opssettings.Item, users []*model.User) error {
	s, err := opssettings.Feishu(*v)
	if err != nil {
		return err
	}
	for _, id := range s.Bindings {
		if !slices.ContainsFunc(users, func(u *model.User) bool { return u != nil && u.ID == id && !u.IsDisabled }) {
			return errors.New("bind each Feishu identity to an active Dagu user by user ID")
		}
	}
	return nil
}

// Only the existing admin settings surface may enumerate project IDs.
func (o *operations) serveFeishuProjects(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if o.admin(w, r) == nil {
		return
	}
	projects := []map[string]string{}
	if o.session != nil && o.session.approvalProjects != nil {
		list, err := o.session.approvalProjects.List(r.Context())
		if err != nil {
			opsError(w, 503, "Project registry unavailable")
			return
		}
		for _, p := range list {
			if !p.Deleting && p.Name != project.DefaultName && p.ID != "" {
				projects = append(projects, map[string]string{"name": p.Name, "id": p.ID, "displayName": p.DisplayName})
			}
		}
	}
	replyOps(w, 200, map[string]any{"projects": projects})
}

func (o *operations) validFeishuProjects(ctx context.Context, item, old opssettings.Item) bool {
	settings, err := opssettings.Feishu(item)
	if err != nil {
		return false
	}
	before, _ := opssettings.Feishu(old)
	for _, r := range settings.Routes {
		// An obsolete route may be retained verbatim during unrelated edits.
		// It can never authorize a replacement project with the same name.
		if r.ProjectID == "" || slices.Contains(before.Routes, r) {
			continue
		}
		if o.session == nil || o.session.approvalProjects == nil {
			return false
		}
		p, err := o.session.approvalProjects.GetByID(ctx, r.ProjectID)
		if err != nil || p.ID != r.ProjectID || p.Name != r.Project || p.Deleting {
			return false
		}
	}
	return true
}

// probeFeishu tests a feishu draft, which already carries the stored secret
// when the administrator left it blank. Without an installed link the draft
// is only validated; no connection is opened and no message is sent.
func (o *operations) probeFeishu(ctx context.Context, v opssettings.Item) error {
	s, err := opssettings.Feishu(v)
	if err != nil {
		return err
	}
	if o.feishu == nil {
		return nil
	}
	return o.feishu.Probe(ctx, s)
}

// serveFeishuStatus reports the Feishu integration to administrators:
// whether it is enabled and holds a secret, what it points at, how many
// bindings and routes it has, and the connection state. The connection is
// "disabled" unless the integration is enabled, and only an enabled
// integration is asked for its live state. The app secret itself never
// appears; only whether it is stored.
func (o *operations) serveFeishuStatus(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	if o.admin(w, r) == nil {
		return
	}
	st, err := opssettings.Read()
	if err != nil {
		opsError(w, 503, "Configure DAGU_OPS_DIR and DAGU_OPS_KEY_FILE on the server")
		return
	}
	item, ok := st.Items[opssettings.FeishuKind]
	connection := opssettings.FeishuStatus{State: "disabled"}
	if ok && item.Enabled {
		connection = opssettings.FeishuStatus{State: "unavailable", Detail: "The Feishu connection is not running on this server"}
		if o.feishu != nil {
			connection = o.feishu.Status()
		}
	}
	status := map[string]any{
		"enabled":    ok && item.Enabled,
		"configured": ok && strings.TrimSpace(item.Secrets[opssettings.FeishuSecretApp]) != "",
		"revision":   st.Revision,
		"bindings":   0,
		"routes":     0,
		"connection": connection,
	}
	if ok {
		if s, err := opssettings.Feishu(item); err == nil {
			status["platform"] = s.Platform
			status["appID"], status["tenantKey"], status["chatID"] = s.AppID, s.TenantKey, s.ChatID
			status["bindings"], status["routes"] = len(s.Bindings), len(s.Routes)
		}
	}
	replyOps(w, 200, status)
}

// Only the local administrator may edit one binding or one workflow's steps.
// Keep secrets, other bindings and unrelated project routes off these pages.
func (o *operations) feishuAccess(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	actor := o.admin(w, r)
	if actor == nil {
		return
	}
	ctx := r.Context()
	q := r.URL.Query()
	user, dag, name := q.Get("userId"), q.Get("dag"), q.Get("project")
	if (dag == "") == (user == "") || user != "" && name != "" || strings.TrimSpace(dag) != dag {
		opsError(w, 400, "Choose one user or workflow.")
		return
	}
	st, err := opssettings.Read()
	if err != nil {
		opsError(w, 503, "Could not load operations settings.")
		return
	}
	item := st.Items[opssettings.FeishuKind]
	s, err := opssettings.Feishu(item)
	if err != nil {
		opsError(w, 404, "Configure the Feishu app in Operations first.")
		return
	}
	if name == project.DefaultName {
		name = ""
	}
	projectID := ""
	if name != "" {
		if o.session == nil || o.session.approvalProjects == nil {
			opsError(w, 503, "Project registry unavailable")
			return
		}
		p, err := o.session.approvalProjects.Get(ctx, name)
		if err != nil || p.Deleting || p.Name != name || p.ID == "" {
			opsError(w, 404, "Project unavailable")
			return
		}
		projectID = p.ID
	}
	type access struct {
		Revision  *int64   `json:"revision"`
		ProjectID string   `json:"projectId"`
		OpenID    *string  `json:"openId"`
		Steps     []string `json:"steps"`
	}
	openID := ""
	current := access{Revision: &st.Revision, OpenID: &openID, ProjectID: projectID, Steps: []string{}}
	for id, owner := range s.Bindings {
		if owner == user {
			openID = id
		}
	}
	other := []opssettings.FeishuRoute{}
	chats := map[string]string{}
	for _, route := range s.Routes {
		if route.DAG == dag && route.Project == name && route.ProjectID == projectID {
			chats[route.Step] = route.ChatID
			current.Steps = append(current.Steps, route.Step)
		} else {
			other = append(other, route)
		}
	}
	if r.Method == http.MethodGet {
		replyOps(w, 200, current)
		return
	}
	var next access
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 65536))
	dec.DisallowUnknownFields()
	if dec.Decode(&next) != nil || dec.Decode(&struct{}{}) != io.EOF || next.Revision == nil ||
		user != "" && (next.OpenID == nil || len(next.Steps) > 0) || dag != "" && ((next.OpenID != nil && *next.OpenID != "") || next.Steps == nil) {
		opsError(w, 400, "Invalid settings request")
		return
	}
	if *next.Revision != st.Revision || next.ProjectID != projectID {
		opsError(w, 409, "Settings changed. Reload before editing.")
		return
	}
	item.Fields = maps.Clone(item.Fields)
	if user != "" {
		if owner := s.Bindings[*next.OpenID]; owner != "" && owner != user {
			opsError(w, 400, "Each Feishu open ID can be bound only once.")
			return
		}
		if s.Bindings == nil {
			s.Bindings = map[string]string{}
		}
		delete(s.Bindings, openID)
		if *next.OpenID != "" {
			s.Bindings[*next.OpenID] = user
		}
		b, _ := json.Marshal(s.Bindings)
		item.Fields["bindings"] = string(b)
	} else {
		for _, step := range next.Steps {
			if step == "" || strings.TrimSpace(step) != step {
				opsError(w, 400, "Invalid approval step")
				return
			}
			route := opssettings.FeishuRoute{Project: name, ProjectID: projectID, DAG: dag, Step: step}
			// Keep an existing route's fallback chat when it stays checked.
			route.ChatID = chats[step]
			other = append(other, route)
		}
		b, _ := json.Marshal(other)
		item.Fields["allowlist"] = string(b)
	}
	users, err := o.users.ListUsers(ctx)
	if err != nil {
		opsError(w, 503, "Cannot load users")
		return
	}
	if err := validateFeishu(&item, users); err != nil {
		opsError(w, 400, err.Error())
		return
	}
	if !o.validFeishuProjects(ctx, item, st.Items[opssettings.FeishuKind]) {
		opsError(w, 409, "Settings changed. Reload before editing.")
		return
	}
	saved, err := opssettings.Commit(st.Revision, actor.Username, "save", item)
	if errors.Is(err, opssettings.ErrConflict) {
		opsError(w, 409, "Settings changed. Reload before editing.")
		return
	}
	if err != nil {
		opsError(w, 503, "Settings could not be saved")
		return
	}
	replyOps(w, 200, map[string]int64{"revision": saved.Revision})
}
