// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package spec_test

import (
	"github.com/dagucloud/dagu/v2/internal/spec"
	"github.com/stretchr/testify/require"
	"strings"
	"testing"
)

func TestCardNotification(t *testing.T) {
	const src = `notifications:
  - channel: Feishu
    event: waiting
    template:
      title: Review
      color: orange
      fields:
        - label: Price
          output: quote.notify_price
steps:
  - id: quote
    name: Query
    run: echo example
    outputs:
      - name: notify_price
      - name: other
`
	dag, err := spec.LoadYAML(t.Context(), []byte(src))
	require.NoError(t, err)
	require.Len(t, dag.Notifications, 1)
	require.Equal(t, "quote.notify_price", dag.Notifications[0].Template.Fields[0].Output)
	conditional := strings.Replace(src, "event: waiting", "event: succeeded\n    when_output: quote.notify_price", 1)
	dag, err = spec.LoadYAML(t.Context(), []byte(conditional))
	require.NoError(t, err)
	require.Equal(t, "quote.notify_price", dag.Notifications[0].WhenOutput)
	for _, invalid := range []string{strings.Replace(conditional, "succeeded", "failed", 1), strings.Replace(conditional, "quote.notify_price", "quote.other", 1)} {
		_, err = spec.LoadYAML(t.Context(), []byte(invalid))
		require.Error(t, err)
	}
	for _, ref := range []string{"quote.other", "quote.notify_missing", "missing.notify_price", "env.token"} {
		_, err = spec.LoadYAML(t.Context(), []byte(strings.Replace(src, "quote.notify_price", ref, 1)))
		require.Error(t, err)
	}
}
