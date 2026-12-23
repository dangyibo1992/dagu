// SPDX-License-Identifier: GPL-3.0-or-later
package providers

import (
	"context"
	"errors"
	"strings"

	"github.com/dagucloud/dagu/v2/internal/opssettings"
	secretref "github.com/dagucloud/dagu/v2/internal/secret/ref"
)

func managedSettings(draft *opssettings.Item, kind string) (*opssettings.Item, error) {
	if draft != nil {
		return draft, nil
	}
	v, ok, err := opssettings.Lookup(kind)
	if err != nil || !ok {
		return nil, err
	}
	return &v, nil
}

// TestManaged makes a real lookup without returning any value to the caller.
func TestManaged(ctx context.Context, v opssettings.Item) error {
	ref := secretref.Ref{Key: v.Fields["account"], Options: map[string]string{}}
	switch v.Kind {
	case huaweiProvider:
		_, err := (huaweiResolver{}).verify(ctx, v)
		return err
	case "cloudtools":
		_, err := (&cloudtoolsResolver{draft: &v}).Resolve(ctx, ref)
		return err
	case "vault_approle":
		ref.Key = v.Fields["path"]
		ref.Options["field"] = v.Fields["field"]
		_, err := (&vaultAppRoleResolver{draft: &v}).Resolve(ctx, ref)
		return err
	default:
		return errors.New("unknown provider")
	}
}

type customResolver struct{}

func init()                         { registerResolver("custom", func([]string) Resolver { return customResolver{} }) }
func (customResolver) Name() string { return "custom" }
func (customResolver) Validate(ref secretref.Ref) error {
	if strings.TrimSpace(ref.Key) == "" || len(ref.Options) != 0 {
		return errors.New("custom secrets require a key and no options")
	}
	return nil
}
func (customResolver) CheckCapability(secretref.Ref) CheckCapability {
	return CheckCapabilityRequiresValueRead
}
func (r customResolver) CheckAccessibility(ctx context.Context, ref secretref.Ref) error {
	_, err := r.Resolve(ctx, ref)
	return err
}
func (r customResolver) Resolve(ctx context.Context, ref secretref.Ref) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	if err := r.Validate(ref); err != nil {
		return "", err
	}
	v, ok, err := opssettings.Lookup("custom")
	if err != nil {
		return "", err
	}
	if !ok || v.Fields["name"] != ref.Key || v.Secrets["value"] == "" {
		return "", errors.New("custom secret unavailable")
	}
	return v.Secrets["value"], nil
}
