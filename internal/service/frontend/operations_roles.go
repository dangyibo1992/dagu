// SPDX-License-Identifier: GPL-3.0-or-later
package frontend

import (
	"encoding/json"
	"errors"

	model "github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
	authservice "github.com/dagucloud/dagu/v2/internal/service/auth"
	"github.com/dagucloud/dagu/v2/internal/service/frontend/auth"
)

func resolveGrants(roles, identity opssettings.Item) ([]auth.PersonalGrant, error) {
	definitions, err := authservice.RoleDefinitions(roles)
	if err != nil {
		return nil, err
	}
	levels := map[model.Role][]string{}
	for _, r := range definitions {
		levels[model.Role(r.ID)] = r.Permissions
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
