// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { useId, useState, type ReactElement } from 'react';
import { CalendarClock, ChevronDown, Clock3, PauseCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { UpcomingRunsHold, type components } from '@/api/v1/schema';
import { Button } from '@/components/ui/button';
import { holidayLabel } from '@/features/calendars/holidayLabel';
import { useI18n } from '@/i18n/I18nProvider';
import { ScheduleCalendarLinks } from '@/features/calendars/components/ScheduleCalendarLinks';
import {
  dateSummary,
  dateText,
} from '@/features/dags/components/dag-execution/SlotDatesPreview';
import dayjs from '@/lib/dayjs';
import {
  formatFireTime,
  formatParamOverrides,
  getScheduleSummary,
} from '@/lib/dagSchedule';

type Schedule = components['schemas']['Schedule'];
type UpcomingRun = components['schemas']['UpcomingRun'];
type Translate = ReturnType<typeof useI18n>['ts'];

/** Upcoming runs shown before the list is expanded. */
const COLLAPSED_UPCOMING_RUNS = 5;

/** Why none of the upcoming runs will start, in English. */
function holdMessage(hold: UpcomingRunsHold): string {
  switch (hold) {
    case UpcomingRunsHold.disabled:
      return 'This DAG is disabled. None of these runs will start.';
    case UpcomingRunsHold.suspended:
      return 'This DAG is suspended. None of these runs will start until it is resumed.';
    case UpcomingRunsHold.schedulerPaused:
      return 'Scheduler is paused. No scheduled runs will start.';
  }
}

function scheduleLabel(schedule: Schedule, ts: Translate): string {
  if (schedule.kind !== 'at' || !schedule.at)
    return getScheduleSummary(schedule);
  const label = ts('Once at {time}', { time: schedule.at });
  return schedule.profile ? `${label} (${schedule.profile})` : label;
}

/**
 * Keep the server's order, timezone offsets and calendar decisions. A filter
 * narrows this preview, never infers more runs from the cron expression.
 */
export function UpcomingRuns({
  runs,
  hold,
  schedules,
}: {
  runs: UpcomingRun[];
  hold?: UpcomingRunsHold;
  schedules: Schedule[];
}): ReactElement {
  const { ts, locale, t } = useI18n();
  const dayjsLocale = locale === 'zh-CN' ? 'zh-cn' : locale;
  const listId = useId();
  const [expanded, setExpanded] = useState(false);
  const [showUTC, setShowUTC] = useState(false);
  const [filter, setFilter] = useState<number | null>(null);
  const selected =
    filter !== null && schedules.length > 1 && schedules[filter]
      ? filter
      : null;
  const matching =
    selected === null
      ? runs
      : runs.filter((run) => run.scheduleIndex === selected);
  const sharedZone =
    matching.length &&
    matching.every((run) => run.timezone === matching[0]?.timezone)
      ? matching[0]?.timezone
      : undefined;
  const visibleRuns = expanded
    ? matching
    : matching.slice(0, COLLAPSED_UPCOMING_RUNS);
  const collapsible = matching.length > COLLAPSED_UPCOMING_RUNS;

  return (
    <section
      className="min-w-0 space-y-2"
      aria-label={ts('Upcoming runs')}
      data-testid="upcoming-runs"
    >
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <CalendarClock
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground"
        />
        <h3 className="text-sm font-medium text-foreground">
          {ts('Upcoming runs')}
        </h3>
        {sharedZone && (
          <span className="min-w-0 text-xs text-muted-foreground [overflow-wrap:anywhere]">
            ({sharedZone})
          </span>
        )}
        {matching.some((run) => run.timezone !== 'UTC') && (
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="ml-auto gap-1 px-2 font-mono aria-pressed:bg-foreground aria-pressed:text-background"
            title={ts('Also show times in UTC')}
            aria-label={ts('Also show times in UTC')}
            aria-pressed={showUTC}
            onClick={() => setShowUTC((v) => !v)}
          >
            <Clock3 aria-hidden className="size-3.5" />
            UTC
          </Button>
        )}
      </div>
      {hold && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-md border border-border bg-muted/50 px-2.5 py-2 text-xs leading-5"
        >
          <PauseCircle aria-hidden className="mt-0.5 size-4 shrink-0" />
          <p>{ts(holdMessage(hold))}</p>
        </div>
      )}
      {schedules.length > 1 && runs.length > 0 && (
        <select
          aria-label={ts('Filter upcoming runs by schedule')}
          data-testid="upcoming-schedule-filter"
          value={selected ?? ''}
          onChange={(e) => {
            setFilter(
              e.currentTarget.value ? Number(e.currentTarget.value) : null
            );
            setExpanded(false);
          }}
          className="h-8 w-full min-w-0 max-w-full truncate rounded-md border border-border bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">{ts('All schedules')}</option>
          {schedules.map((schedule, index) => (
            <option key={index} value={index}>
              {ts('Schedule {number}', { number: index + 1 })} ·{' '}
              {scheduleLabel(schedule, ts)}
            </option>
          ))}
        </select>
      )}
      <ScheduleCalendarLinks
        schedules={selected === null ? schedules : [schedules[selected]!]}
      />
      {matching.length === 0 ? (
        <p
          role="status"
          className="rounded-md border border-dashed border-border bg-muted/20 px-3 py-3 text-xs text-muted-foreground"
        >
          {selected !== null && runs.length
            ? ts('No times for this schedule in the current preview.')
            : ts('No upcoming run')}
        </p>
      ) : (
        <div className="overflow-hidden rounded-md border border-border bg-card">
          <ol
            id={listId}
            className="divide-y divide-border whitespace-normal text-xs text-muted-foreground tabular-nums [overflow-wrap:anywhere]"
          >
            {visibleRuns.map((run, i) => {
              const schedule = schedules[run.scheduleIndex];
              const notes = upcomingRunNotes(
                run,
                dayjsLocale,
                ts,
                t,
                schedule?.calendar
              );
              const params = formatParamOverrides(schedule?.paramOverrides);
              const pattern = dayjs(run.time).second()
                ? 'ddd YYYY-MM-DD HH:mm:ss'
                : 'ddd YYYY-MM-DD HH:mm';
              return (
                <li
                  key={`${run.time}-${run.scheduleIndex}`}
                  className={cn(
                    'px-2.5 py-1.5 leading-5',
                    i === 0 && 'bg-muted/40'
                  )}
                >
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <time
                      dateTime={run.time}
                      title={run.time}
                      className={cn(
                        'text-foreground',
                        i === 0 && 'font-semibold'
                      )}
                    >
                      {formatFireTime(run.time, pattern, dayjsLocale)}
                      {!sharedZone && ` ${run.timezone}`}
                    </time>
                    {i === 0 && (
                      <span
                        className={cn(
                          'ml-auto rounded px-1.5 text-[11px] font-medium',
                          hold
                            ? 'border border-border text-muted-foreground'
                            : 'bg-foreground text-background'
                        )}
                      >
                        {hold ? ts('Preview only') : ts('Next run')}
                      </span>
                    )}
                  </div>
                  {showUTC && run.timezone !== 'UTC' && (
                    <div>
                      {dayjs(run.time)
                        .utc()
                        .locale(dayjsLocale)
                        .format(pattern)}{' '}
                      UTC
                    </div>
                  )}
                  {schedules.length > 1 && schedule && selected === null && (
                    <div>
                      <span>
                        {ts('Schedule {number}', {
                          number: run.scheduleIndex + 1,
                        })}
                      </span>
                      <span className="font-mono">
                        {' · '}
                        {scheduleLabel(schedule, ts)}
                      </span>
                    </div>
                  )}
                  {run.dates?.[0] && (
                    <span
                      title={run.dates
                        .map((date) => `${date.name}: ${dateText(date)}`)
                        .join('\n')}
                    >
                      {' · '}
                      {ts('loads {date}', { date: dateSummary(run.dates[0]) })}
                    </span>
                  )}
                  {params && (
                    <span className="font-mono">
                      {' · '}
                      {params}
                    </span>
                  )}
                  {notes.length > 0 && (
                    <span>
                      {' · '}
                      {notes.join('; ')}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
          {collapsible && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-expanded={expanded}
              aria-controls={listId}
              className="h-8 w-full justify-start gap-1.5 rounded-none border-t border-border px-2.5 text-xs"
              onClick={() => setExpanded((value) => !value)}
            >
              <ChevronDown
                aria-hidden
                className={cn('size-3.5', expanded && 'rotate-180')}
              />
              {ts(expanded ? 'Show less' : 'Show more')}
              <span
                aria-hidden
                className="ml-auto text-muted-foreground tabular-nums"
              >
                {visibleRuns.length}/{matching.length}
              </span>
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

// upcomingRunNotes explains where a business calendar put a run: the
// business day it matched, and the holidays it skipped to get there.
function upcomingRunNotes(
  run: UpcomingRun,
  locale: string,
  ts: Translate,
  t: ReturnType<typeof useI18n>['t'],
  calendar?: string
): string[] {
  const notes: string[] = [];
  const businessDay = run.businessDay ?? 0;
  if (businessDay === -1) {
    notes.push(ts('last business day of the month'));
  } else if (businessDay < -1) {
    notes.push(
      ts("business day {n} from the month's end", { n: -businessDay })
    );
  } else if (businessDay > 0) {
    notes.push(ts('business day {n} of the month', { n: businessDay }));
  }
  if (run.extraBusinessDay) {
    notes.push(ts('extra business day'));
  }
  for (const holiday of run.skippedHolidays ?? []) {
    const day = dayjs(holiday.date).locale(locale).format('ddd YYYY-MM-DD');
    notes.push(
      ts('skips {day}', {
        day: holiday.name
          ? `${day} (${holidayLabel(calendar, holiday.name, t)})`
          : day,
      })
    );
  }
  return notes;
}
