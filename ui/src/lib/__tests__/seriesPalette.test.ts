// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { seriesInk } from '../seriesPalette';

describe('seriesInk', () => {
  it('uses ten distinct categories before reusing an ink', () => {
    const inks = Array.from({ length: 10 }, (_, i) => seriesInk(i));
    expect(new Set(inks).size).toBe(10);
    expect(seriesInk(10)).toBe(inks[0]);
    expect(seriesInk(21)).toBe(inks[1]);
  });
});
