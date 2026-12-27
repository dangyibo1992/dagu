// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/I18nProvider';
import { cn } from '@/lib/utils';

/** The two log viewers search only their own loaded lines, in display order. */
export function LogSearch({
  value,
  active = !!value.trim(),
  count,
  position,
  onFocus,
  onChange,
  onClear = () => onChange(''),
  onNavigate,
}: {
  value: string;
  active?: boolean;
  count: number;
  /** Zero-based position in the matching lines. */
  position: number;
  onFocus: () => void;
  onChange: (value: string) => void;
  onClear?: () => void;
  onNavigate: (direction: 1 | -1) => void;
}) {
  const { ts } = useI18n();
  return (
    <div
      className={cn(
        'flex min-w-0 flex-1 basis-44 items-center gap-1 rounded-md border border-input bg-card px-1 shadow-sm focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20',
        active && 'basis-64',
        '@max-[54rem]/logbar:order-last @max-[54rem]/logbar:basis-[68%] @max-[25rem]/logbar:basis-full'
      )}
    >
      <Search
        className="ml-1 size-3.5 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        type="text"
        aria-label={ts('Search in loaded lines...')}
        placeholder={ts('Search in loaded lines...')}
        value={value}
        onFocus={onFocus}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            event.stopPropagation();
            onNavigate(event.shiftKey ? -1 : 1);
          } else if (event.key === 'Escape' && (active || value)) {
            event.preventDefault();
            event.stopPropagation();
            onClear();
          }
        }}
        className="h-7 min-w-0 flex-1 border-0 bg-transparent px-1 text-xs shadow-none focus-visible:ring-0"
      />
      {active && (
        <>
          <span
            role="status"
            className="whitespace-nowrap text-xs tabular-nums text-muted-foreground"
          >
            {count === 0 ? ts('No matches') : `${position + 1}/${count}`}
          </span>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="size-6"
            aria-label={ts('Previous match (Shift+Enter)')}
            onClick={() => onNavigate(-1)}
            disabled={count === 0}
            title={ts('Previous match (Shift+Enter)')}
          >
            <ChevronUp aria-hidden />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="size-6"
            aria-label={ts('Next match (Enter)')}
            onClick={() => onNavigate(1)}
            disabled={count === 0}
            title={ts('Next match (Enter)')}
          >
            <ChevronDown aria-hidden />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="size-6"
            aria-label={ts('Clear search (Esc)')}
            onClick={onClear}
            title={ts('Clear search (Esc)')}
          >
            <X aria-hidden />
          </Button>
        </>
      )}
    </div>
  );
}
