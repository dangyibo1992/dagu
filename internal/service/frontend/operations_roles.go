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
	ID    string     `json:"id"`
	Name  string     `json:"name"`
	Level model.Role `json:"level"`
}

var roleID = regexp.MustCompile("^custom-[a-zA-Z0-9-]{1,64}$")

func resolveGrants(roles, identity opssettings.Item) ([]auth.PersonalGrant, error) {
	var definitions []opsRole
	levels := map[model.Role]model.Role{}
	names := map[string]bool{}
	if roles.Kind != "" {
		if !roles.Enabled || json.Unmarshal([]byte(roles.Fields["definitions"]), &definitions) != nil || definitions == nil {
			return nil, errors.New("invalid role definitions")
		}
		for _, r := range definitions {
			k := model.Role(r.ID)
			name := strings.ToLower(strings.TrimSpace(r.Name))
			if !roleID.MatchString(r.ID) || name == "" || len(r.Name) > 128 || model.Role(name).Valid() || !r.Level.Valid() || names[name] || levels[k] != "" {
				return nil, errors.New("choose a valid permission level and unique role name and ID")
			}
			levels[k] = r.Level
			names[name] = true
		}
	}
	var grants []auth.PersonalGrant
	if raw := identity.Fields["grants"]; raw != "" {
		if json.Unmarshal([]byte(raw), &grants) != nil || grants == nil {
			return nil, errors.New("invalid role assignments")
		}
		for i, g := range grants {
			if g.Role.Valid() {
				continue
			}
			if !levels[g.Role].Valid() {
				return nil, errors.New("unknown role or role still assigned. Update OIDC assignments first")
			}
			grants[i].Role = levels[g.Role]
		}
	}
	return grants, nil
}
