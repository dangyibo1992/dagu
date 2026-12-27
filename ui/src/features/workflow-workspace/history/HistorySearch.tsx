// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';

export function HistorySearch({
  label,
  query,
  onChange,
  onEnter,
}: {
  label: string;
  query: string;
  onChange(query: string): void;
  onEnter(): void;
}) {
  return (
    <div className="relative min-w-0 flex-1 basis-36 max-w-64">
      <Search
        aria-hidden
        className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="search"
        data-testid="ww-history-search"
        aria-label={label}
        placeholder={label}
        className="h-7 w-full pl-7 text-xs shadow-none placeholder:truncate"
        value={query}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape' && query) {
            event.preventDefault();
            event.stopPropagation();
            onChange('');
          } else if (event.key === 'Enter' && query.trim()) {
            event.preventDefault();
            onEnter();
          }
        }}
      />
    </div>
  );
}
