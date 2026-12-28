// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from 'vitest';
import { translate } from '@/i18n/messages';
import { holidayLabel } from '../holidayLabel';

it('translates all standard Chinese holidays in each supported language', () => {
  for (const name of [
    '元旦',
    '春节',
    '清明节',
    '劳动节',
    '端午节',
    '中秋节',
    '国庆节',
  ]) {
    for (const locale of ['en', 'zh-CN', 'ja', 'de', 'fr'] as const) {
      const label = holidayLabel('cn-standard', name, (key) =>
        translate(locale, key)
      );
      expect(label).toBeTruthy();
      if (locale === 'zh-CN') expect(label).toBe(name);
      else expect(label).not.toBe(name);
    }
  }
});

it('preserves custom names, other calendars and missing labels', () => {
  const t = () => 'translated';
  expect(holidayLabel('custom', '春节', t)).toBe('春节');
  expect(holidayLabel('cn-standard', '封网期', t)).toBe('封网期');
  expect(holidayLabel('cn-standard', undefined, t)).toBeUndefined();
});
