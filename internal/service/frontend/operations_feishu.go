// SPDX-License-Identifier: GPL-3.0-or-later
package frontend

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strings"

	model "github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	"github.com/dagucloud/dagu/v2/internal/project"
)

// feishuLink is the live Feishu connection that a later task installs on the
// operations handler. Neither method may send a message, and neither may
// return the app secret or anything a card carries.
type feishuLink interface {
	// Probe checks the connection with the given credentials.
	Probe(ctx context.Context, s opssettings.FeishuSettings) error
	// Status reports the connection state to administrators.
	Status() opssettings.FeishuStatus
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
