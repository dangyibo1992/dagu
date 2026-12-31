// SPDX-License-Identifier: GPL-3.0-or-later
package opssettings

import (
	"encoding/json"
	"errors"
	"io"
	"regexp"
	"slices"
	"strings"

	"github.com/dagucloud/dagu/v2/internal/project"
)

// FeishuKind is the settings item that configures the Feishu approval
// integration. It is off until an administrator enables it.
const FeishuKind = "feishu"

// Field and secret names of the feishu item, shared by the settings handler
// and by whatever reads the item later.
const (
	FeishuFieldPlatform  = "platform"
	FeishuFieldAppID     = "app_id"
	FeishuFieldChatID    = "chat_id"
	FeishuFieldAllowlist = "allowlist"
	FeishuSecretApp      = "app_secret"
)

// feishuID matches the identifiers Feishu issues for apps, chats,
// and users: letters, digits, underscores, and hyphens, and nothing else.
var feishuID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,128}$`)

// FeishuRoute is one workflow and step an administrator allows cards for.
// Only an exact pair matches; nothing is implied by a name alone.
type FeishuRoute struct {
	Project   string `json:"project,omitempty"`
	ProjectID string `json:"projectId,omitempty"`
	ChatID    string `json:"chatId,omitempty"`
	DAG       string `json:"dag"`
	Step      string `json:"step"`
}

// FeishuSettings is the validated form of the feishu item. It carries the
// app secret, so it goes only to the components that connect to Feishu and
// is never logged, serialized into a response, or shown in the UI.
type FeishuSettings struct {
	Platform  string
	AppID     string
	ChatID    string
	AppSecret string
	// Routes lists the workflow and step pairs that may get a card.
	Routes []FeishuRoute
}

// FeishuStatus is the live connection state of the Feishu integration as
// administrators see it. It never carries credentials or card contents.
type FeishuStatus struct {
	State  string `json:"state"`
	Detail string `json:"detail,omitempty"`
}

// Feishu validates and parses a feishu item. Any flaw rejects the whole
// item: a caller that cannot parse the settings must not act on them.
func Feishu(v Item) (FeishuSettings, error) {
	if v.Kind != FeishuKind {
		return FeishuSettings{}, errors.New("not a Feishu settings item")
	}
	s := FeishuSettings{
		Platform:  v.Fields[FeishuFieldPlatform],
		AppID:     v.Fields[FeishuFieldAppID],
		ChatID:    v.Fields[FeishuFieldChatID],
		AppSecret: v.Secrets[FeishuSecretApp],
	}
	switch s.Platform {
	case "":
		s.Platform = "feishu"
	case "feishu", "lark":
	default:
		return FeishuSettings{}, errors.New("choose Feishu or Lark")
	}
	ids := []string{s.AppID}
	if s.ChatID != "" {
		ids = append(ids, s.ChatID)
	}
	for _, id := range ids {
		if !feishuID.MatchString(id) {
			return FeishuSettings{}, errors.New("use letters, digits, underscores and hyphens for the Feishu app ID and chat ID")
		}
	}
	if strings.TrimSpace(s.AppSecret) == "" || strings.ContainsRune(s.AppSecret, 0) {
		return FeishuSettings{}, errors.New("missing secret: " + FeishuSecretApp)
	}
	var err error
	if s.Routes, err = feishuRoutes(v.Fields[FeishuFieldAllowlist]); err != nil {
		return FeishuSettings{}, err
	}
	return s, nil
}

// Allows reports whether the allowlist names this step of this workflow.
// Anything unlisted is denied, including every step while the list is empty.
func (s FeishuSettings) Allows(dag, step string) bool {
	_, ok := s.ApprovalChat("", "", dag, step)
	return ok
}

// ApprovalChat returns the exact route's fallback group. Only the default
// project can inherit the deployment's original group. An empty chat means
// that the project must provide an explicit notification subscription.
func (s FeishuSettings) ApprovalChat(name, id, dag, step string) (string, bool) {
	for _, r := range s.Routes {
		if r.Project == name && r.ProjectID == id && r.DAG == dag && r.Step == step && dag != "" && step != "" {
			if r.ChatID == "" && id == "" {
				return s.ChatID, true
			}
			return r.ChatID, true
		}
	}
	return "", false
}

// LoadFeishu returns the enabled Feishu settings, or an error when the
// integration is not configured, is disabled, or does not validate. A caller
// that gets an error must deny every Feishu action.
func LoadFeishu() (FeishuSettings, error) {
	item, ok, err := Lookup(FeishuKind)
	if err != nil {
		return FeishuSettings{}, err
	}
	if !ok {
		return FeishuSettings{}, errors.New("the Feishu integration is not configured")
	}
	return Feishu(item)
}

// feishuRoutes parses the project, DAG and step allowlist.
// An empty field allows nothing. Duplicate pairs collapse and the result is
// sorted, so equal inputs compare equal.
func feishuRoutes(raw string) ([]FeishuRoute, error) {
	if strings.TrimSpace(raw) == "" {
		return nil, nil
	}
	var routes []FeishuRoute
	if err := decodeJSON(raw, &routes); err != nil || routes == nil {
		return nil, errors.New(`invalid allowlist: use [{"dag":"workflow","step":"step"}]`)
	}
	out := []FeishuRoute{}
	seen := make(map[[3]string]FeishuRoute)
	for _, r := range routes {
		if r.Project != "" || r.ProjectID != "" {
			if project.ValidateName(r.Project) != nil || !feishuID.MatchString(r.ProjectID) {
				return nil, errors.New("choose a registered project and its immutable ID")
			}
		}
		if r.ChatID != "" && (!strings.HasPrefix(r.ChatID, "oc_") || len(r.ChatID) <= 3 || !feishuID.MatchString(r.ChatID)) {
			return nil, errors.New("use a group chat ID beginning with oc_")
		}
		r.DAG, r.Step = strings.TrimSpace(r.DAG), strings.TrimSpace(r.Step)
		if r.DAG == "" || r.Step == "" || len(r.DAG) > 256 || len(r.Step) > 256 ||
			strings.ContainsAny(r.DAG+r.Step, "\x00\r\n\t") {
			return nil, errors.New("the allowlist needs a workflow and a step for every entry")
		}
		key := [3]string{r.ProjectID, r.DAG, r.Step}
		if other, exists := seen[key]; exists {
			if other != r {
				return nil, errors.New("choose one approval destination per project, workflow and step")
			}
			continue
		}
		seen[key] = r
		out = append(out, r)
	}
	slices.SortFunc(out, func(a, b FeishuRoute) int {
		if a.ProjectID != b.ProjectID {
			return strings.Compare(a.ProjectID, b.ProjectID)
		}
		if a.DAG != b.DAG {
			return strings.Compare(a.DAG, b.DAG)
		}
		return strings.Compare(a.Step, b.Step)
	})
	return out, nil
}

// decodeJSON decodes exactly one JSON value into dst, rejecting unknown
// object keys and anything after the value.
func decodeJSON(raw string, dst any) error {
	dec := json.NewDecoder(strings.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return err
	}
	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return errors.New("unexpected data after the JSON value")
	}
	return nil
}
