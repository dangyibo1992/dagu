// SPDX-License-Identifier: GPL-3.0-or-later

package auth

import (
	"encoding/json"
	"errors"
	"regexp"
	"strings"

	"github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/opssettings"
)

// LocalRole is a named allowlist shared by password accounts and OIDC.
type LocalRole struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Permissions []string `json:"permissions"`
}

var roleID = regexp.MustCompile("^custom-[a-zA-Z0-9-]{1,64}$")

// RoleDefinitions validates the complete registry before resolving any binding.
func RoleDefinitions(roles opssettings.Item) ([]LocalRole, error) {
	var definitions []LocalRole
	levels := map[auth.Role][]string{}
	names := map[string]bool{}
	if roles.Kind != "" {
		if !roles.Enabled || json.Unmarshal([]byte(roles.Fields["definitions"]), &definitions) != nil || definitions == nil {
			return nil, errors.New("invalid role definitions")
		}
		for _, r := range definitions {
			k := auth.Role(r.ID)
			name := strings.ToLower(strings.TrimSpace(r.Name))
			if !roleID.MatchString(r.ID) || name == "" || len(r.Name) > 128 || auth.Role(name).Valid() || len(r.Permissions) == 0 || names[name] || levels[k] != nil {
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

	return definitions, nil
}

var ErrInvalidLocalRole = errors.New("unknown or incompatible local role")

// ResolveLocalRole reads the current revision so a permissions change expires
// previously issued sessions, even when the role ID is unchanged.
func ResolveLocalRole(id string) ([]string, int64, error) {
	st, err := opssettings.Read()
	if err != nil {
		return nil, 0, ErrInvalidLocalRole
	}
	defs, err := RoleDefinitions(st.Items["roles"])
	if err == nil && st.AccessRevision > 0 {
		for _, r := range defs {
			if r.ID == id {
				return r.Permissions, st.AccessRevision, nil
			}
		}
	}
	return nil, 0, ErrInvalidLocalRole
}
