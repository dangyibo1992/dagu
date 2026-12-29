// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { useRef, useState, type ComponentProps } from 'react';
import { useI18n } from '@/i18n/I18nProvider';
import { cn } from '@/lib/utils';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
} from './select';

export interface FieldOption {
  value: string | number;
  label: string;
  group?: string;
  disabled?: boolean;
  title?: string;
}

type FieldSelectProps = Omit<
  ComponentProps<typeof SelectTrigger>,
  'value' | 'onChange' | 'children'
> & {
  value: string | number;
  options: readonly FieldOption[];
  onValueChange: (value: string) => void;
  required?: boolean;
  placeholder?: string;
  /** Label for the closed control when the menu uses shorter option text. */
  displayValue?: string;
};

export function FieldSelect({
  value,
  onValueChange,
  options,
  required,
  disabled,
  className,
  placeholder,
  displayValue,
  ...trigger
}: FieldSelectProps) {
  const { ts } = useI18n();
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const typing = useRef(false);
  const key = String(value);
  const selected = options.find((option) => String(option.value) === key);
  const filter = query.trim().toLowerCase();
  const groups = new Map<string, FieldOption[]>();
  for (const option of options) {
    const group = option.group ?? '';
    if (
      filter &&
      ![option.label, group, String(option.value)].some((text) =>
        text.toLowerCase().includes(filter)
      )
    )
      continue;
    const items = groups.get(group);
    if (items) items.push(option);
    else groups.set(group, [option]);
  }

  // Radix reserves the empty string for clearing. Keep an explicit empty
  // option selectable without exposing an internal token to the caller.
  return (
    <Select
      value={':' + key}
      onValueChange={(next) => {
        // A form can emit a synthetic empty change as async options refresh.
        if (next.startsWith(':')) onValueChange(next.slice(1));
      }}
      disabled={disabled || !options.length}
      onOpenChange={(open) => {
        if (!open) {
          typing.current = false;
          setQuery('');
        }
      }}
    >
      <SelectTrigger
        {...trigger}
        aria-required={required}
        data-value={key}
        className={cn('h-7 min-w-0 px-2 py-0 text-xs shadow-none', className)}
      >
        <span className="truncate">
          {displayValue ?? selected?.label ?? placeholder ?? '—'}
        </span>
      </SelectTrigger>
      {/* The explicit empty option has a nonempty Radix value. Mirror its
          actual required state for browser form validation. */}
      {required && !disabled && (
        <input
          className="sr-only"
          aria-hidden
          tabIndex={-1}
          required
          key={selected ? key : ''}
          defaultValue={selected ? key : ''}
          onInvalid={(event) => {
            event.preventDefault();
            (
              event.currentTarget.previousElementSibling as HTMLElement
            )?.focus();
          }}
        />
      )}
      <SelectContent
        className="max-h-[min(20rem,var(--radix-select-content-available-height))] max-w-[calc(100vw-1rem)]"
        collisionPadding={8}
        // Radix focuses the selected item or the list when options change.
        // Keep text entry uninterrupted until the user navigates to an item.
        onFocusCapture={() => {
          if (typing.current) search.current?.focus();
        }}
        onPointerMoveCapture={() => {
          typing.current = false;
        }}
        onKeyDown={(event) => {
          if (
            !search.current ||
            event.ctrlKey ||
            event.metaKey ||
            event.altKey ||
            event.key.length !== 1 ||
            event.key === ' '
          )
            return;
          event.preventDefault();
          typing.current = true;
          search.current.focus();
          setQuery(event.key);
        }}
        header={
          options.length >= 10 && (
            <input
              ref={search}
              type="search"
              aria-label={ts('Search...')}
              placeholder={ts('Search...')}
              className="mx-1 my-1 h-7 min-w-40 rounded-sm border border-input bg-background px-2 text-xs outline-none focus:border-ring"
              value={query}
              onChange={(event) => {
                typing.current = true;
                setQuery(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape' || event.key === 'Tab') return;
                event.stopPropagation();
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'ArrowDown' || event.key === 'Enter') {
                  event.preventDefault();
                  typing.current = false;
                  event.currentTarget
                    .closest('[role=listbox]')
                    ?.querySelector<HTMLElement>(
                      '[role=option]:not([data-disabled])'
                    )
                    ?.focus();
                }
              }}
            />
          )
        }
      >
        {Array.from(groups, ([group, items]) => (
          <SelectGroup key={group}>
            {group && <SelectLabel>{group}</SelectLabel>}
            {items.map((option) => (
              <SelectItem
                key={option.value}
                value={':' + option.value}
                textValue={option.label}
                data-value={option.value}
                title={option.title}
                disabled={option.disabled}
                className="py-1.5 pl-2 text-xs wrap-anywhere [&_svg]:text-foreground"
              >
                {option.label}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
        {!groups.size && (
          <div role="status" className="p-2 text-xs text-muted-foreground">
            {ts('No matches')}
          </div>
        )}
      </SelectContent>
    </Select>
  );
}
