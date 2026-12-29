// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package connection

import (
	"context"
	"errors"
	"slices"
)

const KubernetesConsumer = "kubernetes.run"

// KubernetesCredential is held only in encrypted token state. In-cluster
// connections pin the endpoint and CA, never a ServiceAccount token.
type KubernetesCredential struct {
	Mode, Server, Context, DefaultNamespace string
	AllowedNamespaces                       []string
	Disabled                                bool
	CA, Certificate, Key                    []byte
	Token                                   string
	SecretRef                               string `json:",omitempty"`
}

type KubernetesSource interface {
	Kubernetes(context.Context, string) (*KubernetesCredential, error)
}

func (k *KubernetesCredential) Namespace(request string) (string, error) {
	if k == nil || k.Disabled {
		return "", errors.New("Kubernetes connection is disabled or unavailable")
	}
	if request == "" {
		request = k.DefaultNamespace
	}
	if request == "" || (request != k.DefaultNamespace && !slices.Contains(k.AllowedNamespaces, request)) {
		return "", errors.New("namespace is not permitted by the Kubernetes connection")
	}
	return request, nil
}

func LoadKubernetes(ctx context.Context, store Store, conn *Connection) (*KubernetesCredential, error) {
	if conn.Provider != ProviderKubernetes {
		return nil, errors.New("expected a Kubernetes connection")
	}
	state, err := store.TokenState(ctx, conn)
	if err != nil || state == nil || state.Status != TokenStatusConnected || state.Kubernetes == nil {
		return nil, errors.New("Kubernetes connection is unavailable")
	}
	if state.Kubernetes.Disabled {
		return nil, errors.New("Kubernetes connection is disabled")
	}
	return state.Kubernetes, nil
}
