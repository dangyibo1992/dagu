// SPDX-License-Identifier: GPL-3.0-or-later
import { isMap, isSeq, parseDocument } from 'yaml';

export type Rule = 'holiday' | 'work' | 'freeze' | 'reset';
export const weekdays = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const day = 86400000;
function instant(value: string) {
  const n = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(n) || new Date(n).toISOString().slice(0, 10) !== value)
    throw Error('Invalid date');
  return n;
}
const iso = (n: number) => new Date(n).toISOString().slice(0, 10);

export function readRules(content: string) {
  const doc = parseDocument(content);
  if (doc.errors.length || !isMap(doc.contents))
    throw Error('Invalid calendar');
  const values = doc.toJS({ maxAliasCount: 20 });
  return {
    doc,
    days: (values.weekdays ?? weekdays.slice(0, 5)) as string[],
    through: String(values.through ?? ''),
    description: String(values.description ?? ''),
  };
}
export function applyRule(
  content: string,
  from: string,
  to: string,
  rule: Rule,
  name: string
) {
  const { doc } = readRules(content);
  const start = instant(from),
    end = instant(to);
  if (start > end || end - start >= 366 * day) throw Error('Invalid range');
  const range = (a: string, b: string, label?: string) => ({
    ...(a === b ? { date: a } : { from: a, to: b }),
    ...(label ? { name: label } : {}),
  });
  for (const key of ['holidays', 'extra_business_days']) {
    if (!doc.has(key)) doc.set(key, doc.createNode([]));
    const list = doc.get(key, true);
    if (!isSeq(list)) throw Error('Expected list');
    // Keep unrelated nodes and their comments. Split only overlapping ranges.
    for (let i = list.items.length - 1; i >= 0; i--) {
      const item = list.items[i];
      const value = isMap(item) ? item.toJSON() : list.get(i);
      const a =
        typeof value === 'string' ? value : (value?.date ?? value?.from);
      const b = typeof value === 'string' ? value : (value?.date ?? value?.to);
      if (
        typeof a !== 'string' ||
        typeof b !== 'string' ||
        instant(a) > instant(b)
      )
        throw Error('Invalid entry');
      if (b < from || a > to) continue;
      const pieces = [];
      if (a < from)
        pieces.push(doc.createNode(range(a, iso(start - day), value.name)));
      if (b > to)
        pieces.push(doc.createNode(range(iso(end + day), b, value.name)));
      list.items.splice(i, 1, ...pieces);
    }
    if (key === 'holidays' && (rule === 'holiday' || rule === 'freeze'))
      list.add(doc.createNode(range(from, to, name.trim())));
    if (key === 'extra_business_days' && rule === 'work')
      for (let n = start; n <= end; n += day) list.add(doc.createNode(iso(n)));
  }
  return doc.toString({ lineWidth: 0 });
}
