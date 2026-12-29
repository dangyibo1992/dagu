// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { HTMLAttributes, KeyboardEvent } from 'react';
import { useI18n } from '@/i18n/I18nProvider';
import { cn } from '@/lib/utils';
import { DateTimeField } from './date-time-field';

interface DateRangePickerProps extends HTMLAttributes<HTMLDivElement> {
  fromDate: string | undefined;
  toDate: string | undefined;
  onFromDateChange: (date: string) => void;
  onToDateChange: (date: string) => void;
  fromLabel?: string;
  toLabel?: string;
  onEnterPress?: () => void;
}

export function DateRangePicker({
  fromDate,
  toDate,
  fromLabel,
  toLabel,
  onFromDateChange,
  onToDateChange,
  onEnterPress,
  className,
  ...props
}: DateRangePickerProps) {
  const { ts } = useI18n();
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    event.stopPropagation();
    onEnterPress?.();
  };
  const field = {
    onKeyDown,
    showSeconds: true,
    wrapperClassName: 'w-[206px] max-w-full',
    className:
      'h-9 border-0 bg-transparent py-0.5 pl-2 font-mono text-sm shadow-none focus-visible:ring-0',
  };
  return (
    <div
      className={cn(
        'relative flex items-center rounded-md border border-input bg-card shadow-sm',
        'hover:border-border-strong focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20',
        className
      )}
      {...props}
    >
      <div className="flex min-w-0 flex-col sm:flex-row">
        <DateTimeField
          {...field}
          id="fromDate"
          aria-label={fromLabel ?? ts('From')}
          value={fromDate}
          onChange={onFromDateChange}
        />
        <span
          aria-hidden="true"
          className="hidden items-center px-1 text-muted-foreground sm:flex"
        >
          →
        </span>
        <DateTimeField
          {...field}
          id="toDate"
          align="end"
          aria-label={toLabel ?? ts('To')}
          value={toDate}
          onChange={onToDateChange}
        />
      </div>
    </div>
  );
}
