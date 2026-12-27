// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package workspacebundle

import (
	"context"
	"errors"
	"io/fs"
	"path/filepath"
	"strings"

	"github.com/dagucloud/dagu/v2/internal/dagrun"
	"github.com/dagucloud/dagu/v2/internal/dispatch"
	"github.com/dagucloud/dagu/v2/internal/ir"
)

const (
	ReviewNone        = "none"
	ReviewVerified    = "verified"
	ReviewMissing     = "missing"
	ReviewUnavailable = "unavailable"
)

// ReviewDigest returns only a canonical digest, never arbitrary saved metadata.
func ReviewDigest(status *ir.DAGRunStatus) string {
	if status != nil && status.WaitingBundle != nil {
		digest := status.WaitingBundle.Digest
		if ValidDigest(digest) && digest == strings.ToLower(digest) {
			return digest
		}
	}
	return ""
}

// ReviewState checks only the attempt's retained copy. Neither the working
// tree nor a shared dispatch cache proves which files the reviewer saw.
// Keep storage paths, references, and verification errors out of responses.
func ReviewState(ctx context.Context, attempt dagrun.Attempt, status *ir.DAGRunStatus) string {
	if status == nil {
		return ReviewUnavailable
	}
	if status.WaitingBundle == nil && !dispatch.IsRemoteWorkerID(status.WorkerID) {
		return ReviewNone
	}
	if attempt == nil || status.AttemptID == "" || attempt.ID() != status.AttemptID {
		return ReviewUnavailable
	}
	if status.WaitingBundle == nil {
		// Older workers did not retain a bundle. A wait with dependencies
		// cannot safely resume against a new copy of the source.
		dag, err := attempt.ReadDAG(ctx)
		if err != nil || dag == nil {
			return ReviewUnavailable
		}
		if dag.HasFileDependencies() {
			return ReviewMissing
		}
		return ReviewNone
	}
	digest := ReviewDigest(status)
	if _, err := NormalizeRelativePath(status.WaitingBundle.DAGPath); err != nil || digest == "" {
		return ReviewMissing
	}
	located, ok := attempt.(interface{ Dir() string })
	if !ok || located.Dir() == "" {
		return ReviewUnavailable
	}
	store := NewStore(filepath.Join(located.Dir(), ".waiting-files"), DefaultLimits())
	err := store.VerifyReadOnly(ctx, digest)
	switch {
	case err == nil:
		return ReviewVerified
	case errors.Is(err, fs.ErrNotExist), errors.Is(err, ErrInvalidBundle):
		return ReviewMissing
	default:
		return ReviewUnavailable
	}
}
