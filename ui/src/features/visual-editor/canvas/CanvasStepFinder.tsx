// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Search } from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { StatusDot } from '@/components/ui/status-dot';
import { useI18n } from '@/i18n/I18nProvider';
import { nodeStatusText } from '@/lib/status-utils';
import { statusTone } from '@/lib/statusPalette';
import { cn, FOCUS_RING } from '@/lib/utils';
import type { CanvasNode, StepKey } from '../contracts';
import { canvasShortcut } from './useCanvasKeymap';

type Scope = 'all' | 'running' | 'error';
type Groups = Record<Scope, readonly CanvasNode[]>;
type Props = {
  nodes: readonly CanvasNode[];
  selected: StepKey | null;
  quick: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onJump: (key: StepKey) => void;
};

export function CanvasStepFinder({
  nodes,
  selected,
  quick,
  open,
  onOpenChange,
  onJump,
}: Props) {
  const { ts } = useI18n();
  const groups = useMemo<Groups>(() => {
    const running: CanvasNode[] = [];
    const error: CanvasNode[] = [];
    for (const step of nodes) {
      const tone = statusTone(step.run?.status);
      if (tone === 'running') running.push(step);
      if (tone === 'error') error.push(step);
    }
    return { all: nodes, running, error };
  }, [nodes]);

  const jump = (key: StepKey) => {
    onOpenChange(false);
    onJump(key);
  };
  return (
    <>
      <IconButton
        label={ts('Find a step')}
        icon={Search}
        shortcut={canvasShortcut('find')}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => onOpenChange(true)}
      />
      {quick &&
        (['error', 'running'] as const).map((scope) => {
          const steps = groups[scope];
          if (steps.length === 0) return null;
          const label = ts(
            scope === 'running'
              ? 'Go to next running step'
              : 'Go to next failed step'
          );
          return (
            <button
              key={scope}
              type="button"
              aria-label={label}
              title={label}
              className={cn(
                'flex h-7 items-center gap-1.5 rounded px-1.5 text-xs font-medium tabular-nums text-foreground hover:bg-muted',
                FOCUS_RING
              )}
              onClick={() => {
                const current = steps.findIndex(
                  (step) => step.key === selected
                );
                const next = steps[(current + 1) % steps.length];
                if (next) jump(next.key);
              }}
            >
              <span
                className={cn(
                  'size-2 rounded-full',
                  scope === 'error'
                    ? 'bg-[var(--graph-error)]'
                    : 'bg-[var(--graph-running)]'
                )}
                aria-hidden="true"
              />
              {steps.length}
            </button>
          );
        })}
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          layer="raised"
          aria-describedby={undefined}
          className="w-[min(28rem,calc(100vw-2rem))] gap-3 rounded-xl p-4"
        >
          <DialogTitle className="text-base">{ts('Find a step')}</DialogTitle>
          <Results groups={groups} onJump={jump} />
        </DialogContent>
      </Dialog>
    </>
  );
}

const rowHeight = 36;
// Only the visible portion of a large graph's result list needs DOM rows.
const windowSize = 24;

function Results({
  groups,
  onJump,
}: {
  groups: Groups;
  onJump: Props['onJump'];
}) {
  const { ts } = useI18n();
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const [cursor, setCursor] = useState(0);
  const [first, setFirst] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return groups[scope];
    return groups[scope].filter((step) =>
      [step.label, step.serverName, step.action ?? step.kind].some((value) =>
        value?.toLowerCase().includes(needle)
      )
    );
  }, [query, scope, groups]);
  const index = Math.min(cursor, matches.length - 1);
  const start = Math.min(first, Math.max(0, matches.length - windowSize));
  const visible = matches.slice(start, start + windowSize);
  const move = (next: number) => {
    setCursor(next);
    const box = list.current;
    if (!box) return;
    const top = next * rowHeight;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (top + rowHeight > box.scrollTop + box.clientHeight) {
      box.scrollTop = top + rowHeight - box.clientHeight;
    }
    setFirst(Math.max(0, Math.floor(box.scrollTop / rowHeight) - 2));
  };
  const labels = {
    all: ts('All'),
    running: ts('Running steps'),
    error: ts('Failed steps'),
  };
  return (
    <>
      <Input
        ref={field}
        type="search"
        role="combobox"
        aria-expanded
        aria-controls={listId}
        placeholder={ts('Step name or action')}
        aria-label={ts('Step name or action')}
        aria-activedescendant={
          index >= start && index < start + visible.length
            ? `${listId}-${index}`
            : undefined
        }
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          move(0);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || matches.length === 0) return;
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            move(
              (index + (event.key === 'ArrowUp' ? -1 : 1) + matches.length) %
                matches.length
            );
          } else if (event.key === 'Enter') {
            event.preventDefault();
            const chosen = matches[index];
            if (chosen) onJump(chosen.key);
          }
        }}
      />
      {(scope !== 'all' || groups.all.some((step) => step.run)) && (
        <div className="flex flex-wrap items-center gap-1 text-xs">
          {(['all', 'running', 'error'] as const).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={scope === key}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-2 py-1.5 text-muted-foreground hover:bg-muted',
                scope === key && 'bg-accent font-medium text-foreground',
                FOCUS_RING
              )}
              onClick={() => {
                setScope(key);
                move(0);
                field.current?.focus();
              }}
            >
              {labels[key]}{' '}
              <span className="tabular-nums">{groups[key].length}</span>
            </button>
          ))}
        </div>
      )}
      <div
        ref={list}
        role="listbox"
        id={listId}
        aria-label={ts('Steps')}
        className="max-h-[min(40dvh,18rem)] overflow-y-auto overscroll-contain"
        onScroll={(event) =>
          setFirst(
            Math.max(
              0,
              Math.floor(event.currentTarget.scrollTop / rowHeight) - 2
            )
          )
        }
      >
        <div
          style={{
            height: rowHeight * matches.length,
            paddingTop: rowHeight * start,
          }}
        >
          {visible.map((step, i) => {
            const position = i + start;
            return (
              <button
                type="button"
                role="option"
                id={`${listId}-${position}`}
                key={step.key}
                tabIndex={-1}
                aria-selected={position === index}
                aria-posinset={position + 1}
                aria-setsize={matches.length}
                className={cn(
                  'flex w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-accent',
                  position === index && 'bg-muted font-medium'
                )}
                style={{ height: rowHeight }}
                onClick={() => onJump(step.key)}
              >
                {step.run && (
                  <StatusDot kind="step" status={step.run.status} decorative />
                )}
                <bdi className="min-w-0 flex-1 truncate">{step.label}</bdi>
                <span className="max-w-[45%] truncate text-xs text-muted-foreground">
                  {step.run
                    ? ts(nodeStatusText(step.run.status))
                    : (step.action ?? step.kind)}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {!matches.length && (
        <p
          role="status"
          className="pb-2 text-center text-sm text-muted-foreground"
        >
          {ts('No matches')}
        </p>
      )}
    </>
  );
}
