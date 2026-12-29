// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Calendar, Clock } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { useI18n } from '@/i18n/I18nProvider';
import dayjs from '@/lib/dayjs';
import { cn } from '@/lib/utils';
import { DateTimeEditor, pickerWidth } from './date-time-range-editor';
import * as Popover from '@radix-ui/react-popover';
import { Input } from './input';

const formats = {
  date: 'YYYY-MM-DD',
  month: 'YYYY-MM',
  time: 'HH:mm',
  'datetime-local': 'YYYY-MM-DDTHH:mm',
};
type Mode = keyof typeof formats;

interface FieldProps
  extends Pick<
    ComponentProps<'input'>,
    | 'aria-label'
    | 'aria-describedby'
    | 'autoFocus'
    | 'name'
    | 'onBlur'
    | 'onFocus'
    | 'readOnly'
    | 'aria-invalid'
    | 'id'
    | 'className'
    | 'onKeyDown'
    | 'required'
    | 'disabled'
  > {
  mode?: Mode;
  placeholder?: string;
  align?: 'start' | 'end';
  value?: string;
  onChange(value: string): void;
  showSeconds?: boolean;
  min?: string;
  max?: string;
  wrapperClassName?: string;
  /** The timeline shows its own error for a reversed pair while editing. */
  allowReversedRange?: boolean;
}

// Keep the string in the caller's wall clock. Encoding its components as UTC
// avoids shifting a scheduled fire time in another zone through a local DST gap.
function parse(value: string | undefined, format: string) {
  if (!value) return undefined;
  const parsed = dayjs.utc(value, format, true);
  return parsed.isValid() ? parsed.unix() : undefined;
}

export function DateTimeField({
  value = '',
  onChange,
  mode = 'datetime-local',
  min,
  max,
  showSeconds = false,
  className,
  placeholder: hint,
  align = 'start',
  wrapperClassName,
  onKeyDown,
  onBlur,
  allowReversedRange,
  ...inputProps
}: FieldProps) {
  const { ts } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const viaKeyboard = useRef(false);
  const dateOnly = mode === 'date' || mode === 'month';
  const cursor = useRef<number | null>(null);
  const [initial, setInitial] = useState(0);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string>();
  const format = formats[mode] + (showSeconds ? ':ss' : '');
  const full =
    showSeconds && value.length === formats[mode].length
      ? value + ':00'
      : value;
  const display = showSeconds ? full.replace('T', ' ') : full;
  const placeholder = ts('YYYY-MM-DD HH:mm:ss').slice(
    mode === 'time' ? 11 : 0,
    (mode === 'time' ? 11 : 0) + format.length
  );
  const label =
    mode === 'time' ? ts('Open time picker') : ts('Open date picker');
  const Icon = mode === 'time' ? Clock : Calendar;
  const lower = parse(min, format);
  const upper = parse(max, format);
  const current = parse(full, format);
  const inRange = (n: number) =>
    (lower === undefined || n >= lower) && (upper === undefined || n <= upper);

  const toggle = (open: boolean) => {
    // Keep the picker stable when an empty parent field refreshes while open.
    setOpen(open);
    if (!open) return;
    const now = dayjs().utc(true).unix();
    const fallback = Math.max(
      lower ?? -Infinity,
      Math.min(upper ?? Infinity, now)
    );
    setInitial(current ?? fallback);
  };

  useLayoutEffect(() => {
    // A partial edit must never submit the previous valid expiry in a form.
    input.current?.setCustomValidity(draft ? placeholder : '');
  }, [draft, placeholder]);

  useLayoutEffect(() => {
    setDraft(undefined);
    if (cursor.current !== null) {
      input.current?.setSelectionRange(cursor.current, cursor.current);
      cursor.current = null;
    }
  }, [mode, value]);

  const apply = (seconds: number) => {
    const formatted = dayjs.unix(seconds).utc().format(format);
    setDraft(undefined);
    onChange(
      mode === 'datetime-local' && showSeconds && formatted.endsWith(':00')
        ? formatted.slice(0, -3)
        : formatted
    );
  };

  return (
    <Popover.Root open={open} onOpenChange={toggle}>
      <Popover.Anchor asChild>
        <span
          className={cn(
            'relative inline-flex w-full min-w-0 items-center',
            wrapperClassName
          )}
        >
          <Input
            {...inputProps}
            ref={input}
            type="text"
            autoComplete="off"
            spellCheck={false}
            aria-keyshortcuts="Alt+ArrowDown"
            aria-invalid={
              inputProps['aria-invalid'] || (inputProps.required && !!draft)
            }
            placeholder={hint ?? placeholder}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => {
              if (!inputProps.readOnly && !open) toggle(true);
            }}
            value={draft ?? display}
            className={cn(
              'tabular-nums',
              className,
              'pr-8',
              open && 'border-foreground ring-1 ring-foreground/30'
            )}
            onChange={(event) => {
              if (open) setOpen(false);
              const raw = event.target.value;
              const seconds = parse(raw.replace(' ', 'T'), format);
              if (!raw.trim()) {
                setDraft('');
                onChange('');
              } else if (
                seconds !== undefined &&
                (allowReversedRange || inRange(seconds))
              ) {
                cursor.current = event.target.selectionStart;
                apply(seconds);
              } else {
                setDraft(raw);
              }
            }}
            onBlur={(event) => {
              onBlur?.(event);
              cursor.current = null;
              if (!inputProps.required) setDraft(undefined);
            }}
            onKeyDown={(event) => {
              if (inputProps.readOnly) return;
              if (event.altKey && event.key === 'ArrowDown') {
                event.preventDefault();
                event.stopPropagation();
                if (open) {
                  panel.current
                    ?.querySelector<HTMLElement>('[tabindex="0"], input')
                    ?.focus();
                } else {
                  viaKeyboard.current = true;
                  toggle(true);
                }
                return;
              }
              if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                event.preventDefault();
                event.stopPropagation();
                if (open) setOpen(false);
                const pos = event.currentTarget.selectionStart ?? 0;
                const index = mode === 'time' ? pos + 11 : pos;
                const unit =
                  index <= 4
                    ? 'year'
                    : index <= 7
                      ? 'month'
                      : index <= 10
                        ? 'day'
                        : index <= 13
                          ? 'hour'
                          : index <= 16
                            ? 'minute'
                            : 'second';
                const base =
                  current === undefined
                    ? dayjs().utc(true)
                    : dayjs.unix(current).utc();
                const next = base
                  .add(event.key === 'ArrowUp' ? 1 : -1, unit)
                  .unix();
                if (inRange(next)) {
                  cursor.current = pos;
                  apply(next);
                }
                return;
              }
              if (draft && event.key === 'Enter') {
                event.preventDefault();
                return;
              }
              onKeyDown?.(event);
            }}
          />
          <Popover.Trigger asChild>
            <button
              type="button"
              aria-label={label}
              disabled={inputProps.disabled || inputProps.readOnly}
              className="absolute inset-y-0.5 right-0.5 grid w-7 place-items-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <Icon aria-hidden="true" className="size-3.5" />
            </button>
          </Popover.Trigger>
        </span>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          ref={panel}
          data-date-popover
          aria-label={label}
          align={align}
          sideOffset={5}
          collisionPadding={8}
          hideWhenDetached
          className={cn(
            'z-[80] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto rounded-lg border border-border bg-popover text-sm text-foreground shadow-lg outline-none',
            dateOnly ? 'w-[min(290px,calc(100vw-1rem))]' : pickerWidth,
            mode === 'time' && 'max-w-[282px]'
          )}
          onOpenAutoFocus={(event) => {
            // Leave text entry available on click. Alt+Down moves into the grid.
            if (
              viaKeyboard.current ||
              document.activeElement === input.current
            ) {
              event.preventDefault();
              if (viaKeyboard.current) {
                panel.current
                  ?.querySelector<HTMLElement>('[tabindex="0"], input')
                  ?.focus();
              }
            }
          }}
          onInteractOutside={(event) => {
            if (event.target === input.current) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            if (document.activeElement === input.current)
              event.preventDefault();
            if (
              viaKeyboard.current &&
              document.activeElement === document.body
            ) {
              event.preventDefault();
              input.current?.focus({ preventScroll: true });
            }
            viaKeyboard.current = false;
          }}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <DateTimeEditor
            mode={mode}
            showSeconds={showSeconds}
            utc
            min={lower}
            max={upper}
            value={initial}
            empty={!value}
            onClear={
              value && !inputProps.required
                ? () => {
                    setDraft(undefined);
                    onChange('');
                    setOpen(false);
                  }
                : undefined
            }
            onApply={(seconds) => {
              apply(seconds);
              setOpen(false);
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function PeriodField({
  period,
  value,
  onChange,
  className,
  onKeyDown,
}: Pick<FieldProps, 'value' | 'onChange' | 'className' | 'onKeyDown'> & {
  period: 'date' | 'month' | 'year';
}) {
  const { ts } = useI18n();
  return period === 'year' ? (
    <Input
      type="number"
      aria-label={ts('Year')}
      min="2000"
      max="2100"
      placeholder="YYYY"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      className={className}
    />
  ) : (
    <DateTimeField
      mode={period}
      aria-label={period === 'date' ? ts('Date') : ts('Month')}
      value={value}
      onChange={onChange}
      onKeyDown={onKeyDown}
      className={cn('px-2', className)}
      wrapperClassName="w-auto"
    />
  );
}
