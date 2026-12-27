// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package api

import (
	"net/http"
	"testing"

	openapiv1 "github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/queue"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestDequeueSupersededRetryIsConflict(t *testing.T) {
	t.Parallel()

	err := mapAbortQueuedDAGRunAPIError("dag", "run", queue.ErrRetryStaleLatest)
	var conflict *Error
	require.ErrorAs(t, err, &conflict)
	assert.Equal(t, http.StatusConflict, conflict.HTTPStatus)
	assert.Equal(t, openapiv1.ErrorCodeConflict, conflict.Code)
}
