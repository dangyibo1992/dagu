// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { useI18n } from '@/i18n/I18nProvider';
type Translate = ReturnType<typeof useI18n>['t'];

export function calendarDescription(
  description: string | undefined,
  t: Translate
) {
  if (description === 'Monday to Friday, no holidays')
    return t('calendar.weekdaysOnly');
  if (description === 'Business days') return t('calendar.businessDays');
  return description;
}

// Only localize the known server templates. Leave other diagnostics intact.
export function calendarWarning(warning: string, t: Translate) {
  const match =
    /^calendar "([^"]+)" lists holidays through (\d{4}-\d{2}-\d{2}); (add the next period's holidays before then|later dates count its weekdays alone, so add the next period's holidays)$/.exec(
      warning
    );
  if (!match) return warning;
  return t(
    match[3]!.startsWith('later') ? 'calendar.expired' : 'calendar.expiring',
    { name: match[1]!, date: match[2]! }
  );
}
