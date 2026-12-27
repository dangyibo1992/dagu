// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package workspacebundle

import (
	"slices"

	"github.com/dagucloud/dagu/v2/internal/ir"
)

// ContinuesAfterWait reports whether a retry continues a manual checkpoint,
// including a queued resume and a parent waiting on a child.
func ContinuesAfterWait(previous *ir.DAGRunStatus) bool {
	return previous != nil && (previous.Status == ir.Waiting || (previous.Status == ir.Queued && previous.Resume) ||
		slices.ContainsFunc(previous.Nodes, func(node *ir.Node) bool { return node != nil && node.Status == ir.NodeWaiting }))
}

// ResumesReview also covers the pending step retries a caller schedules
// after a child resumes. An ordinary retry can take new files.
func ResumesReview(previous *ir.DAGRunStatus) bool {
	return ContinuesAfterWait(previous) ||
		(previous != nil && previous.WaitingBundle != nil && len(ir.PendingStepRetriesFromStatus(previous)) > 0)
}
