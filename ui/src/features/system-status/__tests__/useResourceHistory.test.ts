// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { mergeHistory } from '../useResourceHistory';

vi.mock('@/hooks/api', () => ({ useClient: vi.fn() }));
vi.mock('@/contexts/ProjectContext', () => ({ useRequestProject: vi.fn() }));
const points = (...seconds: number[]) =>
  seconds.map((timestamp) => ({ timestamp, value: timestamp }));

describe('resource history updates', () => {
  it('evicts the expired head and replaces the previous unfinished bucket', () => {
    const before = { cpu: points(1, 2, 5, 8, 11, 12), load: points(2, 8, 12) };
    const next = mergeHistory(before, {
      cpu: points(3, 4, 11, 13),
      load: points(3, 13),
      keepFrom: 5,
      replaceFrom: 10,
    });
    expect(next.cpu).toEqual(points(3, 4, 5, 8, 11, 13));
    expect(next.load).toEqual(points(3, 8, 13));
    expect(before.cpu).toHaveLength(6);
  });
  it('handles raw overlap and a fresh full response after a long pause', () => {
    const raw = mergeHistory(
      { cpu: points(2, 3, 4) },
      { cpu: points(4, 5), keepFrom: 3, replaceFrom: 4 }
    );
    expect(raw.cpu).toEqual(points(3, 4, 5));
    expect(mergeHistory(raw, { cpu: points(20) }).cpu).toEqual(points(20));
  });
});
