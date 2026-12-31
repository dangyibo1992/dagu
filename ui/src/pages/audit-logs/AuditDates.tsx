// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Button } from '@/components/ui/button';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import { PeriodField } from '@/components/ui/date-time-field';
import { useConfig } from '@/contexts/ConfigContext';
import { useI18n } from '@/i18n/I18nProvider';
import dayjs from '@/lib/dayjs';
import { useState } from 'react';

export type DateFilter = {
  period: string;
  startTime?: string;
  endTime?: string;
};

export function auditDates(
  period: string,
  offset?: number,
  from?: string,
  to?: string
): DateFilter | null {
  const local = (input?: string) => {
    const value = dayjs(input);
    return offset === undefined
      ? value
      : value.utcOffset(offset / 60, input !== undefined);
  };
  const now = local();
  const today = now.startOf('day');
  const since = (start: typeof now, end?: typeof now) => ({
    period,
    startTime: start.toISOString(),
    endTime: end?.toISOString(),
  });
  switch (period) {
    case 'today':
      return since(today);
    case 'hour':
      return since(now.subtract(1, 'hour'));
    case 'yesterday':
      return since(today.subtract(1, 'day'), today);
    case 'last7days':
      return since(today.subtract(6, 'day'));
    case 'last30days':
      return since(today.subtract(29, 'day'));
    case 'thisWeek':
      return since(now.startOf('week'));
    case 'thisMonth':
      return since(now.startOf('month'));
    case 'date':
    case 'month':
    case 'year': {
      if (!from || !local(from).isValid()) return null;
      const unit = period === 'date' ? 'day' : period;
      const start = local(from).startOf(unit);
      return since(start, start.add(1, unit));
    }
    case 'custom': {
      if (!from || !to) return null;
      const start = local(from),
        end = local(to);
      if (!start.isValid() || !end.isValid() || start.isAfter(end)) return null;
      // The picker includes the selected second, but the API excludes endTime.
      return since(start, end.startOf('second').add(1, 'second'));
    }
    default:
      return { period };
  }
}

export function CustomDates({
  period,
  onApply,
}: {
  period: 'date' | 'month' | 'year' | 'custom';
  onApply: (range: DateFilter) => void;
}) {
  const { tzOffsetInSec } = useConfig();
  const { ts, t } = useI18n();
  const now =
    tzOffsetInSec === undefined
      ? dayjs()
      : dayjs().utcOffset(tzOffsetInSec / 60);
  const [from, setFrom] = useState(() =>
    period === 'custom'
      ? now.startOf('day').format('YYYY-MM-DDTHH:mm:ss')
      : now.format(
          { date: 'YYYY-MM-DD', month: 'YYYY-MM', year: 'YYYY' }[period]
        )
  );
  const [to, setTo] = useState(() => now.format('YYYY-MM-DDTHH:mm:ss'));
  const [error, setError] = useState(false);
  const apply = () => {
    const dates = auditDates(period, tzOffsetInSec, from, to);
    setError(!dates);
    if (dates) onApply(dates);
  };
  return (
    <div className="flex flex-wrap gap-2 items-center">
      {period === 'custom' ? (
        <DateRangePicker
          fromDate={from}
          toDate={to}
          onFromDateChange={setFrom}
          onToDateChange={setTo}
          onEnterPress={apply}
          fromLabel={ts('From') + ' ' + now.format('Z')}
          toLabel={ts('To') + ' ' + now.format('Z')}
        />
      ) : (
        <PeriodField
          period={period}
          value={from}
          onChange={setFrom}
          onKeyDown={(ev) => {
            if (ev.key === 'Enter') apply();
          }}
          className="h-8"
        />
      )}
      <Button size="sm" className="h-8" onClick={apply}>
        {ts('Apply')}
      </Button>
      {error && (
        <span className="text-xs text-destructive" role="alert">
          {t('localAudit.invalidRange')}
        </span>
      )}
    </div>
  );
}
