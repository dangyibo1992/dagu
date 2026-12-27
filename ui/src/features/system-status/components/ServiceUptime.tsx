// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Clock } from 'lucide-react';
import { useI18n } from '@/i18n/I18nProvider';
import { isUnsetTime } from '@/lib/dagRunTiming';

export function ServiceUptime({ startedAt }: { startedAt?: string }) {
  const { locale, ts } = useI18n();
  if (!startedAt || isUnsetTime(startedAt)) return null;
  const seconds = Math.floor((Date.now() - Date.parse(startedAt)) / 1000);
  const minutes = Math.floor(seconds / 60);
  if (!Number.isFinite(minutes) || minutes < 0) return null;
  const unit = (value: number, unit: string) =>
    value.toLocaleString(locale, { style: 'unit', unit, unitDisplay: 'short' });
  const hours = Math.floor(minutes / 60);
  const duration =
    hours >= 24
      ? unit(Math.floor(hours / 24), 'day') + ' ' + unit(hours % 24, 'hour')
      : hours > 0
        ? unit(hours, 'hour') + ' ' + unit(minutes % 60, 'minute')
        : minutes > 0
          ? unit(minutes, 'minute')
          : unit(seconds, 'second');
  return (
    <time
      dateTime={startedAt}
      className="inline-flex items-center gap-1.5 tabular-nums text-muted-foreground"
      title={new Date(startedAt).toLocaleString(locale)}
    >
      <Clock className="size-3.5 shrink-0" aria-hidden="true" />
      {ts('Running for {duration}', { duration })}
    </time>
  );
}
