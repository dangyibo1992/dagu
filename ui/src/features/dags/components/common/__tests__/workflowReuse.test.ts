// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { prepareTemplate } from '../workflowReuse';

describe('workflow template', () => {
  it('creates a disabled copy without the source identity, workspace, opt-in label or triggers', () => {
    const labels = ['template', 'workspace=source', 'team=infra'];
    const draft = prepareTemplate(
      `name: source
labels: [template, workspace=source, team=infra]
disabled: false
schedule: 0 1 * * *
restart_policy: always
watch: {dir: incoming}
webhook: {enabled: true}
params: [region]
steps:
  - name: check
    run: echo ready
  - name: report
    depends: check
    run: echo done
`,
      labels,
      'ops'
    );
    expect(parse(draft!.spec)).toEqual({
      labels: ['team=infra', 'workspace=ops'],
      disabled: true,
      params: ['region'],
      steps: [
        { name: 'check', run: 'echo ready' },
        { name: 'report', depends: 'check', run: 'echo done' },
      ],
    });
    expect(draft!.steps.map((s) => s.name)).toEqual(['check', 'report']);
    expect(parse(draft!.steps[1]!.yaml())).toEqual([
      { name: 'report', depends: 'check', run: 'echo done' },
    ]);
  });
  it('preserves mapped step syntax and drops workspace in the default destination', () => {
    const draft = prepareTemplate(
      'labels: [template]\nsteps:\n  setup:\n    run: echo ready\n  finish:\n    run: echo done',
      ['template', 'workspace=old'],
      ''
    );
    expect(parse(draft!.spec)).not.toHaveProperty('labels');
    expect(draft!.steps[0]!.name).toEqual('setup');
    expect(parse(draft!.steps[0]!.yaml())).toEqual({
      setup: { run: 'echo ready' },
    });
  });
  it('rejects stale labels, empty, malformed, multi-document and linked templates', () => {
    expect(prepareTemplate('steps: [{run: echo}]', [], '')).toBeUndefined();
    for (const input of [
      'steps: []',
      'steps: [',
      'steps: [{run: echo}]\n---\nname: two',
      'steps: [&one {run: echo}, *one]',
      '<<: {schedule: foo}\nsteps: [{run: echo}]',
    ]) {
      expect(prepareTemplate(input, ['template'], '')).toBeUndefined();
    }
  });
});
