// SPDX-License-Identifier: GPL-3.0-or-later
import type { useI18n } from '@/i18n/I18nProvider';
import type { TranslationKey } from '@/i18n/messages';

const holidays = new Map<string, TranslationKey>([
  ['元旦', 'calendar.cn.newYear'],
  ['春节', 'calendar.cn.spring'],
  ['清明节', 'calendar.cn.qingming'],
  ['劳动节', 'calendar.cn.labour'],
  ['端午节', 'calendar.cn.dragonBoat'],
  ['中秋节', 'calendar.cn.midAutumn'],
  ['国庆节', 'calendar.cn.national'],
]);

// Translate only known display names. The calendar spec stays in its original language.
export function holidayLabel(
  calendar: string | undefined,
  name: string | undefined,
  t: ReturnType<typeof useI18n>['t']
) {
  const key =
    calendar === 'cn-standard' && name ? holidays.get(name) : undefined;
  return key ? t(key) : name;
}
