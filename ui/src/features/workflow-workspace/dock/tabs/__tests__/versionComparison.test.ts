// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { compareVersions } from '../versionComparison';

function compare(a: string, b: string) {
  const result = compareVersions(a, b);
  if (result.error !== null) throw Error(result.error);
  return result;
}

describe('workflow version comparison', () => {
  it('describes changed fields without returning parameter values, scripts or comments', () => {
    const old = `# private-comment
params:
  - name: TOKEN
    type: string
    default: private-default
  - ENV: private-value
steps:
  - name: check
    run: |
      echo private-script
  - name: obsolete
    action: old.action
`;
    const changed = `params:
  - name: TOKEN
    type: string
    default: private-new-value
  - OTHER: private-other
steps:
  - name: check
    run: echo private-next
    timeout_sec: 320
  - id: deploy
    with: {headers: {private-header: private-access}}
`;
    const diff = compare(old, changed);
    expect(diff.steps.rows).toEqual([
      { name: 'check', action: 'Modified', fields: ['run', 'timeout_sec'] },
      { name: 'obsolete', action: 'Removed', fields: [] },
      { name: 'deploy', action: 'New', fields: [] },
    ]);
    expect(diff.params.rows).toEqual([
      { name: 'TOKEN', action: 'Modified', fields: ['default'] },
      { name: 'ENV', action: 'Removed', fields: [] },
      { name: 'OTHER', action: 'New', fields: [] },
    ]);
    expect(diff.original).toContain('run: ••• A');
    expect(diff.modified).toContain('run: ••• B');
    expect(JSON.stringify(diff)).not.toMatch(/private-|320|old\.action/);
  });
  it('hides untyped names, scalar inputs and scripts even when they resemble identifiers', () => {
    const diff = compare(
      'params: [{name: privateName, TOKEN: privateToken}, privateString]\nsteps: [privateScript]',
      'steps: []'
    );
    expect(JSON.stringify(diff)).not.toContain('private');
  });
  it('works with mapped steps and parameters, nested parallel groups and multi-document workflows', () => {
    const a =
      'params: {KEY: 1}\nsteps: {build: {run: t}, check: {run: z}}\n---\nsteps: [[{name: verify, run: echo}]]\n';
    const diff = compare(
      a,
      a
        .replace('KEY: 1', 'KEY: 2')
        .replace(
          'build: {run: t}, check: {run: z}',
          'check: {run: z}, build: {run: t}'
        )
        .replace('echo', 'exit')
    );
    expect(diff.steps.reordered).toBe(true);
    expect(diff.steps.rows).toEqual([
      { name: '#2 / verify', action: 'Modified', fields: ['run'] },
    ]);
    expect(diff.params.rows[0]?.name).toBe('#1 / KEY');
  });
  it('reports textual changes independently of the masked structure', () => {
    const diff = compare('steps: []\n', 'steps: []\n# hidden\n');
    expect(diff.original).toBe(diff.modified);
    expect(diff.stats).toEqual({ added: 1, removed: 0 });
  });
  it('never returns raw input on parser failure or recursive aliases', () => {
    for (const text of [
      'params: [private-text',
      'params: &a [*a]',
      'steps: []\nsteps: []',
    ]) {
      expect(compareVersions(text, 'steps: []')).toEqual({ error: 'invalid' });
    }
  });
  it('bounds parsing and keeps the summary when the line viewer would be too large', () => {
    expect(compareVersions('A'.repeat(256001), 'steps: []')).toEqual({
      error: 'size',
    });
    const big =
      'steps:\n' +
      Array.from(
        { length: 570 },
        (_, i) => `  - name: s${i}\n    run: go\n`
      ).join('');
    const diff = compare(big, big.replace('run: go', 'run: stop'));
    expect(diff.showYaml).toBe(false);
    expect(diff.steps.rows).toHaveLength(1);
  });
});
