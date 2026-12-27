// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Search, X } from 'lucide-react';
import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type Ref,
} from 'react';
import { useI18n } from '@/i18n/I18nProvider';
import { cn } from '@/lib/utils';
import type { ReferenceCandidate } from '../contracts';
import {
  filterReferenceCandidates,
  REFERENCE_GROUP_LABELS,
  REFERENCE_GROUP_ORDER,
  SHELL_RISK_LABEL,
  SHELL_RISK_NOTE,
} from './candidates';

export interface ReferencePickerHandle {
  /** Handle ArrowDown, ArrowUp, Enter or Escape. Returns true when the picker used the key. */
  handleKey(key: string): boolean;
}

export interface ReferencePickerProps {
  /** Id of the listbox element. Option ids derive from it. */
  id: string;
  candidates: ReferenceCandidate[];
  /** Show a search box and focus it. The box then sets the filter and `query` is ignored. */
  showSearch?: boolean;
  /** Filter text from the host, for use without a search box. */
  query?: string;
  /** No option is active until an arrow key moves to one: Enter stays with the host. */
  idle?: boolean;
  /** What to say when the host has no candidates. */
  emptyMessage?: string;
  /** The side of the wrapper that the panel lines up with. */
  align?: 'start' | 'end';
  onPick(candidate: ReferenceCandidate): void;
  onClose(): void;
  /** Id of the active option, or undefined when the list is empty. */
  onActiveChange?(optionId: string | undefined): void;
  ref?: Ref<ReferencePickerHandle>;
}

/** Candidates in display order: grouped by REFERENCE_GROUP_ORDER, input order inside a group. */
function orderCandidates(
  candidates: ReferenceCandidate[]
): ReferenceCandidate[] {
  return REFERENCE_GROUP_ORDER.flatMap((group) =>
    candidates.filter((c) => c.group === group)
  );
}

/**
 * Panel that lists reference candidates grouped by source.
 * The parent places it: the panel is absolute, below its relative wrapper.
 */
export function ReferencePicker({
  id,
  candidates,
  showSearch,
  query,
  idle = false,
  emptyMessage,
  align = 'start',
  onPick,
  onClose,
  onActiveChange,
  ref,
}: ReferencePickerProps): ReactElement {
  const { ts, locale } = useI18n();
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const startIndex = idle ? -1 : 0;
  const [activeIndex, setActiveIndex] = useState(startIndex);
  const [search, setSearch] = useState('');

  const filter = showSearch ? search : (query ?? '');
  const items = useMemo(
    () =>
      orderCandidates(
        filterReferenceCandidates(
          candidates,
          filter,
          // Typed references must continue to match the actual names.
          showSearch ? (group) => ts(REFERENCE_GROUP_LABELS[group]) : undefined
        )
      ),
    [candidates, filter, showSearch, ts]
  );
  const active =
    items.length === 0 ? -1 : Math.min(activeIndex, items.length - 1);
  const optionId = (index: number) => `${id}-opt-${index}`;
  const activeId = active >= 0 ? optionId(active) : undefined;
  const numbers = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const count = numbers.format(items.length);
  const total = numbers.format(candidates.length);

  // Start over each time the filter changes the list.
  const listKey = items.map((c) => c.token).join('\n');
  useEffect(() => {
    setActiveIndex(startIndex);
  }, [listKey, startIndex]);

  useEffect(() => {
    if (showSearch) searchRef.current?.focus();
  }, [showSearch]);

  useEffect(() => {
    onActiveChange?.(activeId);
  }, [activeId, onActiveChange]);

  // A panel that opens near the end of a form moves the form just enough.
  useEffect(() => {
    panelRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  useEffect(() => {
    if (active < 0) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [active, listKey]);

  const handleKey = (key: string): boolean => {
    const count = items.length;
    switch (key) {
      case 'ArrowDown':
        if (count > 0) setActiveIndex((active + 1) % count);
        return count > 0;
      case 'ArrowUp':
        if (count > 0) setActiveIndex(active > 0 ? active - 1 : count - 1);
        return count > 0;
      case 'Enter':
        if (!items[active]) return false;
        onPick(items[active]);
        return true;
      case 'Escape':
        onClose();
        return true;
      default:
        return false;
    }
  };
  useImperativeHandle(ref, () => ({ handleKey }));

  return (
    <div
      ref={panelRef}
      className={cn(
        'absolute top-full z-50 mt-1 w-full overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-md',
        align === 'end'
          ? 'right-0 min-w-[min(19rem,calc(100vw-6rem))]'
          : 'left-0 min-w-56'
      )}
      // Keep the focus where it is: a click inside must not blur the input.
      onMouseDown={(e) => {
        if (e.target !== searchRef.current) e.preventDefault();
      }}
    >
      {showSearch ? (
        <div className="flex items-center gap-2 border-b px-2.5 focus-within:bg-muted/40">
          <Search
            className="size-3.5 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <input
            ref={searchRef}
            type="text"
            value={search}
            placeholder={ts('Search references')}
            aria-label={ts('Search references')}
            aria-controls={id}
            aria-activedescendant={activeId}
            aria-autocomplete="list"
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              // Let the IME confirm its own candidate before handling Enter.
              if (e.nativeEvent.isComposing) {
                e.stopPropagation();
                return;
              }
              if (handleKey(e.key) || e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
              }
            }}
            className="h-9 min-w-0 flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none"
          />
          {search && (
            <button
              type="button"
              aria-label={ts('Clear reference search')}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  onClose();
                }
              }}
              onClick={() => {
                setSearch('');
                searchRef.current?.focus();
              }}
              className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          )}
          <span
            aria-live="polite"
            aria-atomic="true"
            className="text-[11px] tabular-nums text-muted-foreground"
          >
            <span className="sr-only">
              {ts('Matching references: {count} of {total}', { count, total })}
            </span>
            <span aria-hidden>
              {count} / {total}
            </span>
          </span>
        </div>
      ) : null}
      <div
        ref={listRef}
        id={id}
        role="listbox"
        aria-label={ts('References')}
        className={cn(
          'max-h-[min(16rem,42dvh)] overflow-y-auto overscroll-contain p-1',
          items.length === 0 && 'hidden'
        )}
      >
        {REFERENCE_GROUP_ORDER.map((group) => {
          const first = items.findIndex((c) => c.group === group);
          if (first < 0) return null;
          const headerId = `${id}-group-${group}`;
          return (
            <div key={group} role="group" aria-labelledby={headerId}>
              <div
                id={headerId}
                className="px-2 py-1 text-[11px] font-semibold text-muted-foreground"
              >
                {ts(REFERENCE_GROUP_LABELS[group])}
              </div>
              {items.map((c, index) =>
                c.group !== group ? null : (
                  <div
                    key={`${c.token}-${index}`}
                    id={optionId(index)}
                    data-index={index}
                    role="option"
                    aria-selected={index === active}
                    onClick={() => onPick(c)}
                    onMouseMove={() => setActiveIndex(index)}
                    className={cn(
                      'cursor-pointer rounded-md border-l-2 px-2 py-1.5 text-xs',
                      index === active
                        ? 'border-foreground bg-muted text-foreground'
                        : 'border-transparent'
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="min-w-0 font-medium [overflow-wrap:anywhere]">
                        {c.label}
                      </span>
                      {c.detail ? (
                        <span className="truncate text-muted-foreground">
                          {c.detail}
                        </span>
                      ) : null}
                      {c.shellRisk ? (
                        <span className="ml-auto shrink-0 rounded-sm bg-warning/10 px-1 text-[10px] font-medium text-warning">
                          {ts(SHELL_RISK_LABEL)}
                        </span>
                      ) : c.publish || c.known === 'runtime' ? (
                        <span className="ml-auto rounded border bg-popover px-1 text-[10px] text-muted-foreground">
                          {ts(
                            c.publish
                              ? 'Published when chosen'
                              : 'Known after run'
                          )}
                        </span>
                      ) : null}
                    </div>
                    <div className="font-mono text-[11px] text-muted-foreground [overflow-wrap:anywhere]">
                      {c.token}
                    </div>
                    {c.shellRisk ? (
                      <div className="text-[10px] text-warning">
                        {ts(SHELL_RISK_NOTE)}
                      </div>
                    ) : null}
                  </div>
                )
              )}
            </div>
          );
        })}
      </div>
      {items.length === 0 ? (
        <div role="status" className="px-2 py-2 text-xs text-muted-foreground">
          {candidates.length > 0
            ? ts('No matching references')
            : (emptyMessage ?? ts('No references available'))}
        </div>
      ) : null}
      {showSearch && items.length > 0 && (
        <div className="border-t bg-muted/30 px-2.5 py-1.5 text-[11px] text-muted-foreground">
          {ts('↑↓ Navigate · Enter Insert · Esc Close')}
        </div>
      )}
    </div>
  );
}
