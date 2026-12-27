// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { FilterX, Search, X } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { LabelCombobox } from '@/components/ui/label-combobox';
import { Switch } from '@/components/ui/switch';
import { useI18n } from '@/i18n/I18nProvider';

type Props = {
  viewSelector: ReactNode;
  displayOptions?: ReactNode;
  searchText: string;
  onSearch: (value: string) => void;
  labels: string[];
  availableLabels: string[];
  onLabelsChange: (labels: string[]) => void;
  activeOnly: boolean;
  onActiveOnlyChange: (active: boolean) => void;
  grouped: boolean;
  onGroupChange: (grouped: boolean) => void;
  onClear: () => void;
};

function buildGrepSearchUrl(searchText: string): string {
  const query = searchText.trim();
  return query
    ? `/search?${new URLSearchParams({ q: query, scope: 'dags' })}`
    : '/search';
}

export function DAGListToolbar({
  viewSelector,
  displayOptions,
  searchText,
  onSearch,
  labels,
  availableLabels,
  onLabelsChange,
  activeOnly,
  onActiveOnlyChange,
  grouped,
  onGroupChange,
  onClear,
}: Props) {
  const { ts } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const filtered = searchText || labels.length > 0 || activeOnly;
  const toggleClass =
    'flex h-9 cursor-pointer items-center gap-2 whitespace-nowrap text-sm text-foreground';
  const clearSearch = () => {
    onSearch('');
    input.current?.focus();
  };

  return (
    <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
      <div className="flex min-w-0 flex-[2_1_29rem] flex-wrap gap-2">
        <div className="min-w-0 flex-[1_1_10rem]">{viewSelector}</div>
        <div className="relative flex min-w-0 flex-[2_1_18rem] items-center">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 size-4 text-muted-foreground"
          />
          <Input
            ref={input}
            type="text"
            aria-label={ts('Filter by workflow name')}
            placeholder={ts('Filter by workflow name...')}
            value={searchText}
            onChange={(event) => onSearch(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === 'Escape' &&
                searchText &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                event.stopPropagation();
                clearSearch();
              }
            }}
            className={searchText ? 'pl-9 pr-24' : 'pl-9 pr-16'}
          />
          <div className="absolute right-1.5 flex items-center gap-1">
            {searchText && (
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={ts('Clear search (Esc)')}
                title={ts('Clear search (Esc)')}
                onClick={clearSearch}
              >
                <X aria-hidden />
              </Button>
            )}
            <Link
              to={buildGrepSearchUrl(searchText)}
              className="rounded border border-border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              {ts('Grep')}
            </Link>
          </div>
        </div>
      </div>
      <div className="flex min-w-0 flex-[1_1_29rem] flex-wrap items-start gap-x-4 gap-y-2">
        <LabelCombobox
          selectedLabels={labels}
          onLabelsChange={onLabelsChange}
          availableLabels={availableLabels}
          placeholder={ts('Filter by labels...')}
          className="min-w-0 flex-[1_1_10rem] [&_[data-slot=badge]]:max-w-full [&_[data-slot=badge]>span]:truncate"
        />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <label className={toggleClass}>
            {ts('Active only')}
            <Switch
              checked={activeOnly}
              onCheckedChange={onActiveOnlyChange}
              aria-label={ts('Active only')}
              className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            />
          </label>
          <label className={toggleClass}>
            {ts('Group')}
            <Switch
              checked={grouped}
              onCheckedChange={onGroupChange}
              aria-label={ts('Gather the workflows by group')}
              className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            />
          </label>
          <div className="flex items-center gap-1">
            {filtered && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={ts('Clear all filters')}
                title={ts('Clear all filters')}
                onClick={() => {
                  onClear();
                  input.current?.focus();
                }}
              >
                <FilterX aria-hidden />
              </Button>
            )}
            {displayOptions}
          </div>
        </div>
      </div>
    </div>
  );
}
