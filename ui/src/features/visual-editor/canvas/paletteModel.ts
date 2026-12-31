// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { stringify } from 'yaml';
import type { ActionCatalogEntry } from '../contracts';

/** Entries of one namespace, in catalog order. */
export interface PaletteGroup {
  namespace: string;
  entries: ActionCatalogEntry[];
}

/**
 * Keep the entries that match every word of the query.
 * A word matches the name, title, namespace or description, ignoring case.
 * An empty query returns all entries. The catalog order does not change.
 */
export function filterCatalog(
  catalog: ActionCatalogEntry[],
  query: string
): ActionCatalogEntry[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) {
    return catalog;
  }
  return catalog.filter((entry) => {
    const haystack = [
      entry.name,
      entry.title,
      entry.namespace,
      entry.description ?? '',
    ]
      .join('\n')
      .toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

function namespaceRank(namespace: string): number {
  if (namespace === 'core') {
    return 0;
  }
  return namespace === 'custom' ? 2 : 1;
}

/**
 * Group entries by namespace. The namespace "core" comes first and "custom"
 * comes last. Other namespaces are in alphabetical order.
 */
export function groupCatalog(entries: ActionCatalogEntry[]): PaletteGroup[] {
  const byNamespace = new Map<string, ActionCatalogEntry[]>();
  for (const entry of entries) {
    const list = byNamespace.get(entry.namespace);
    if (list) {
      list.push(entry);
    } else {
      byNamespace.set(entry.namespace, [entry]);
    }
  }
  return [...byNamespace.entries()]
    .sort(
      ([a], [b]) =>
        namespaceRank(a) - namespaceRank(b) || (a < b ? -1 : a > b ? 1 : 0)
    )
    .map(([namespace, list]) => ({ namespace, entries: list }));
}

/** The entries in the order that the user sees them. */
export function flattenGroups(groups: PaletteGroup[]): ActionCatalogEntry[] {
  return groups.flatMap((group) => group.entries);
}

/** Search words that find actions by other names: "curl" finds "http.request". */
export type AliasMap = Readonly<Record<string, readonly string[]>>;

/** How well an entry matches a query. A lower value comes first. */
export const MatchRank = {
  exactName: 0,
  exactAlias: 1,
  namePrefix: 2,
  titleWord: 3,
  alias: 4,
  text: 5,
} as const;
export type MatchRank = (typeof MatchRank)[keyof typeof MatchRank];

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function prepareSearch(query: string, aliases: AliasMap) {
  const text = normalize(query);
  const terms = text.split(/\s+/).filter(Boolean);
  const joined = terms.join('');
  const exact = new Map<string, number>();
  const prefix = new Map<string, number>();
  for (const [alias, names] of Object.entries(aliases)) {
    const key = normalize(alias).replace(/\s+/g, '');
    if (!key.startsWith(joined)) continue;
    const positions = key === joined ? exact : prefix;
    names.forEach((name, i) => {
      if (!positions.has(name)) positions.set(name, i);
    });
  }

  function rank(
    entry: ActionCatalogEntry,
    description?: string
  ): MatchRank | null {
    if (!terms.length) return null;
    const name = normalize(entry.name);
    if (name === text) return MatchRank.exactName;
    if (exact.has(entry.name)) return MatchRank.exactAlias;
    if (name.startsWith(text)) return MatchRank.namePrefix;
    const title = normalize(entry.title);
    const words = title.split(/[^\p{L}\p{N}]+/u);
    if (terms.every((term) => words.some((word) => word.startsWith(term))))
      return MatchRank.titleWord;
    if (prefix.has(entry.name)) return MatchRank.alias;
    const haystack = [
      name,
      title,
      normalize(entry.namespace),
      normalize(description ?? entry.description ?? ''),
    ].join(' ');
    // Short ASCII tokens such as "if" should not match the middle of "artifact".
    const tokens = terms.some((term) => /^[a-z0-9]{1,2}$/.test(term))
      ? haystack.split(/[^\p{L}\p{N}]+/u)
      : [];
    return terms.every((term) =>
      /^[a-z0-9]{1,2}$/.test(term)
        ? tokens.some(
            (word) => word === term || (!exact.size && word.startsWith(term))
          )
        : haystack.includes(term)
    )
      ? MatchRank.text
      : null;
  }
  return { rank, exact, prefix };
}

export function matchRank(
  entry: ActionCatalogEntry,
  query: string,
  aliases: AliasMap = {}
): MatchRank | null {
  return prepareSearch(query, aliases).rank(entry);
}

/** Exact identifiers precede task shortcuts. Ties preserve catalog order. */
export function rankCatalog(
  catalog: ActionCatalogEntry[],
  query: string,
  aliases: AliasMap = {},
  searchText?: (entry: ActionCatalogEntry) => string
): ActionCatalogEntry[] {
  if (!query.trim()) return catalog;
  const { rank, exact, prefix } = prepareSearch(query, aliases);
  return catalog
    .flatMap((entry) => {
      const score = rank(entry, searchText?.(entry));
      if (score === null) return [];
      const target =
        score === MatchRank.exactAlias
          ? exact.get(entry.name)
          : score === MatchRank.alias
            ? prefix.get(entry.name)
            : 0;
      return [{ entry, score, target: target ?? 0 }];
    })
    .sort((a, b) => a.score - b.score || a.target - b.target)
    .map((item) => item.entry);
}

/**
 * Group ranked entries by namespace. The group of the best entry comes first,
 * and each group keeps the order of the entries.
 */
export function groupRanked(entries: ActionCatalogEntry[]): PaletteGroup[] {
  const groups = new Map<string, ActionCatalogEntry[]>();
  for (const entry of entries) {
    const list = groups.get(entry.namespace);
    if (list) {
      list.push(entry);
    } else {
      groups.set(entry.namespace, [entry]);
    }
  }
  return [...groups.entries()].map(([namespace, list]) => ({
    namespace,
    entries: list,
  }));
}

/** The keys that a new step of the entry must have: those of its template. */
export function requiredKeys(entry: ActionCatalogEntry): string[] {
  const { template } = entry;
  if (template.action === undefined) {
    return Object.keys(template).filter((key) => key !== 'name');
  }
  return Object.keys(template.with ?? {});
}

/** The YAML of the template of the entry: what a pick writes, without the name. */
export function templateYaml(entry: ActionCatalogEntry): string {
  return stringify(entry.template);
}
