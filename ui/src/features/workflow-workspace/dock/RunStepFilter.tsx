// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { AlertTriangle, ListFilter, Search, X } from 'lucide-react';
import { useRef } from 'react';
import { NodeStatus } from '@/api/v1/schema';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/I18nProvider';
import { nodeStatusText } from '@/lib/status-utils';
import { cn, FOCUS_RING } from '@/lib/utils';
import type { ApiNode } from '../contracts';
import type { RunHandler } from '../data';

export type StepStatusFilter = 'all' | 'problems' | NodeStatus;

const problems = new Set([
  NodeStatus.Failed,
  NodeStatus.Aborted,
  NodeStatus.Rejected,
  NodeStatus.PartialSuccess,
]);

// Counts reflect the name search before applying the status filter. A step
// can move between statuses while the user reads a running workflow.
export function filterRunSteps(
  nodes: readonly ApiNode[],
  handlers: readonly RunHandler[],
  query: string,
  status: StepStatusFilter
) {
  const term = query.trim().toLowerCase();
  const counts = new Map<StepStatusFilter, number>([
    ['all', 0],
    ['problems', 0],
  ]);
  const count = (key: StepStatusFilter) =>
    counts.set(key, (counts.get(key) ?? 0) + 1);
  function matches(node: ApiNode, event?: string) {
    if (
      term &&
      !node.step.name.toLowerCase().includes(term) &&
      !event?.toLowerCase().includes(term)
    ) {
      return false;
    }
    count('all');
    count(node.status);
    const problem = problems.has(node.status);
    if (problem) count('problems');
    return (
      status === 'all' ||
      status === node.status ||
      (status === 'problems' && problem)
    );
  }
  const steps = nodes.filter((node) => matches(node));
  const events = handlers.filter(({ node, event }) => matches(node, event));
  if (!counts.has(status)) counts.set(status, 0);
  return { nodes: steps, handlers: events, counts };
}

interface Props {
  query: string;
  status: StepStatusFilter;
  onQuery(value: string): void;
  onStatus(status: StepStatusFilter): void;
  onOpenFirst(): void;
  counts: ReadonlyMap<StepStatusFilter, number>;
  matches: number;
}

export function RunStepFilter({
  query,
  status,
  onQuery,
  onStatus,
  onOpenFirst,
  counts,
  matches,
}: Props) {
  const { ts } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const filtering = query !== '' || status !== 'all';
  const problemCount = counts.get('problems') ?? 0;
  const problemLabel = ts('Problem steps ({count})', { count: problemCount });
  const label = (key: StepStatusFilter) =>
    key === 'all'
      ? ts('All Statuses')
      : key === 'problems'
        ? ts('Problems')
        : ts(nodeStatusText(key));
  const clear = () => {
    onQuery('');
    onStatus('all');
    input.current?.focus();
  };
  const controls = cn(
    'inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-md border border-border px-1.5 text-xs text-muted-foreground hover:bg-muted',
    FOCUS_RING
  );
  return (
    <div className="@container/stepnav shrink-0 border-b border-border px-2 py-1.5">
      <div className="flex items-center gap-1">
        <div className="relative min-w-0 flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-2 top-1/2 hidden size-3.5 -translate-y-1/2 text-muted-foreground @[12rem]/stepnav:block"
          />
          <Input
            ref={input}
            type="search"
            aria-label={ts('Search run steps')}
            placeholder={ts('Find a step')}
            className="h-7 px-1.5 text-xs shadow-none placeholder:truncate @[12rem]/stepnav:pl-7"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Escape' && filtering) {
                event.preventDefault();
                event.stopPropagation();
                clear();
              } else if (event.key === 'Enter' && matches) {
                event.preventDefault();
                onOpenFirst();
              }
            }}
          />
        </div>
        {(problemCount > 0 || status === 'problems') && (
          <button
            type="button"
            data-testid="run-step-problems"
            title={problemLabel}
            aria-label={problemLabel}
            aria-pressed={status === 'problems'}
            onClick={() => onStatus(status === 'problems' ? 'all' : 'problems')}
            className={cn(
              controls,
              'tabular-nums aria-pressed:bg-foreground aria-pressed:text-background'
            )}
          >
            <AlertTriangle aria-hidden className="size-3.5" />
            {problemCount}
          </button>
        )}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              data-testid="run-step-status"
              title={ts('Filter steps by status')}
              aria-label={ts('Filter steps by status')}
              className={cn(
                controls,
                typeof status === 'number' &&
                  'bg-foreground text-background hover:bg-foreground'
              )}
            >
              <ListFilter aria-hidden className="size-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-44 overflow-y-auto"
          >
            <DropdownMenuRadioGroup
              value={String(status)}
              onValueChange={(value) =>
                onStatus(
                  value === 'all' || value === 'problems'
                    ? value
                    : Number(value)
                )
              }
            >
              {Array.from(counts, ([key, count]) => (
                <DropdownMenuRadioItem
                  key={key}
                  value={String(key)}
                  className="gap-3 text-xs"
                >
                  {label(key)}
                  <span className="ml-auto tabular-nums text-muted-foreground">
                    {count}
                  </span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {filtering && (
        <div className="mt-1 flex items-center gap-1 text-xs">
          <span className="min-w-0 flex-1 truncate" title={label(status)}>
            {label(status)}
          </span>
          <span
            aria-live="polite"
            className="tabular-nums text-muted-foreground"
          >
            {matches}
          </span>
          <button
            type="button"
            onClick={clear}
            title={ts('Clear all filters')}
            aria-label={ts('Clear all filters')}
            className={cn(
              'grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted',
              FOCUS_RING
            )}
          >
            <X aria-hidden className="size-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
