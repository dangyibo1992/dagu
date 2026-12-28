// SPDX-License-Identifier: GPL-3.0-or-later
package frontend

import (
	"encoding/json"
	"errors"
	"regexp"
	"strings"

	model "github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	"github.com/dagucloud/dagu/v2/internal/service/frontend/auth"
)

// Keep references stable across renames. Dagu enforces the resolved level.
type opsRole struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Permissions []string `json:"permissions"`
}

var roleID = regexp.MustCompile("^custom-[a-zA-Z0-9-]{1,64}$")

func resolveGrants(roles, identity opssettings.Item) ([]auth.PersonalGrant, error) {
	var definitions []opsRole
	levels := map[model.Role][]string{}
	names := map[string]bool{}
	if roles.Kind != "" {
		if !roles.Enabled || json.Unmarshal([]byte(roles.Fields["definitions"]), &definitions) != nil || definitions == nil {
			return nil, errors.New("invalid role definitions")
		}
		for _, r := range definitions {
			k := model.Role(r.ID)
			name := strings.ToLower(strings.TrimSpace(r.Name))
			if !roleID.MatchString(r.ID) || name == "" || len(r.Name) > 128 || model.Role(name).Valid() || len(r.Permissions) == 0 || names[name] || levels[k] != nil {
				return nil, errors.New("choose permissions and unique role name and ID")
			}
			for _, permission := range r.Permissions {
				switch permission {
				case "view", "execute", "edit", "delete", "users", "calendars":
				default:
					return nil, errors.New("unsupported permission")
				}
			}
			levels[k] = r.Permissions
			names[name] = true
		}
	}
	var grants []auth.PersonalGrant
	if raw := identity.Fields["grants"]; raw != "" {
		if json.Unmarshal([]byte(raw), &grants) != nil || grants == nil {
			return nil, errors.New("invalid role assignments")
		}
		for i, g := range grants {
			if len(g.Permissions) > 0 {
				return nil, errors.New("assign a role, not inline permissions")
			}
			if g.Role.Valid() {
				continue
			}
			if levels[g.Role] == nil {
				return nil, errors.New("unknown role or role still assigned. Update OIDC assignments first")
			}
			grants[i].Permissions = levels[g.Role]
			grants[i].Role = model.RoleViewer
		}
	}
	return grants, nil
}
