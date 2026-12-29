// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/I18nProvider';
import { cn } from '@/lib/utils';
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
} from 'lucide-react';
import React, { useRef, useState } from 'react';

export const pickerWidth = 'w-[min(316px,calc(100vw-1rem))]';

type Mode = 'datetime-local' | 'month' | 'date' | 'time';

/** Unix seconds. Use UTC to edit a wall clock encoded by a caller in another time zone. */
interface DateTimeEditorProps {
  value: number;
  onApply: (value: number) => void;
  empty?: boolean;
  onClear?: () => void;
  mode?: Mode;
  min?: number;
  max?: number;
  utc?: boolean;
  showSeconds?: boolean;
  onBack?: () => void;
}

interface DateTimeRangeEditorProps {
  from: number;
  to: number;
  onApply: (from: number, to: number) => void;
  min?: number;
  max?: number;
  onBack?: () => void;
}

// Calendar days are represented by UTC midnight, independent of whether a
// particular day in the user's time zone contains 23, 24, or 25 hours.
const dayMs = 86400000;
const pad = (value: number) => String(value).padStart(2, '0');
type Draft = { day: number; clock: string[] };

function readDate(
  value: number,
  utc: boolean,
  mode: Mode,
  showSeconds: boolean
): Draft {
  const date = new Date(value * 1000);
  if (!utc) date.setTime(date.getTime() - date.getTimezoneOffset() * 60000);
  const dateOnly = mode === 'month' || mode === 'date';
  return {
    day: Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      mode === 'month' ? 1 : date.getUTCDate()
    ),
    clock: dateOnly
      ? ['00', '00', '00']
      : [
          pad(date.getUTCHours()),
          pad(date.getUTCMinutes()),
          showSeconds ? pad(date.getUTCSeconds()) : '00',
        ],
  };
}

function timestamp({ day, clock }: Draft, utc: boolean, initial: number) {
  if (clock.some((v, i) => !v || Number(v) >= (i === 0 ? 24 : 60))) return NaN;
  const wall =
    day / 1000 +
    Number(clock[0]) * 3600 +
    Number(clock[1]) * 60 +
    Number(clock[2]);
  if (utc) return wall;
  // Preserve the original offset in the repeated hour when clocks turn back.
  if (initial - new Date(initial * 1000).getTimezoneOffset() * 60 === wall)
    return initial;
  const d = new Date(day);
  const local = new Date(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    Number(clock[0]),
    Number(clock[1]),
    Number(clock[2])
  );
  // Reject nonexistent wall times during the spring-forward gap.
  const seconds = local.getTime() / 1000;
  return seconds - local.getTimezoneOffset() * 60 === wall ? seconds : NaN;
}

function duration(seconds: number) {
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map(pad)
    .join(':');
}

interface CalendarProps {
  empty?: boolean;
  day: number;
  other?: number;
  months: boolean;
  minDay: number;
  maxDay: number;
  today: number;
  onChange: (day: number) => void;
}

function CalendarPanel({
  empty,
  day,
  other,
  months,
  minDay,
  maxDay,
  today,
  onChange,
}: CalendarProps) {
  const { locale, ts } = useI18n();
  const clamp = (value: number) => Math.max(minDay, Math.min(maxDay, value));
  const [cursor, setCursor] = useState(() => clamp(day));
  const focusDay = useRef<HTMLButtonElement>(null);
  const year = new Date(cursor).getUTCFullYear();
  const month = new Date(cursor).getUTCMonth();
  const page = (offset: number) =>
    months ? Date.UTC(year + offset, 0, 1) : Date.UTC(year, month + offset, 1);
  const start = page(0);
  const end = page(1);
  const columns = months ? 3 : 7;
  const firstDay = locale === 'en' || locale === 'ja' ? 0 : 1;
  const offset = months ? 0 : (new Date(start).getUTCDay() - firstDay + 7) % 7;
  const formatter = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options });
  const weekday = formatter({
    weekday: locale === 'zh-CN' || locale === 'ja' ? 'narrow' : 'short',
  });
  const title = formatter({
    year: 'numeric',
    month: months ? undefined : 'long',
  });
  const label = formatter({
    year: 'numeric',
    month: 'long',
    day: months ? undefined : 'numeric',
  });
  const monthLabel = months ? formatter({ month: 'short' }) : undefined;
  const at = (index: number) =>
    months ? Date.UTC(year, index, 1) : start + index * dayMs;
  const count = months ? 12 : (end - start) / dayMs;
  const weekend = (d: number) => [0, 6].includes(new Date(d).getUTCDay());

  function navigate(event: React.KeyboardEvent, index: number) {
    const steps: Record<string, number> = {
      ArrowUp: -columns,
      ArrowDown: columns,
      ArrowLeft: -1,
      ArrowRight: 1,
    };
    const step = steps[event.key];
    if (step === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    setCursor(clamp(at(index + step)));
    requestAnimationFrame(() => focusDay.current?.focus());
  }

  return (
    <div>
      <div className="flex items-center justify-between pb-0.5">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={months ? ts('Previous year') : ts('Previous month')}
          disabled={start <= minDay}
          onClick={() => setCursor(clamp(page(-1)))}
        >
          <ChevronLeft />
        </Button>
        <span aria-live="polite" className="text-[13px] font-semibold">
          {title.format(start)}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={months ? ts('Next year') : ts('Next month')}
          disabled={end > maxDay}
          onClick={() => setCursor(clamp(end))}
        >
          <ChevronRight />
        </Button>
      </div>
      <div
        className={cn(
          'grid gap-y-0.5 text-center',
          months ? 'grid-cols-3' : 'grid-cols-7'
        )}
      >
        {!months &&
          Array.from({ length: 7 }, (_, i) => {
            const d = at(i - offset);
            return (
              <span
                key={i}
                aria-hidden
                className={cn(
                  'py-1 text-[11px] text-muted-foreground',
                  weekend(d) && 'text-error'
                )}
              >
                {weekday.format(d)}
              </span>
            );
          })}
        {Array.from({ length: count }, (_, i) => {
          const d = at(i);
          const selected = !empty && d === day;
          const between =
            other !== undefined &&
            d > Math.min(day, other) &&
            d < Math.max(day, other);
          return (
            <button
              key={d}
              type="button"
              style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
              ref={cursor === d ? focusDay : undefined}
              tabIndex={cursor === d ? 0 : -1}
              aria-label={label.format(d)}
              aria-pressed={selected}
              aria-current={d === today ? 'date' : undefined}
              disabled={d < minDay || d > maxDay}
              onKeyDown={(event) => navigate(event, i)}
              onClick={() => {
                setCursor(d);
                onChange(d);
              }}
              className={cn(
                'h-7 pointer-coarse:h-8 cursor-pointer rounded-md border border-transparent text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35',
                months && 'h-9',
                !months && weekend(d) && 'text-error',
                d === today && 'underline underline-offset-4',
                between && 'rounded-none bg-muted',
                d === other && 'border-border-strong',
                selected &&
                  'bg-foreground font-semibold text-background hover:bg-foreground'
              )}
            >
              {monthLabel ? monthLabel.format(d) : i + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TimeFields({
  label,
  clock,
  showSeconds,
  onChange,
  onApply,
}: {
  label: string;
  clock: string[];
  showSeconds: boolean;
  onChange: (clock: string[]) => void;
  onApply: () => void;
}) {
  const { ts } = useI18n();
  const labels = [ts('Hours'), ts('Minutes'), ts('Seconds')].slice(
    0,
    showSeconds ? 3 : 2
  );
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const update = (index: number, value: string) =>
    onChange(clock.map((part, i) => (i === index ? value : part)));
  function step(index: number, dir: number) {
    const limit = index === 0 ? 24 : 60;
    update(index, pad((Number(clock[index]) + dir + limit) % limit));
  }
  return (
    <div className="flex items-center justify-between gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div
        role="group"
        aria-label={label}
        className="flex items-center rounded-md border border-input bg-card px-1 py-1 focus-within:border-foreground"
      >
        {labels.map((name, i) => (
          <React.Fragment key={name}>
            {i > 0 && (
              <span className="text-xs text-muted-foreground" aria-hidden>
                :
              </span>
            )}
            <input
              type="text"
              inputMode="numeric"
              role="spinbutton"
              aria-label={name}
              aria-valuemin={0}
              aria-valuemax={i === 0 ? 23 : 59}
              aria-valuenow={clock[i] ? Number(clock[i]) : undefined}
              aria-invalid={
                !clock[i] || Number(clock[i]) >= (i === 0 ? 24 : 60)
              }
              autoComplete="off"
              value={clock[i]}
              ref={(el) => {
                refs.current[i] = el;
              }}
              onFocus={(e) => {
                setActive(i);
                e.currentTarget.setSelectionRange(0, 2);
              }}
              onClick={(e) => e.currentTarget.setSelectionRange(0, 2)}
              onBlur={(event) => {
                const v = event.currentTarget.value;
                if (v.length === 1) update(i, '0' + v);
              }}
              onChange={(event) => {
                const v = event.target.value;
                if (!/^\d{0,2}$/.test(v)) return;
                update(i, v);
                if (
                  v.length === 2 &&
                  i < labels.length - 1 &&
                  Number(v) < (i === 0 ? 24 : 60)
                )
                  refs.current[i + 1]?.focus();
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape' || event.key === 'Tab') return;
                event.stopPropagation();
                if (
                  ![
                    'ArrowUp',
                    'ArrowDown',
                    'ArrowLeft',
                    'ArrowRight',
                    'Enter',
                  ].includes(event.key)
                )
                  return;
                event.preventDefault();
                switch (event.key) {
                  case 'ArrowUp':
                    step(i, 1);
                    break;
                  case 'ArrowDown':
                    step(i, -1);
                    break;
                  case 'ArrowLeft':
                    refs.current[i - 1]?.focus();
                    break;
                  case 'ArrowRight':
                    refs.current[i + 1]?.focus();
                    break;
                  case 'Enter':
                    onApply();
                    break;
                }
              }}
              className="h-8 w-9 rounded bg-transparent p-0 text-center text-base font-semibold outline-none focus-visible:bg-muted focus-visible:ring-1 focus-visible:ring-ring aria-invalid:text-error"
            />
          </React.Fragment>
        ))}
        <div className="ml-1 border-l border-border pl-1">
          {[1, -1].map((dir) => (
            <Button
              type="button"
              key={dir}
              size="icon-sm"
              variant="ghost"
              className="flex h-4 w-6 text-foreground [&_svg]:size-3.5"
              aria-label={
                dir === 1
                  ? ts('Increase {unit}', { unit: labels[active]! })
                  : ts('Decrease {unit}', { unit: labels[active]! })
              }
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => step(active, dir)}
            >
              {dir === 1 ? <ChevronUp /> : <ChevronDown />}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Editor({
  value,
  to,
  onApply,
  utc = false,
  mode = 'datetime-local',
  min,
  max,
  showSeconds = true,
  onBack,
  empty,
  onClear,
}: Omit<DateTimeEditorProps, 'onApply'> & {
  to?: number;
  onApply: (value: number, end: number) => void;
}) {
  const { locale, ts } = useI18n();
  const range = to !== undefined;
  const read = (n: number) => readDate(n, utc, mode, showSeconds);
  const [fromDraft, setFrom] = useState(() => read(value));
  const [toDraft, setTo] = useState(() => read(to ?? value));
  const [editingEnd, setEditingEnd] = useState(false);
  const draft = editingEnd ? toDraft : fromDraft;
  const setDraft = editingEnd ? setTo : setFrom;
  const start = timestamp(fromDraft, utc, value);
  const end = range ? timestamp(toDraft, utc, to) : start;
  const now = Math.floor(Date.now() / 1000);
  const upper = max ?? (range ? now : undefined);
  const minDay = min === undefined ? -Infinity : read(min).day;
  const maxDay = upper === undefined ? Infinity : read(upper).day;
  const dateOnly = mode === 'date' || mode === 'month';
  if (dateOnly) {
    return (
      <div className="space-y-2 p-2 text-foreground tabular-nums">
        <CalendarPanel
          day={draft.day}
          empty={empty}
          months={mode === 'month'}
          minDay={minDay}
          maxDay={maxDay}
          today={read(now).day}
          onChange={(day) => {
            const time = timestamp({ ...draft, day }, utc, value);
            if (Number.isFinite(time)) onApply(time, time);
          }}
        />
        {onClear && (
          <div className="border-t border-border pt-1">
            <Button
              type="button"
              data-date-clear
              variant="ghost"
              size="xs"
              onClick={onClear}
            >
              {ts('Clear selection')}
            </Button>
          </div>
        )}
      </div>
    );
  }
  const invalid =
    (min !== undefined && start < min) || (upper !== undefined && end > upper);
  const error =
    !Number.isFinite(start) || !Number.isFinite(end)
      ? ts('Enter a valid time.')
      : range && (start >= end || invalid)
        ? ts('Choose an earlier start and an end no later than now.')
        : invalid
          ? ts('Choose an available date or time.')
          : null;
  const apply = () => {
    if (!error) onApply(start, end);
  };
  const dateLabel = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'UTC',
  });
  const back = onBack && (
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      onClick={onBack}
      aria-label={ts('Back')}
    >
      <ChevronLeft />
    </Button>
  );
  const labels = [ts('Range start'), ts('Range end')];
  return (
    <div className="w-full space-y-2 p-2.5 text-foreground tabular-nums">
      {range && (
        <>
          <div className="flex items-center gap-2 text-sm font-semibold">
            {back || (
              <Calendar className="size-4 text-muted-foreground" aria-hidden />
            )}
            {ts('Custom range')}
            <span className="ml-auto text-[11px] font-normal text-muted-foreground">
              {ts('Local time')}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {[fromDraft, toDraft].map((p, i) => {
              const selected = editingEnd === (i === 1);
              return (
                <button
                  key={i}
                  type="button"
                  aria-pressed={selected}
                  className={cn(
                    'cursor-pointer rounded-md border border-input px-2 py-1.5 text-left text-xs leading-snug outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring',
                    selected && 'border-foreground bg-muted'
                  )}
                  onClick={() => setEditingEnd(i === 1)}
                >
                  <span className="block text-muted-foreground">
                    {labels[i]}
                  </span>
                  {dateLabel.format(p.day)}
                  <span className="block text-base font-semibold leading-tight">
                    {p.clock
                      .map((v) => (v ? v.padStart(2, '0') : '--'))
                      .join(':')}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
      {mode !== 'time' && (
        <CalendarPanel
          key={String(editingEnd)}
          day={draft.day}
          other={range ? (editingEnd ? fromDraft : toDraft).day : undefined}
          months={false}
          minDay={minDay}
          maxDay={maxDay}
          today={read(now).day}
          onChange={(day) => setDraft({ ...draft, day })}
        />
      )}
      <div className={cn(mode !== 'time' && 'border-t border-border pt-2')}>
        <TimeFields
          label={range ? labels[editingEnd ? 1 : 0]! : ts('Time')}
          clock={draft.clock}
          showSeconds={showSeconds}
          onChange={(clock) => setDraft({ ...draft, clock })}
          onApply={apply}
        />
      </div>
      <div className="flex items-center gap-3 border-t border-border pt-2">
        {!range && back}
        <span
          aria-live="polite"
          className={cn('text-xs text-muted-foreground', error && 'text-error')}
        >
          {error ?? (range ? duration(end - start) : null)}
        </span>
        <Button
          type="button"
          size="sm"
          variant="primary"
          disabled={!!error}
          onClick={apply}
          className="ml-auto"
        >
          {ts('Apply')}
        </Button>
      </div>
    </div>
  );
}

export function DateTimeEditor(props: DateTimeEditorProps) {
  return (
    <Editor
      key={[props.value, props.mode, props.utc, props.showSeconds].join('/')}
      {...props}
      onApply={(value) => props.onApply(value)}
    />
  );
}

export function DateTimeRangeEditor({
  from,
  ...props
}: DateTimeRangeEditorProps) {
  return <Editor key={[from, props.to].join('/')} value={from} {...props} />;
}
