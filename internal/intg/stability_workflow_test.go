// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

//go:build stability

package intg_test

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/test"
	"github.com/stretchr/testify/require"
)

// TestStabilityLargeWorkflow goes through the YAML loader, JS executor, scheduler
// and file-backed run history. Each lane carries a distinct value all the way
// to the join. An in-process action keeps the test independent of shell startup.
func TestStabilityLargeWorkflow(t *testing.T) {
	const width, depth, active = 32, 16, 8
	var source strings.Builder
	fmt.Fprintf(&source, "type: graph\nmax_active_steps: %d\nsteps:\n", active)
	want := make(map[string]any)
	var tails, merged []string
	for lane := range width {
		prev := ""
		for level := range depth {
			id := fmt.Sprintf("n%d_%d", lane, level)
			fmt.Fprintf(&source, "  - id: %s\n    action: js.run\n", id)
			if level == 0 {
				fmt.Fprintf(&source, "    with:\n      script: return %d\n", lane*depth)
			} else {
				fmt.Fprintf(&source, "    depends: [%s]\n    with:\n      input: ${%s.output}\n      script: return Number(input) + 1\n", prev, prev)
			}
			key := strings.ToUpper(id)
			fmt.Fprintf(&source, "    output: %s\n", key)
			want[key] = fmt.Sprint(lane*depth + level)
			prev = id
		}
		tails = append(tails, prev)
		merged = append(merged, fmt.Sprint((lane+1)*depth-1))
	}
	fmt.Fprintf(&source, "  - id: join\n    depends: [%s]\n    action: js.run\n    with:\n      input:\n", strings.Join(tails, ", "))
	for _, tail := range tails {
		fmt.Fprintf(&source, "        - ${%s.output}\n", tail)
	}
	source.WriteString("      script: return input.join(',')\n    output: CHECKSUM\n")
	want["CHECKSUM"] = strings.Join(merged, ",")

	th := test.Setup(t)
	start := time.Now()
	dag := th.DAG(t, source.String())
	dag.Agent().RunSuccess(t)
	dag.AssertLatestStatus(t, ir.Succeeded)
	status, err := th.DAGRunMgr.GetLatestStatus(th.Context, dag.DAG)
	require.NoError(t, err)
	require.Len(t, status.Nodes, width*depth+1)
	for _, node := range status.Nodes {
		require.Equal(t, ir.NodeSucceeded, node.Status, "step %s", node.Step.Name)
	}
	dag.AssertOutputs(t, want)
	t.Logf("width=%d depth=%d max_active_steps=%d verified_outputs=%d elapsed=%v", width, depth, active, len(want), time.Since(start))
}
