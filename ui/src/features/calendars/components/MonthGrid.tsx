// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { CalendarDayStatus } from '@/api/v1/schema';
import { useI18n } from '@/i18n/I18nProvider';
import { cn } from '@/lib/utils';
import React from 'react';
import {
  describeCalendarDay,
  formatCalendarDate,
  type CalendarDay,
} from './calendarDays';

// 2024-01-01 is a Monday; weeks start on Monday, as business weeks do.
const WEEK_DATES = Array.from(
  { length: 7 },
  (_, i) => new Date(Date.UTC(2024, 0, 1 + i))
);

export const DAY_STATUS_CLASSES: Record<CalendarDayStatus, string> = {
  [CalendarDayStatus.business]: 'text-foreground hover:bg-muted',
  [CalendarDayStatus.nonBusiness]:
    'bg-muted text-muted-foreground hover:bg-accent',
  [CalendarDayStatus.holiday]:
    'bg-destructive/15 font-medium text-destructive hover:bg-destructive/25',
  [CalendarDayStatus.extraBusinessDay]:
    'border border-foreground font-semibold text-foreground hover:bg-muted',
};

type Props = {
  /** The month's dates, in order. */
  days: CalendarDay[];
  today: string;
  /** Dates after it count the weekdays alone. */
  through?: string;
  selected: string | null;
  end?: string;
  onSelect: (date: string, extend: boolean) => void;
  onDragStart?: (date: string) => void;
  onDragOver?: (date: string) => void;
  /** dayjs locale for date labels. */
  locale: string;
};

/** One month of a business calendar, a button per date. */
export function MonthGrid({
  days,
  today,
  through,
  selected,
  onSelect,
  end,
  onDragStart,
  onDragOver,
  locale,
}: Props): React.ReactElement | null {
  const { ts } = useI18n();
  const first = days[0];
  if (!first) {
    return null;
  }
  const firstDate = new Date(`${first.date}T00:00:00Z`);
  const offset = (firstDate.getUTCDay() + 6) % 7;
  const monthName = new Intl.DateTimeFormat(locale, {
    month: 'long',
    timeZone: 'UTC',
  }).format(firstDate);
  const weekdayFormat = new Intl.DateTimeFormat(locale, {
    weekday: 'narrow',
    timeZone: 'UTC',
  });

  return (
    <div
      role="group"
      aria-label={monthName}
      className="min-w-0 select-none border-t py-2"
    >
      <div className="mb-2 text-sm font-semibold text-foreground">
        {monthName}
      </div>
      <div className="grid grid-cols-7 gap-px text-center text-xs tabular-nums">
        {WEEK_DATES.map((date) => (
          <div
            key={date.toISOString()}
            aria-hidden="true"
            className="text-[11px] text-muted-foreground"
          >
            {weekdayFormat.format(date)}
          </div>
        ))}
        {Array.from({ length: offset }, (_, i) => (
          <div key={`blank-${i}`} aria-hidden="true" />
        ))}
        {days.map((day) => {
          const active =
            !!selected && day.date >= selected && day.date <= (end || selected);
          const label = `${formatCalendarDate(day.date, locale)}: ${describeCalendarDay(day, ts)}`;
          return (
            <button
              key={day.date}
              type="button"
              title={label}
              aria-label={label}
              aria-current={day.date === today ? 'date' : undefined}
              aria-pressed={active}
              data-calendar-date={day.date}
              onPointerDown={(e) => {
                if (e.pointerType === 'mouse' && e.button === 0 && !e.shiftKey)
                  onDragStart?.(day.date);
              }}
              onPointerEnter={(e) => {
                if (e.buttons === 1) onDragOver?.(day.date);
              }}
              onClick={(e) => onSelect(day.date, e.shiftKey)}
              className={cn(
                'h-7 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-1',
                DAY_STATUS_CLASSES[day.status],
                day.changed && 'ring-1 ring-inset ring-[var(--status-warning)]',
                through && day.date > through && !active && 'opacity-60',
                day.date === today &&
                  'ring-1 ring-inset ring-foreground font-bold',
                active && 'bg-foreground text-background hover:bg-foreground'
              )}
            >
              {Number(day.date.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );
}
