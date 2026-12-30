// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package kubernetes

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/dagucloud/dagu/v2/internal/cmn/masking"
	"github.com/dagucloud/dagu/v2/internal/secret/providers"
	secretref "github.com/dagucloud/dagu/v2/internal/secret/ref"
	batchv1 "k8s.io/api/batch/v1"
	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/types"
)

const deadlineEnv = "DAGU_CLOUD_JOB_SECONDS"
const cloudEnv = "DAGU_CLOUD_CREDENTIALS"

func (ct *CloudToolsConfig) prepare(ctx context.Context, job *batchv1.Job) (*corev1.Secret, error) {
	ref := secretref.Ref{
		Name: cloudEnv, Provider: "cloudtools", Key: ct.Key,
		Options: map[string]string{"tag": ct.Tag, "platform": ct.Platform, "min_ttl_seconds": strconv.FormatInt(ct.MinTTL, 10)},
	}
	if ct.role != "" {
		ref.Provider = secretref.ProviderCloudToolsOIDC
		ref.Options["role"] = ct.role
	}
	value, err := providers.NewRegistry().Resolve(ctx, ref)
	if err != nil {
		return nil, err
	}
	if ct.Reserve > 0 {
		if err := limitDeadline(job, value, ct.Reserve, time.Now()); err != nil {
			return nil, err
		}
	}
	return bindCredential(job, value), nil
}

// A shorter session can reduce a Job deadline, never extend it.
func limitDeadline(job *batchv1.Job, value string, reserve int64, now time.Time) error {
	var fields map[string]string
	if json.Unmarshal([]byte(value), &fields) != nil {
		return errors.New("invalid cloudtools credential")
	}
	expiry, err := strconv.ParseInt(fields["expiresAt"], 10, 64)
	if err != nil || expiry <= now.UnixMilli() {
		return errors.New("invalid cloudtools expiry")
	}
	budget := (expiry-now.UnixMilli())/1000 - reserve
	if budget <= 0 {
		return errors.New("cloudtools credential expires before cleanup")
	}
	job.Spec.ActiveDeadlineSeconds = new(min(*job.Spec.ActiveDeadlineSeconds, budget))
	return nil
}

// Suspend until the immutable Secret is owned by this Job. Only the reference
// reaches the Job and Pod specs, including when creation fails.
func bindCredential(job *batchv1.Job, value string) *corev1.Secret {
	name := "dagu-ct-" + strings.ToLower(rand.Text())
	job.Spec.Suspend = new(true)
	if job.Spec.TTLSecondsAfterFinished == nil {
		job.Spec.TTLSecondsAfterFinished = new(int32(600))
	}
	container := &job.Spec.Template.Spec.Containers[0]
	container.Env = append(container.Env, corev1.EnvVar{Name: cloudEnv, ValueFrom: &corev1.EnvVarSource{
		SecretKeyRef: &corev1.SecretKeySelector{LocalObjectReference: corev1.LocalObjectReference{Name: name}, Key: cloudEnv},
	}})
	container.Env = append(container.Env, corev1.EnvVar{Name: deadlineEnv, Value: strconv.FormatInt(*job.Spec.ActiveDeadlineSeconds, 10)})
	return &corev1.Secret{
		ObjectMeta: metav1.ObjectMeta{Name: name, Namespace: job.Namespace},
		Immutable:  new(true), Type: corev1.SecretTypeOpaque,
		Data: map[string][]byte{cloudEnv: []byte(value)},
	}
}

func (c *Client) activate(ctx context.Context, job *batchv1.Job, secret *corev1.Secret) error {
	var values map[string]string
	if job.UID == "" || json.Unmarshal(secret.Data[cloudEnv], &values) != nil {
		return errors.New("invalid cloudtools job binding")
	}
	c.masker = masking.NewValueMaskerWithJSON([]string{values["ak"], values["sk"], values["securityToken"]})
	secret.OwnerReferences = []metav1.OwnerReference{{APIVersion: "batch/v1", Kind: "Job", Name: job.Name, UID: job.UID}}
	if _, err := c.clientset.CoreV1().Secrets(c.namespace).Create(ctx, secret, metav1.CreateOptions{}); err != nil {
		// Admission responses can include the rejected Secret.
		return errors.New("failed to create temporary CloudTools Secret")
	}
	patch, _ := json.Marshal([]map[string]any{
		{"op": "test", "path": "/metadata/uid", "value": job.UID},
		{"op": "replace", "path": "/spec/suspend", "value": false},
	})
	_, err := c.clientset.BatchV1().Jobs(c.namespace).Patch(ctx, job.Name, types.JSONPatchType, patch, metav1.PatchOptions{})
	if err != nil {
		return errors.New("failed to resume CloudTools Job")
	}
	return nil
}
