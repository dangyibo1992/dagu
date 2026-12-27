// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package humantask

import (
	"errors"
	"testing"

	"github.com/dagucloud/dagu/v2/internal/dagrun"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/stretchr/testify/require"
)

func TestHumanTaskReviewGuardAtWrite(t *testing.T) {
	t.Parallel()
	for _, action := range []string{"complete", "push-back"} {
		t.Run(action, func(t *testing.T) {
			f := newPushBackFixture(t)
			f.backend.beforeCompareAndSwap = func() {
				f.status.WaitingBundle = &ir.WaitingBundle{Digest: "changed"}
			}
			refused := errors.New("review changed")
			f.service.ReviewGuard = func(attempt dagrun.Attempt, latest *ir.DAGRunStatus) error {
				require.Equal(t, f.status.AttemptID, attempt.ID())
				if latest.WaitingBundle != nil {
					return refused
				}
				return nil
			}
			var err error
			if action == "complete" {
				_, err = f.completeReview(t)
			} else {
				_, err = f.pushBackReview(t, map[string]any{"feedback": "fix"}, new(0))
			}
			require.ErrorIs(t, err, refused)
			require.Equal(t, ErrorConflict, KindOf(err))
			node := f.node(t, "Review")
			require.Equal(t, ir.NodeWaiting, node.Status)
			require.Empty(t, node.PushBackHistory)
			require.Nil(t, node.HumanTaskInput)
			require.Empty(t, f.queue.enqueued)
		})
	}
}
