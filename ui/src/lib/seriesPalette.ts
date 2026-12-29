// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

// Literal classes keep all ten series visible to the Tailwind scanner.
const inks = [
  'text-[var(--series-1)]',
  'text-[var(--series-2)]',
  'text-[var(--series-3)]',
  'text-[var(--series-4)]',
  'text-[var(--series-5)]',
  'text-[var(--series-6)]',
  'text-[var(--series-7)]',
  'text-[var(--series-8)]',
  'text-[var(--series-9)]',
  'text-[var(--series-10)]',
];

/** Assign by stable source index, independent of filters, arrival order and locale. */
export function seriesInk(index: number): string {
  return inks[index % inks.length] ?? inks[0]!;
}
