// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package kubeconfig

import (
	"context"
	"crypto/tls"
	"errors"
	"time"

	"github.com/dagucloud/dagu/v2/internal/connection"
	authentication "k8s.io/api/authentication/v1"
	authorization "k8s.io/api/authorization/v1"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
)

// Check uses only self-reviews. A server without review APIs cannot prove
// access, and an anonymous request is never a successful identity check.
func Check(ctx context.Context, k *connection.KubernetesCredential, namespace string, cloudTools bool) (string, []string) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	if _, err := k.Namespace(namespace); err != nil || namespace == "" {
		return "permissions", nil
	}
	client, err := newClient(k, nil)
	if err != nil {
		return "authentication", nil
	}
	identity, err := client.AuthenticationV1().SelfSubjectReviews().Create(ctx, &authentication.SelfSubjectReview{}, metav1.CreateOptions{})
	if err != nil {
		return checkError(err), nil
	}
	if name := identity.Status.UserInfo.Username; name == "" || name == "system:anonymous" {
		return "authentication", nil
	}
	type permission struct{ group, resource, sub, verb string }
	checks := []permission{
		{"batch", "jobs", "", "create"}, {"batch", "jobs", "", "get"}, {"batch", "jobs", "", "delete"},
		{"", "pods", "", "list"}, {"", "pods", "", "get"}, {"", "pods", "log", "get"},
	}
	if cloudTools {
		checks = append(checks, permission{"", "secrets", "", "create"}, permission{"batch", "jobs", "", "patch"})
	}
	var missing []string
	for _, p := range checks {
		attrs := &authorization.ResourceAttributes{Namespace: namespace, Group: p.group, Version: "v1", Resource: p.resource, Subresource: p.sub, Verb: p.verb}
		review, err := client.AuthorizationV1().SelfSubjectAccessReviews().Create(ctx, &authorization.SelfSubjectAccessReview{Spec: authorization.SelfSubjectAccessReviewSpec{ResourceAttributes: attrs}}, metav1.CreateOptions{})
		if err != nil {
			return checkError(err), missing
		}
		if review.Status.EvaluationError != "" {
			return "unsupported", missing
		}
		if !review.Status.Allowed || review.Status.Denied {
			target := p.resource
			if p.sub != "" {
				target += "/" + p.sub
			}
			missing = append(missing, p.verb+" "+target)
		}
	}
	if len(missing) > 0 {
		return "permissions", missing
	}
	return "ok", nil
}

func checkError(err error) string {
	var verify *tls.CertificateVerificationError
	var record tls.RecordHeaderError
	switch {
	case errors.As(err, &verify), errors.As(err, &record):
		return "tls"
	case apierrors.IsUnauthorized(err):
		return "authentication"
	case apierrors.IsForbidden(err), apierrors.IsNotFound(err), apierrors.IsMethodNotSupported(err):
		return "unsupported"
	default:
		return "connectivity"
	}
}
