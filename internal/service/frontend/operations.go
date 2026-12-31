// SPDX-License-Identifier: GPL-3.0-or-later
package frontend

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/dagucloud/dagu/v2/internal/audit"
	model "github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/cmn/logger"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	"github.com/dagucloud/dagu/v2/internal/secret/providers"
	authservice "github.com/dagucloud/dagu/v2/internal/service/auth"
	"github.com/dagucloud/dagu/v2/internal/service/frontend/api/pathutil"
	"github.com/dagucloud/dagu/v2/internal/service/frontend/auth"
	"github.com/go-chi/chi/v5"
)

type opsUsers interface {
	GetUserFromToken(context.Context, string) (*model.User, error)
	ListUsers(context.Context) ([]*model.User, error)
}
type operations struct {
	users        opsUsers
	base, public string
	session      *Server
	mu           sync.Mutex
	revision     int64
	cached       *auth.PersonalLogin
	feishu       feishuLink
	gitlab       *gitLabHooks
}
type opsRequest struct {
	Revision *int64           `json:"revision"`
	Kind     string           `json:"kind"`
	Item     opssettings.Item `json:"item"`
}
type schema struct{ fields, secrets []string }

var schemas = map[string]schema{
	"roles":           {[]string{"definitions"}, nil},
	"oidc":            {[]string{"issuer", "client_id", "redirect_uri", "accounts", "grants"}, []string{"client_secret"}},
	"cloudtools":      {[]string{"url", "account"}, []string{"token"}},
	"cloudtools_oidc": {[]string{"url"}, nil},
	"vault_approle":   {[]string{"url", "path", "field"}, []string{"role_id", "secret_id"}},
	"custom":          {[]string{"name"}, []string{"value"}},
	"git":             {[]string{"repo", "sha"}, nil},
	"webhook":         {nil, []string{"url"}},
	"feishu":          {[]string{"app_id", "chat_id", "allowlist", "platform"}, []string{"app_secret"}},
}

func (o *operations) routes(r chi.Router) {
	path := pathutil.BuildPublicEndpointPath(o.base, "ops-settings")
	for _, method := range []string{"GET", "PUT", "DELETE"} {
		r.Method(method, path, o)
	}
	if o.gitlab != nil {
		r.Get(path+"/gitlab-push", o.gitLabSettings)
		r.Put(path+"/gitlab-push", o.gitLabSettings)
		r.Post(pathutil.BuildPublicEndpointPath(o.base, gitLabPath)+"/{id}", o.gitlab.receive)
	}
	r.Post(path+"/test", o.ServeHTTP)
	r.Post(path+"/oidc/preview", o.previewOIDC)
	r.Get(path+"/users", o.manageSSOUsers)
	r.Put(path+"/users", o.manageSSOUsers)
	r.Get(path+"/feishu/status", o.serveFeishuStatus)
	r.Get(path+"/feishu/access", o.feishuAccess)
	r.Put(path+"/feishu/access", o.feishuAccess)
	r.Get(path+"/feishu/projects", o.serveFeishuProjects)
}

func (o *operations) login() *auth.PersonalLogin {
	if !opssettings.Configured() {
		return o.session.personalLogin
	}
	state, err := opssettings.Read()
	if err != nil {
		return nil
	}
	item, ok := state.Items["oidc"]
	if !ok {
		return o.session.personalLogin
	}
	if !item.Enabled {
		return nil
	}
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.cached == nil || state.Revision != o.revision {
		o.cached, _ = o.newLogin(item, state.Items["roles"])
		if o.cached != nil {
			o.cached.AccessRevision = state.AccessRevision
			o.cached.AuditService = o.session.auditService
		}
		o.revision = state.Revision
	}
	return o.cached
}
func (o *operations) newLogin(v, roles opssettings.Item) (*auth.PersonalLogin, error) {
	f := v.Fields
	var accounts map[string]string
	if f["accounts"] != "" && json.Unmarshal([]byte(f["accounts"]), &accounts) != nil {
		return nil, errors.New("invalid subject bindings")
	}
	settings := map[string]any{"issuer": f["issuer"], "client_id": f["client_id"], "client_secret": v.Secrets["client_secret"], "redirect_uri": f["redirect_uri"], "accounts": accounts}
	grants, err := resolveGrants(roles, v)
	if err != nil {
		return nil, err
	}
	settings["grants"] = grants
	data, err := json.Marshal(settings)
	if err != nil {
		return nil, err
	}
	return auth.NewPersonalLogin(data, o.base, o.session.authService)
}

func replyOps(w http.ResponseWriter, status int, v any) {
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
func opsError(w http.ResponseWriter, status int, msg string) {
	replyOps(w, status, map[string]string{"error": msg})
}

// admin authenticates the bearer token as an active administrator and writes
// the error response itself when it is not one.
func (o *operations) admin(w http.ResponseWriter, r *http.Request) *model.User {
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || token == "" {
		opsError(w, 401, "Sign in with a local session")
		return nil
	}
	actor, err := o.users.GetUserFromToken(r.Context(), token)
	if err != nil || actor == nil || actor.IsDisabled || !actor.Role.IsAdmin() {
		opsError(w, 403, "Administrator access required")
		return nil
	}
	return actor
}

func (o *operations) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	actor := o.admin(w, r)
	if actor == nil {
		return
	}
	st, err := opssettings.Read()
	if err != nil {
		opsError(w, 503, "Configure DAGU_OPS_DIR and DAGU_OPS_KEY_FILE on the server")
		return
	}
	users, err := o.users.ListUsers(r.Context())
	if err != nil {
		opsError(w, 503, "Cannot load users")
		return
	}
	if r.Method == "GET" {
		writeSettings(w, st, users)
		return
	}
	var req opsRequest
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 65536))
	dec.DisallowUnknownFields()
	if dec.Decode(&req) != nil || dec.Decode(&struct{}{}) != io.EOF || req.Revision == nil {
		opsError(w, 400, "Invalid settings request")
		return
	}
	if *req.Revision != st.Revision {
		opsError(w, 409, "Settings changed. Reload before editing.")
		return
	}
	item := req.Item
	action := "save"
	if r.Method == "DELETE" {
		item = opssettings.Item{Kind: req.Kind}
		action = "delete"
	}
	if _, ok := schemas[item.Kind]; !ok {
		opsError(w, 400, "Unknown integration")
		return
	}
	if item.Kind == "roles" {
		roles := item
		if action == "delete" {
			roles = opssettings.Item{}
		}
		definitions, err := authservice.RoleDefinitions(roles)
		if err != nil {
			opsError(w, 400, err.Error())
			return
		}
		for _, user := range users {
			if user != nil && user.CustomRoleID != "" && !slices.ContainsFunc(definitions, func(role authservice.LocalRole) bool { return role.ID == user.CustomRoleID }) {
				opsError(w, 400, "Role still assigned to a local user.")
				return
			}
		}
		if _, err := resolveGrants(roles, st.Items["oidc"]); err != nil {
			opsError(w, 400, err.Error())
			return
		}
	}
	checkApp := item.Kind == opssettings.FeishuKind && r.Method == http.MethodPut && item.Secrets[opssettings.FeishuSecretApp] != ""
	if action != "delete" {
		if err := o.prepare(&item, st.Items[item.Kind], st.Items["roles"], users, r.Method == "POST"); err != nil {
			opsError(w, 400, err.Error())
			return
		}
		if item.Kind == opssettings.FeishuKind && !o.validFeishuProjects(r.Context(), item, st.Items[item.Kind]) {
			opsError(w, 400, "Select an active project by name and ID. Remove obsolete project routes before changing them.")
			return
		}
	}
	if checkApp {
		ctx, cancel := context.WithTimeout(r.Context(), 12*time.Second)
		defer cancel()
		if err := o.probeFeishu(ctx, item); err != nil {
			opsError(w, 400, "Could not authenticate with Feishu. Check the platform, credentials and connection.")
			return
		}
	}
	var cloudRoles []providers.CloudToolsRole
	if r.Method == "POST" {
		ctx, cancel := context.WithTimeout(r.Context(), 12*time.Second)
		defer cancel()
		action = "test"
		if item.Kind == "cloudtools_oidc" {
			cloudRoles, err = providers.ListCloudToolsRoles(ctx, item.Fields["url"])
		} else {
			err = o.test(ctx, item, st.Items["roles"])
		}
		if err != nil {
			action = "test_failed"
		}
	}
	st, err = o.commitSettings(r.Context(), st.Revision, actor, action, item)
	if errors.Is(err, opssettings.ErrConflict) {
		opsError(w, 409, "Settings changed. Reload before editing.")
		return
	}
	if err != nil {
		opsError(w, 503, "Settings could not be saved")
		return
	}
	if action == "test_failed" && item.Kind == "cloudtools_oidc" {
		opsError(w, 422, "Could not load CloudTools roles. Check the service URL, projected token and role trust.")
		return
	}
	if action == "test_failed" {
		opsError(w, 422, "Test failed. Check the endpoint, credentials, permissions and test target.")
		return
	}
	if action == "test" && item.Kind == "cloudtools_oidc" {
		w.Header().Set("Cache-Control", "no-store")
		replyOps(w, 200, map[string]any{"message": "CloudTools roles loaded.", "roles": cloudRoles})
		return
	}
	if action == "test" {
		msg := map[string]string{"roles": "Role definitions valid.", "oidc": "Issuer discovery succeeded. Verify sign-in separately.", "custom": "Secret value is configured.", "webhook": "Test message delivered.", "git": "Local commit and dags directory found.", opssettings.FeishuKind: "Feishu settings are valid. No message was sent."}[item.Kind]
		if msg == "" {
			msg = "Credential lookup succeeded."
		}
		replyOps(w, 200, map[string]string{"message": msg})
		return
	}
	writeSettings(w, st, users)
}

// settingsEntry accepts metadata only. Draft fields, credentials and test
// responses must stay out of the server-wide audit log.
func settingsEntry(actor *model.User, action, kind string) *audit.Entry {
	result := "succeeded"
	if action == "test_failed" {
		action, result = "test", "failed"
	}
	entry := audit.NewEntry(audit.CategorySystem, "settings_"+action, actor.ID, actor.Username)
	entry.CorrelationID = entry.ID
	entry.Source, entry.Result = "rest", result
	entry.ResourceType, entry.ResourceID = "setting", kind
	return entry
}

func (o *operations) recordSettings(ctx context.Context, entry *audit.Entry) {
	if o.session == nil || o.session.auditService == nil {
		return
	}
	if err := o.session.auditService.Log(context.WithoutCancel(ctx), entry); err != nil {
		logger.Warn(ctx, "Failed to record settings audit")
	}
}

func (o *operations) commitSettings(ctx context.Context, rev int64, actor *model.User, action string, item opssettings.Item) (opssettings.State, error) {
	entry := settingsEntry(actor, action, item.Kind)
	st, err := opssettings.CommitFromAPI(rev, actor.Username, action, item, entry.CorrelationID)
	if err == nil {
		o.recordSettings(ctx, entry)
	}
	return st, err
}

func writeSettings(w http.ResponseWriter, st opssettings.State, users []*model.User) {
	items := []opssettings.Item{}
	for _, v := range st.Items {
		if _, supported := schemas[v.Kind]; !supported {
			continue
		}
		v.Configured = []string{}
		for k := range v.Secrets {
			v.Configured = append(v.Configured, k)
		}
		sort.Strings(v.Configured)
		v.Secrets = nil
		items = append(items, v)
	}
	slices.SortFunc(items, func(a, b opssettings.Item) int { return strings.Compare(a.Kind, b.Kind) })
	list := []map[string]any{}
	for _, u := range users {
		if u != nil && (u.CanUsePassword() || u.IsOIDCUser()) {
			list = append(list, map[string]any{"id": u.ID, "username": u.Username, "role": u.Role, "customRoleId": u.CustomRoleID, "disabled": u.IsDisabled, "oidc": u.IsOIDCUser()})
		}
	}
	replyOps(w, 200, map[string]any{"items": items, "users": list, "revision": st.Revision, "audit": st.Audit})
}

func (o *operations) prepare(v *opssettings.Item, old, roles opssettings.Item, users []*model.User, test bool) error {
	schema := schemas[v.Kind]
	if len(v.Configured) > 0 {
		return errors.New("unexpected configured fields")
	}
	if v.Fields == nil {
		v.Fields = map[string]string{}
	}
	for k, s := range v.Fields {
		if !slices.Contains(schema.fields, k) {
			return errors.New("unexpected field")
		}
		v.Fields[k] = strings.TrimSpace(s)
	}
	if v.Secrets == nil {
		v.Secrets = map[string]string{}
	}
	for k, s := range v.Secrets {
		if !slices.Contains(schema.secrets, k) || strings.ContainsRune(s, 0) {
			return errors.New("invalid secret field")
		}
	}
	// Saved credentials must never be forwarded to a replacement destination.
	for _, k := range schema.secrets {
		if v.Secrets[k] == "" {
			if v.Kind == opssettings.FeishuKind && old.Secrets[k] != "" &&
				(old.Fields["platform"] == "lark") != (v.Fields["platform"] == "lark") {
				return errors.New("re-enter credentials when changing the platform")
			}
			for _, binding := range []string{"issuer", "client_id", "url", "name", "app_id"} {
				if old.Secrets[k] != "" && v.Fields[binding] != old.Fields[binding] {
					return errors.New("re-enter credentials when changing the destination")
				}
			}
			v.Secrets[k] = old.Secrets[k]
		}
		if strings.TrimSpace(v.Secrets[k]) == "" {
			return errors.New("missing secret: " + k)
		}
	}
	f := v.Fields
	for _, k := range schema.fields {
		optional := k == opssettings.FeishuFieldChatID || k == opssettings.FeishuFieldPlatform || k == "accounts" || k == "grants" || k == opssettings.FeishuFieldAllowlist ||
			(!test && (k == "account" || k == "path" || k == "field"))
		if optional {
			continue
		}
		if f[k] == "" {
			return errors.New("missing field: " + k)
		}
	}
	switch v.Kind {
	case "oidc":
		expected := strings.TrimRight(o.public, "/") + "/personal-oidc/callback"
		if !opssettings.HTTPS(expected) || f["redirect_uri"] != expected {
			return errors.New("callback must match the server public URL and callback path")
		}
		if _, err := o.newLogin(*v, roles); err != nil {
			return errors.New("check issuer, callback and RBAC rules. Add a group or user grant and avoid duplicate entries")
		}
		var accounts map[string]string
		if f["accounts"] != "" && json.Unmarshal([]byte(f["accounts"]), &accounts) != nil {
			return errors.New("invalid account mappings")
		}
		for _, id := range accounts {
			if (test || v.Enabled) && !slices.ContainsFunc(users, func(u *model.User) bool { return u != nil && u.ID == id && !u.IsDisabled && u.CanUsePassword() }) {
				return errors.New("map each subject to an active local user")
			}
		}
	case "cloudtools_oidc":
		origin, err := providers.CloudToolsOIDCOrigin(f["url"])
		if err != nil {
			return err
		}
		f["url"] = origin
	case "cloudtools", "vault_approle":
		u, err := url.Parse(f["url"])
		if err != nil || !opssettings.HTTPS(f["url"]) || u.RawQuery != "" || u.ForceQuery || v.Kind == "vault_approle" && u.Path != "" && u.Path != "/" {
			return errors.New("use an HTTPS endpoint without embedded credentials, query or fragment")
		}
	case "webhook":
		if !opssettings.HTTPS(v.Secrets["url"]) {
			return errors.New("use an HTTPS webhook URL")
		}
	case "git":
		if !opssettings.ValidPin(*v) {
			return errors.New("use a repository name and a full 40-character commit SHA")
		}
	case opssettings.FeishuKind:
		if _, err := opssettings.Feishu(*v); err != nil {
			return err
		}
	}
	return nil
}
func (o *operations) test(ctx context.Context, v, roles opssettings.Item) error {
	switch v.Kind {
	case "roles":
		return nil
	case "oidc":
		login, err := o.newLogin(v, roles)
		if err != nil {
			return err
		}
		return login.CheckDiscovery(ctx)
	case "git":
		_, _, err := opssettings.GitPin(v)
		return err
	case "custom":
		return nil
	case "webhook":
		return opssettings.Notify(ctx, v, "Dagu settings test")
	case opssettings.FeishuKind:
		return o.probeFeishu(ctx, v)
	default:
		return providers.TestManaged(ctx, v)
	}
}

func (o *operations) manageSSOUsers(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || token == "" {
		opsError(w, 401, "Sign in first")
		return
	}
	ctx := model.WithOpsPermissions(r.Context())
	actor, err := o.users.GetUserFromToken(ctx, token)
	if err != nil || actor == nil || actor.IsDisabled || (!actor.Role.IsAdmin() && !slices.Contains(actor.OpsPermissions, "users")) {
		opsError(w, 403, "User management permission required")
		return
	}
	if r.Method == http.MethodPut {
		var update struct {
			ID       string `json:"id"`
			Disabled *bool  `json:"disabled"`
		}
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
		dec.DisallowUnknownFields()
		if dec.Decode(&update) != nil || dec.Decode(&struct{}{}) != io.EOF || update.Disabled == nil || update.ID == "" {
			opsError(w, 400, "Invalid user update")
			return
		}
		if err := o.session.authService.SetSSODisabled(ctx, actor.ID, update.ID, *update.Disabled); err != nil {
			opsError(w, 403, "Cannot change this account")
			return
		}
		action := "enable"
		if *update.Disabled {
			action = "disable"
		}
		// The account was already changed even if the settings snapshot is unavailable.
		item := opssettings.Item{Kind: "user " + update.ID}
		entry := settingsEntry(actor, action, item.Kind)
		o.recordSettings(ctx, entry)
		if st, err := opssettings.Read(); err == nil {
			_, _ = opssettings.CommitFromAPI(st.Revision, actor.Username, action, item, entry.CorrelationID)
		}
	}
	users, err := o.users.ListUsers(ctx)
	if err != nil {
		opsError(w, 503, "Cannot load users")
		return
	}
	list := []map[string]any{}
	for _, u := range users {
		if u != nil && u.IsOIDCUser() && !u.Role.IsAdmin() && u.ID != actor.ID {
			list = append(list, map[string]any{"id": u.ID, "username": u.Username, "disabled": u.IsDisabled})
		}
	}
	replyOps(w, 200, list)
}
