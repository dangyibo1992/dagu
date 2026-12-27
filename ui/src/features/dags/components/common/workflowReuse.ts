// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  Document,
  YAMLMap,
  YAMLSeq,
  isMap,
  isScalar,
  isSeq,
  parseDocument,
  visit,
} from 'yaml';
import { withWorkspaceLabel } from '@/lib/workspace';

export interface WorkflowTemplate {
  spec: string;
  steps: { name: string; yaml: () => string }[];
}

// Use only an explicitly shared template. A project workflow copied from a
// library DAG would otherwise make its dormant schedule live.
export function prepareTemplate(
  source: string,
  labels: string[],
  workspace: string
): WorkflowTemplate | undefined {
  if (!labels.includes('template') && !labels.includes('template=true')) return;
  try {
    const doc = parseDocument(source, { intAsBigInt: true });
    if (doc.errors.length || doc.warnings.length || !isMap(doc.contents))
      return;
    // An extracted step cannot resolve an alias defined elsewhere. Merges
    // can also restore a key deliberately removed from the new workflow.
    let linked = false;
    visit(doc, {
      Alias() {
        linked = true;
      },
      Pair(_, pair) {
        if (isScalar(pair.key) && pair.key.value === '<<') linked = true;
      },
    });
    if (linked) return;
    const steps = doc.get('steps', true);
    if ((!isSeq(steps) && !isMap(steps)) || !steps.items.length) return;
    const items = isSeq(steps)
      ? steps.items.map((item, i) => ({
          name: isMap(item)
            ? String(item.get('name') ?? '#' + (i + 1))
            : '#' + (i + 1),
          yaml: () => {
            const group = new YAMLSeq();
            group.items = [item];
            return new Document(group).toString({ lineWidth: 0 });
          },
        }))
      : steps.items.map((pair, i) => ({
          name: isScalar(pair.key) ? String(pair.key.value) : '#' + (i + 1),
          yaml: () => {
            const group = new YAMLMap();
            group.items = [pair];
            return new Document(group).toString({ lineWidth: 0 });
          },
        }));
    for (const key of [
      'name',
      'labels',
      'tags',
      'schedule',
      'watch',
      'webhook',
      'restart_policy',
      'restart_wait_sec',
      'catchup_window',
      'overlap_policy',
      'skip_if_successful',
    ])
      doc.delete(key);
    const retained = withWorkspaceLabel(
      labels.filter(
        (label) => label !== 'template' && !label.startsWith('template=')
      ),
      workspace
    );
    if (retained.length) doc.set('labels', retained);
    doc.set('disabled', true);
    return { spec: doc.toString({ lineWidth: 0 }), steps: items };
  } catch {
    return;
  }
}
