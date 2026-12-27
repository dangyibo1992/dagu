// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { NodeStatus, Status, type components } from '@/api/v1/schema';

type Run = components['schemas']['DAGRunDetails'];

function statusName(value: number, labels: Record<number, string>) {
  return Number.isInteger(value) ? (labels[value] ?? 'Unknown') : 'Unknown';
}

// Construct a bounded snapshot from numeric status codes alone. Names, IDs,
// error strings and even status labels can contain arbitrary workflow text.
export function runSnapshot(run: Run) {
  const counts: Record<string, number> = {};
  const issueSteps: number[] = [];
  for (const [index, node] of run.nodes.entries()) {
    const state = statusName(node.status, NodeStatus);
    counts[state] = (counts[state] ?? 0) + 1;
    if (
      issueSteps.length < 8 &&
      [
        NodeStatus.Failed,
        NodeStatus.Rejected,
        NodeStatus.PartialSuccess,
      ].includes(node.status)
    ) {
      issueSteps.push(index + 1);
    }
  }
  return JSON.stringify({
    runStatus: statusName(run.status, Status),
    stepCounts: counts,
    firstIssueStepNumbers: issueSteps,
  });
}

export function draftYaml(parallel: boolean, steps: number) {
  const lines = ['type: graph', 'steps:'];
  for (let i = 1; i <= steps; i++) {
    lines.push(`  - name: step-${i}`, `    run: echo "step ${i}"`);
    if (!parallel && i > 1) lines.push(`    depends: [step-${i - 1}]`);
  }
  return lines.join('\n');
}

// Supply no usable target until the owner provides the identifiers.
export function readTemplate(diagnose: boolean, projects: boolean) {
  return (
    'dagu_read ' +
    JSON.stringify({
      target: diagnose ? 'diagnose' : 'run',
      ...(projects ? { project: '<project>' } : {}),
      name: '<name>',
      dagRunId: '<dagRunId>',
    })
  );
}
