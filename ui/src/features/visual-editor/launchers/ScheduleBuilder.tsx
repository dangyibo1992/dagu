// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { useId, type ReactElement } from 'react';
import { DateTimeField } from '@/components/ui/date-time-field';
import { FieldSelect } from '@/components/ui/field-select';
import { useConfig } from '@/contexts/ConfigContext';
import { useI18n } from '@/i18n/I18nProvider';
import { CRON_ZONE_PREFIX } from './nextRuns';
import { cn } from '@/lib/utils';
import {
  cronToForm,
  formOfFrequency,
  formToCron,
  FREQUENCIES,
  LAST_COMMON_MONTH_DAY,
  MINUTE_INTERVALS,
  WEEK_DAYS,
  type Frequency,
  type ScheduleForm,
} from './scheduleForm';

type Translate = ReturnType<typeof useI18n>['ts'];

const FREQUENCY_LABELS: Record<Frequency, string> = {
  minutes: 'Every few minutes',
  hourly: 'Hourly',
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
};

const MINUTES_OF_HOUR = Array.from({ length: 60 }, (_, minute) => minute);
const DAYS_OF_MONTH = Array.from({ length: 31 }, (_, index) => index + 1);

const WEEK_SHORTCUTS = [
  { label: 'Monday to Friday', days: [1, 2, 3, 4, 5] },
  { label: 'Saturday and Sunday', days: [0, 6] },
  { label: 'All seven days', days: [...WEEK_DAYS] },
];

const SHORTCUT_CLASS =
  'min-h-7 min-w-0 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background';

const CRON_FIELDS = [
  { label: 'Minute', min: 0, max: 59 },
  { label: 'Hour', min: 0, max: 23 },
  { label: 'Day of month', min: 1, max: 31 },
  { label: 'Month', min: 1, max: 12 },
  { label: 'Weekday', min: 0, max: 6 },
];

/** Explain simple mistakes without treating the preview parser as a validator.
 * Descriptors and custom ranges are left to the scheduler. */
export function cronHint(expression: string, ts: Translate) {
  const body = expression.trim().replace(CRON_ZONE_PREFIX, '');
  if (!body || body.startsWith('@')) return null;
  const fields = body.split(/\s+/);
  const count = fields.length;
  if (count !== CRON_FIELDS.length) {
    return {
      message: ts('Use five cron fields. Found {count}.', { count }),
      index: -1,
    };
  }
  for (const [index, { label, min, max }] of CRON_FIELDS.entries()) {
    const value = fields[index]!;
    if (/^\d+$/.test(value) && (Number(value) < min || Number(value) > max)) {
      return {
        message: ts('{field} must be between {min} and {max}.', {
          field: ts(label),
          min,
          max,
        }),
        index,
      };
    }
  }
  return null;
}

export function CronFields({
  expression,
  hint,
  hintId,
}: {
  expression: string;
  hint: ReturnType<typeof cronHint>;
  hintId: string;
}) {
  const { ts } = useI18n();
  const body = expression.trim().replace(CRON_ZONE_PREFIX, '');
  if (!body || body.startsWith('@')) return null;
  const fields = body.split(/\s+/);
  return (
    <>
      <dl
        aria-label={ts('Cron fields')}
        className="grid grid-cols-5 gap-px overflow-hidden rounded-md border bg-border text-center text-xs"
      >
        {CRON_FIELDS.map(({ label }, index) => (
          <div
            key={label}
            className={cn(
              'flex min-w-0 flex-col justify-between gap-0.5 bg-muted px-1 py-1 [overflow-wrap:anywhere]',
              hint?.index === index && 'bg-foreground text-background'
            )}
          >
            <dt className="text-[11px] leading-tight">{ts(label)}</dt>
            <dd dir="ltr" className="font-mono font-medium">
              {fields[index] ?? '–'}
            </dd>
          </div>
        ))}
      </dl>
      {hint && (
        <p
          role="status"
          id={hintId}
          className="text-xs font-medium text-foreground"
        >
          {hint.message}
        </p>
      )}
    </>
  );
}

const CONTROL_CLASS =
  'h-7 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50';

const twoDigits = (value: number): string => String(value).padStart(2, '0');

const timeOfDay = (form: { hour: number; minute: number }): string =>
  `${twoDigits(form.hour)}:${twoDigits(form.minute)}`;

/** The name of a cron day of the week. 2023-01-01 is a Sunday. */
function weekDayName(
  day: number,
  locale: string,
  width: 'short' | 'long'
): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: width,
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(2023, 0, 1 + day)));
}

function describeForm(form: ScheduleForm, ts: Translate, locale: string) {
  switch (form.frequency) {
    case 'minutes':
      return form.every === 1
        ? ts('Every minute')
        : ts('Every {n} minutes', { n: form.every });
    case 'hourly':
      return ts('Every hour at minute {minute}', {
        minute: twoDigits(form.minute),
      });
    case 'daily':
      return ts('Every day at {time}', { time: timeOfDay(form) });
    case 'weekly':
      return ts('Every week on {days} at {time}', {
        days: form.days
          .map((day) => weekDayName(day, locale, 'short'))
          .join(', '),
        time: timeOfDay(form),
      });
    case 'monthly':
      return ts('Every month on day {day} at {time}', {
        day: form.day,
        time: timeOfDay(form),
      });
  }
}

/**
 * A cron expression in plain language. Renders nothing for an expression
 * that the form cannot show.
 */
export function ScheduleSummary({
  expression,
}: {
  expression: string;
}): ReactElement | null {
  const { ts, locale } = useI18n();
  const form = cronToForm(expression);
  if (form === null) return null;
  return (
    <p
      className="text-xs font-medium text-foreground [overflow-wrap:anywhere]"
      data-testid="ve-schedule-summary"
    >
      {describeForm(form, ts, locale)}
    </p>
  );
}

const FIELD_CLASS =
  'flex min-w-0 max-w-full flex-auto flex-col gap-1 text-xs font-medium text-muted-foreground';

/**
 * A form that writes a cron expression. The form is a view of the
 * expression: it shows the expression when it can, and a control writes a
 * new expression through onChange. An expression outside the form shows as
 * a custom expression and stays as it is until a frequency is chosen.
 */
export function ScheduleBuilder({
  expression,
  onChange,
}: {
  expression: string;
  onChange(expression: string): void;
}): ReactElement {
  const { ts, locale } = useI18n();
  const { tz } = useConfig();
  const frequencyId = useId();
  const intervalId = useId();
  const timeId = useId();
  const form = cronToForm(expression);
  const write = (next: ScheduleForm) => onChange(formToCron(next));

  return (
    <div className="space-y-2" data-testid="ve-schedule-builder">
      <div className="flex flex-wrap items-end gap-2">
        <div className={FIELD_CLASS}>
          <label htmlFor={frequencyId}>{ts('Frequency')}</label>
          <FieldSelect
            id={frequencyId}
            className={CONTROL_CLASS}
            value={form?.frequency ?? ''}
            onValueChange={(value) => {
              const frequency = FREQUENCIES.find((item) => item === value);
              if (frequency) write(formOfFrequency(frequency, form));
            }}
            options={[
              ...(form === null
                ? [
                    {
                      value: '',
                      label: ts(
                        expression.trim() === ''
                          ? 'Choose a frequency'
                          : 'Custom expression'
                      ),
                    },
                  ]
                : []),
              ...FREQUENCIES.map((frequency) => ({
                value: frequency,
                label: ts(FREQUENCY_LABELS[frequency]),
              })),
            ]}
          />
        </div>
        {form?.frequency === 'minutes' && (
          <div className={FIELD_CLASS}>
            <label htmlFor={intervalId}>{ts('Minutes between runs')}</label>
            <FieldSelect
              id={intervalId}
              className={CONTROL_CLASS}
              value={form.every}
              onValueChange={(value) =>
                write({ ...form, every: Number(value) })
              }
              options={MINUTE_INTERVALS.map((value) => ({
                value,
                label: String(value),
              }))}
            />
          </div>
        )}
        {form?.frequency === 'hourly' && (
          <div className={FIELD_CLASS}>
            <label htmlFor={intervalId}>{ts('Minute of the hour')}</label>
            <FieldSelect
              id={intervalId}
              className={CONTROL_CLASS}
              value={form.minute}
              onValueChange={(value) =>
                write({ ...form, minute: Number(value) })
              }
              options={MINUTES_OF_HOUR.map((value) => ({
                value,
                label: twoDigits(value),
              }))}
            />
          </div>
        )}
        {form?.frequency === 'monthly' && (
          <div className={FIELD_CLASS}>
            <label htmlFor={intervalId}>{ts('Day of the month')}</label>
            <FieldSelect
              id={intervalId}
              className={CONTROL_CLASS}
              value={form.day}
              onValueChange={(value) => write({ ...form, day: Number(value) })}
              options={DAYS_OF_MONTH.map((value) => ({
                value,
                label: String(value),
              }))}
            />
          </div>
        )}
        {form !== null && 'hour' in form && (
          <div className={FIELD_CLASS}>
            <label htmlFor={timeId}>{ts('Time of day')}</label>
            <DateTimeField
              mode="time"
              id={timeId}
              className={CONTROL_CLASS}
              value={timeOfDay(form)}
              onChange={(value) => {
                // A cleared time field has no value to write.
                const time = /^(\d{2}):(\d{2})/.exec(value);
                if (!time) return;
                write({
                  ...form,
                  hour: Number(time[1]),
                  minute: Number(time[2]),
                });
              }}
            />
          </div>
        )}
      </div>
      {form !== null && 'hour' in form && (
        <div className="flex flex-wrap gap-1">
          {[0, 9, 12, 18].map((hour) => {
            const time = timeOfDay({ hour, minute: 0 });
            return (
              <button
                key={hour}
                type="button"
                className={cn(SHORTCUT_CLASS, 'font-mono tabular-nums')}
                aria-pressed={time === timeOfDay(form)}
                onClick={() => write({ ...form, hour, minute: 0 })}
              >
                {time}
              </button>
            );
          })}
        </div>
      )}
      {form === null && expression.trim() && (
        <p className="text-xs text-muted-foreground">
          {ts('Choosing a frequency replaces the custom expression.')}
        </p>
      )}
      {form?.frequency === 'weekly' && (
        <div
          role="group"
          aria-label={ts('Days of the week')}
          className="flex flex-wrap gap-1"
        >
          <div className="flex w-full flex-wrap gap-1">
            {WEEK_SHORTCUTS.map(({ label, days }) => (
              <button
                key={label}
                type="button"
                className={SHORTCUT_CLASS}
                aria-pressed={
                  days.length === form.days.length &&
                  days.every((day) => form.days.includes(day))
                }
                onClick={() => write({ ...form, days })}
              >
                {ts(label)}
              </button>
            ))}
          </div>
          {WEEK_DAYS.map((day) => {
            const selected = form.days.includes(day);
            return (
              <button
                key={day}
                type="button"
                aria-pressed={selected}
                aria-label={weekDayName(day, locale, 'long')}
                // A weekly schedule needs at least one day.
                disabled={selected && form.days.length === 1}
                onClick={() =>
                  write({
                    ...form,
                    days: selected
                      ? form.days.filter((other) => other !== day)
                      : [...form.days, day],
                  })
                }
                className={cn(
                  SHORTCUT_CLASS,
                  'min-w-7 flex-1 disabled:cursor-not-allowed'
                )}
              >
                {weekDayName(day, locale, 'short')}
              </button>
            );
          })}
        </div>
      )}
      {form?.frequency === 'monthly' && form.day > LAST_COMMON_MONTH_DAY && (
        <p className="text-xs text-warning">
          {ts('A month without day {day} has no run.', { day: form.day })}
        </p>
      )}
      {form !== null && form.frequency !== 'minutes' && (
        <p className="text-xs text-muted-foreground">
          {ts('Times are in the time zone of the scheduler ({tz}).', { tz })}
        </p>
      )}
    </div>
  );
}
