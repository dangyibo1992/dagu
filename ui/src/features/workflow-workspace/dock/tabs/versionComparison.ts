// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { parseAllDocuments, stringify } from 'yaml';
import { lineDiffStats } from '@/features/visual-editor/run/lineDiffStats';

type Fields = Record<string, unknown>;
type Section = 'steps' | 'params';
export type EntryChange = {
  name: string;
  action: 'New' | 'Removed' | 'Modified';
  fields: string[];
};

function record(value: unknown): value is Fields {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Stop before recursively comparing expanded aliases or a cyclic graph.
function read(text: string): Fields[] {
  let remaining = 8000;
  let expanded = 1_000_000;
  function check(node: unknown, depth = 0) {
    if (typeof node === 'string') expanded -= node.length;
    if (expanded < 0 || --remaining < 0 || depth > 32) throw new Error();
    if (node !== null && typeof node === 'object') {
      for (const value of Object.values(node)) check(value, depth + 1);
    }
  }
  const docs = parseAllDocuments(text, { logLevel: 'silent' });
  if (!docs.length) throw new Error();
  return docs.map((doc) => {
    if (doc.errors.length || doc.warnings.length) throw new Error();
    const value: unknown = doc.toJS({ maxAliasCount: 25 });
    if (!record(value)) throw new Error();
    check(value);
    return value;
  });
}

function identifier(value: unknown): string | undefined {
  return typeof value === 'string' &&
    /^[\p{L}\p{N}_.-][\p{L}\p{N}_. -]{0,127}$/u.test(value)
    ? value
    : undefined;
}

// A map can also declare a parameter literally called "name". Treat its
// value as an identifier only in a typed parameter declaration.
function typedParam(value: Fields) {
  return (
    typeof value.name === 'string' &&
    ['type', 'default', 'required', 'enum', 'description'].some((key) =>
      Object.prototype.hasOwnProperty.call(value, key)
    )
  );
}

function entries(docs: Fields[], section: Section, multi: boolean) {
  const result = new Map<string, unknown>();
  docs.forEach((doc, index) => {
    const items = doc[section];
    const prefix = multi ? `#${index + 1} / ` : '';
    let ordinal = 0;
    const add = (key: unknown, value: unknown) => {
      ordinal++;
      let name = prefix + (identifier(key) ?? `#${ordinal}`);
      if (result.has(name)) name += ` (#${ordinal})`;
      result.set(name, value);
    };
    if (record(items)) {
      for (const [key, value] of Object.entries(items)) add(key, value);
    } else if (Array.isArray(items)) {
      for (const item of items.flat()) {
        if (!record(item)) {
          add(undefined, item);
        } else if (section === 'steps') {
          add(item.name ?? item.id, item);
        } else if (typedParam(item)) {
          add(item.name, item);
        } else {
          for (const [key, value] of Object.entries(item)) add(key, value);
        }
      }
    } else if (items !== undefined) add(section, items);
  });
  return result;
}

// Nested field names can themselves contain user data (e.g. request headers).
// Only known workflow keys and step/parameter identifiers reach the UI.
const keys = new Set([
  'name',
  'id',
  'type',
  'steps',
  'params',
  'description',
  'labels',
  'tags',
  'schedule',
  'queue',
  'env',
  'secrets',
  'shell',
  'shell_packages',
  'working_dir',
  'dotenv',
  'mail_on',
  'handler_on',
  'on',
  'outputs',
  'log_dir',
  'worker_selector',
  'max_active_runs',
  'max_active_steps',
  'run',
  'command',
  'script',
  'action',
  'with',
  'depends',
  'depends_on',
  'call',
  'output',
  'parallel',
  'preconditions',
  'retry_policy',
  'repeat_policy',
  'continue_on',
  'executor',
  'timeout_sec',
  'approval',
  'llm',
  'messages',
  'progress',
  'value',
  'default',
  'required',
  'enum',
  'schema',
  'items',
]);

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

function changes(left: Fields[], right: Fields[], section: Section) {
  const multi = left.length > 1 || right.length > 1;
  const a = entries(left, section, multi);
  const b = entries(right, section, multi);
  const rows: EntryChange[] = [];
  for (const name of new Set([...a.keys(), ...b.keys()])) {
    const old = a.get(name);
    const next = b.get(name);
    if (same(old, next)) continue;
    const fields =
      record(old) && record(next)
        ? [...keys].filter((key) => !same(old[key], next[key]))
        : [];
    rows.push({
      name,
      action: !a.has(name) ? 'New' : !b.has(name) ? 'Removed' : 'Modified',
      fields,
    });
  }
  const reordered = !same(
    [...a.keys()].filter((k) => b.has(k)),
    [...b.keys()].filter((k) => a.has(k))
  );
  return { rows, reordered };
}

// Serialize a new, masked YAML projection. Neither the viewer nor a parse
// failure can expose comments, scripts, credentials, or parameter defaults.
function projected(source: Fields[], other: Fields[], side: 'A' | 'B') {
  type Kind = 'root' | 'steps' | 'params' | 'step' | 'param';
  function mask(value: unknown, otherValue: unknown, kind: Kind): unknown {
    const hidden = (a: unknown, b: unknown) =>
      same(a, b) ? '•••' : '••• ' + side;
    if (Array.isArray(value) && (kind === 'steps' || kind === 'params')) {
      return value.map((v, i) =>
        mask(
          v,
          Array.isArray(otherValue) ? otherValue[i] : undefined,
          Array.isArray(v) ? kind : kind === 'steps' ? 'step' : 'param'
        )
      );
    }
    if (!record(value)) return hidden(value, otherValue);
    const otherMap = record(otherValue) ? otherValue : {};
    return Object.fromEntries(
      Object.entries(value).map(([key, v], i) => {
        const before = otherMap[key];
        const named =
          kind === 'steps' ||
          kind === 'params' ||
          (kind === 'param' && !typedParam(value));
        const label =
          (named ? identifier(key) : keys.has(key) ? key : undefined) ??
          `#${i + 1}`;
        if (kind === 'root' && (key === 'steps' || key === 'params'))
          return [key, mask(v, before, key)];
        if (kind === 'steps') return [label, mask(v, before, 'step')];
        if (
          (kind === 'step' && (key === 'name' || key === 'id')) ||
          (kind === 'param' && key === 'name' && typedParam(value))
        ) {
          return [label, identifier(v) ?? hidden(v, before)];
        }
        return [label, hidden(v, before)];
      })
    );
  }
  return source
    .map((doc, i) => stringify(mask(doc, other[i], 'root')))
    .join('---\n');
}

export function compareVersions(a: string, b: string) {
  if (a.length > 256_000 || b.length > 256_000)
    return { error: 'size' } as const;
  try {
    const left = read(a);
    const right = read(b);
    const original = projected(left, right, 'A');
    const modified = projected(right, left, 'B');
    return {
      error: null,
      original,
      modified,
      stats: lineDiffStats(a, b),
      steps: changes(left, right, 'steps'),
      params: changes(left, right, 'params'),
      // The diff viewer renders every line. Keep the summaries on large DAGs.
      showYaml:
        original.split('\n').length + modified.split('\n').length < 2200,
    } as const;
  } catch {
    return { error: 'invalid' } as const;
  }
}
