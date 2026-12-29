// SPDX-License-Identifier: GPL-3.0-or-later
package frontend

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"

	model "github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	"github.com/dagucloud/dagu/v2/internal/service/frontend/auth"
)

// Only accept sample claims and draft policy inputs. Never discover an issuer,
// provision an account, issue a token, or persist the sample in settings/audit.
func (o *operations) previewOIDC(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	if o.admin(w, r) == nil {
		return
	}
	var req struct {
		Revision *int64            `json:"revision"`
		Issuer   string            `json:"issuer"`
		Subject  string            `json:"subject"`
		Groups   []string          `json:"groups"`
		Grants   json.RawMessage   `json:"grants"`
		Accounts map[string]string `json:"accounts"`
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 65536))
	dec.DisallowUnknownFields()
	if dec.Decode(&req) != nil || dec.Decode(&struct{}{}) != io.EOF || req.Revision == nil || strings.TrimSpace(req.Subject) == "" {
		opsError(w, 400, "Invalid preview request")
		return
	}
	for _, group := range req.Groups {
		if strings.TrimSpace(group) == "" {
			opsError(w, 400, "Invalid group")
			return
		}
	}
	st, err := opssettings.Read()
	if err != nil {
		opsError(w, 503, "Cannot load settings")
		return
	}
	if *req.Revision != st.Revision {
		opsError(w, 409, "Settings changed. Reload before editing.")
		return
	}
	draft := opssettings.Item{Fields: map[string]string{"grants": string(req.Grants)}}
	grants, err := resolveGrants(st.Items["roles"], draft)
	if err != nil || auth.ValidatePersonalPolicy(grants, req.Accounts) != nil {
		opsError(w, 400, "Invalid role assignments or account bindings")
		return
	}
	users, err := o.users.ListUsers(r.Context())
	if err != nil {
		opsError(w, 503, "Cannot load users")
		return
	}
	var local, sso *model.User
	uid, bound := req.Accounts[req.Subject]
	issuer := strings.TrimSpace(req.Issuer)
	for _, u := range users {
		if u == nil {
			continue
		}
		if bound && u.ID == uid {
			local = u
		}
		if !bound && issuer != "" && u.IsOIDCUser() && u.OIDCIssuer == issuer && u.OIDCSubject == req.Subject {
			sso = u
		}
	}
	decision := auth.EvaluatePersonalPolicy(grants, req.Accounts, req.Subject, req.Groups, local)
	// Mirror the existing-account gates in ProvisionPersonalOIDC without writes.
	if sso != nil && decision.Role.Valid() {
		if sso.IsDisabled {
			decision.Denial = "disabled"
		} else if sso.Role != decision.Role && model.ValidateAccess(decision.Role, sso.WorkspaceAccess, sso.ProjectGrants) != nil {
			decision.Denial = "accessConflict"
		}
		if decision.Denial != "" {
			decision.Role, decision.Permissions = "", nil
		}
	}
	replyOps(w, 200, decision)
}
