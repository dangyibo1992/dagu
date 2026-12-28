import { expect, it } from 'vitest';
import { parse } from 'yaml';
import { applyRule } from './dayRules';
const src =
  '# keep\ninclude: [cn]\nholidays: [{from: 2027-01-01, to: 2027-01-06, name: break}]\nextra_business_days: [2027-01-07]';
it('preserves both sides of a holiday around a make-up day', () => {
  const result = applyRule(src, '2027-01-03', '2027-01-03', 'work', '');
  expect(result).toContain('# keep');
  expect(parse(result)).toEqual({
    include: ['cn'],
    holidays: [
      { from: '2027-01-01', to: '2027-01-02', name: 'break' },
      { from: '2027-01-04', to: '2027-01-06', name: 'break' },
    ],
    extra_business_days: ['2027-01-07', '2027-01-03'],
  });
});
it('replaces work overrides and removes only local rules on reset', () => {
  const block = applyRule(src, '2027-01-01', '2027-01-07', 'freeze', 'freeze');
  expect(parse(block).extra_business_days).toEqual([]);
  expect(
    parse(applyRule(block, '2027-01-01', '2027-01-07', 'reset', ''))
  ).toEqual({ include: ['cn'], holidays: [], extra_business_days: [] });
});
it('rejects invalid dates and oversized ranges', () => {
  for (const end of ['2026-02-29', '2028-05-01', '2026-01-01'])
    expect(() => applyRule(src, '2027-01-01', end, 'work', '')).toThrow();
});
