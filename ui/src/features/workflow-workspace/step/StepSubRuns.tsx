// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ChevronDown, ChevronRight, Layers } from 'lucide-react';
import { useMemo, useState } from 'react';
import { NodeStatus, StatusLabel, type components } from '@/api/v1/schema';
import { useI18n } from '@/i18n/I18nProvider';
import { runStatusText, statusLabelText } from '@/lib/status-utils';
import { statusMarkText, statusTone } from '@/lib/statusPalette';
import { cn } from '@/lib/utils';
import type { ApiDAGRunDetails, ApiNode } from '../contracts';
import { useSubRuns } from '../data/useSubRuns';
import { RunStatusDot } from '../executions/RunStatusDot';
import { StepSubRunSteps, useExpandedSubRun } from './StepSubRunSteps';
import {
  allSubRunsOf,
  subDagNameOf,
  useStepSubRunsOpener,
  useSubRunOpener,
} from './useStepRunActions';

type SubRunDetail = components['schemas']['SubDAGRunDetail'];
type StatusFilter = 'all' | StatusLabel;

const STATUS_ORDER = [
  StatusLabel.running,
  StatusLabel.waiting,
  StatusLabel.queued,
  StatusLabel.succeeded,
  StatusLabel.partially_succeeded,
  StatusLabel.failed,
  StatusLabel.aborted,
  StatusLabel.rejected,
  StatusLabel.not_started,
];
const PAGE_SIZE = 32;

export interface StepSubRunsProps {
  node: ApiNode;
  /** The run that holds the step: the selected run or one of its sub runs. */
  holder: ApiDAGRunDetails;
  /** Set when the holder is a sub run of the selected run. */
  parentSubDAGRunId?: string;
}

export function StepSubRuns(props: StepSubRunsProps) {
  const { holder, node } = props;
  // A filter or explicitly collapsed child belongs to this step of this attempt.
  return (
    <SubRuns
      key={JSON.stringify([holder.dagRunId, holder.attemptId, node.step.name])}
      {...props}
    />
  );
}

function SubRuns({ node, holder, parentSubDAGRunId }: StepSubRunsProps) {
  const { ts } = useI18n();
  const open = useSubRunOpener();
  const opener = useStepSubRunsOpener();
  const subDagName = subDagNameOf(node);
  const children = useMemo(() => allSubRunsOf(node), [node]);
  const several = children.length > 1;
  const { subRuns } = useSubRuns(
    several
      ? {
          name: holder.rootDAGRunName || holder.name,
          runId: holder.rootDAGRunId || holder.dagRunId,
        }
      : null,
    parentSubDAGRunId
  );
  const [expanded, setExpanded] = useState(
    node.status !== NodeStatus.Success && node.status !== NodeStatus.Skipped
  );
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [limit, setLimit] = useState(PAGE_SIZE);
  // undefined follows the first active/problem run; null is an explicit collapse.
  const [picked, setPicked] = useState<string | null>();

  const { rows, filters } = useMemo(() => {
    const details = new Map<string, SubRunDetail>(
      subRuns.map((d) => [d.dagRunId, d])
    );
    const counts = new Map<StatusLabel, number>();
    const rows = children.map((child, index) => {
      const detail = details.get(child.dagRunId);
      if (detail)
        counts.set(
          detail.statusLabel,
          (counts.get(detail.statusLabel) ?? 0) + 1
        );
      const start = Date.parse(detail?.startedAt ?? '');
      return {
        child,
        index,
        detail,
        start: Number.isFinite(start) ? start : -Infinity,
      };
    });
    // Keep the original indices for the picker and the deep links.
    rows.sort((a, b) => b.start - a.start || a.index - b.index);
    const filters: { value: StatusFilter; label: string; count: number }[] = [
      { value: 'all', label: 'All', count: rows.length },
    ];
    for (const status of STATUS_ORDER) {
      const count = counts.get(status);
      if (count)
        filters.push({ value: status, label: statusLabelText(status), count });
    }
    return { rows, filters };
  }, [children, subRuns]);
  // The last running child may have finished while filtered.
  const activeFilter = filters.some((f) => f.value === filter) ? filter : 'all';
  const shown =
    activeFilter === 'all'
      ? rows
      : rows.filter((row) => row.detail?.statusLabel === activeFilter);
  const visible = shown.slice(0, limit);
  const first =
    visible.find((r) => r.detail?.statusLabel === StatusLabel.running) ??
    visible.find(
      (r) =>
        r.detail?.statusLabel === StatusLabel.failed ||
        r.detail?.statusLabel === StatusLabel.waiting
    ) ??
    visible[0];
  const selected =
    !several || expanded
      ? picked === undefined
        ? first?.child.dagRunId
        : visible.find((r) => r.child.dagRunId === picked)?.child.dagRunId
      : undefined;
  const result = useExpandedSubRun(holder, selected);
  const childNodes = result.run?.nodes;
  const done = childNodes?.filter(
    (n) => n.status === NodeStatus.Success
  ).length;
  if (!children.length) return null;
  const linkClass =
    'text-left text-xs font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded-sm';
  return (
    <div
      className="min-w-0 space-y-1 text-xs text-muted-foreground"
      data-testid="ww-step-subruns"
    >
      {several && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-expanded={expanded}
              className={cn(
                linkClass,
                'inline-flex items-center gap-1 whitespace-nowrap'
              )}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? (
                <ChevronDown className="size-3" aria-hidden />
              ) : (
                <ChevronRight className="size-3" aria-hidden />
              )}
              {shown.length === children.length
                ? ts('Multiple executions: {count} sub-runs', {
                    count: children.length,
                  })
                : ts('Multiple executions: {visible} of {total} sub-runs', {
                    visible: shown.length,
                    total: children.length,
                  })}
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-xs font-medium hover:bg-muted"
              onClick={() => opener.open(node, holder)}
            >
              <Layers className="size-3" aria-hidden />
              {ts('Choose sub-run')}
            </button>
          </div>
          {expanded && filters.length > 2 && (
            <div className="ml-4 flex flex-wrap items-center gap-1">
              {filters.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  aria-pressed={activeFilter === f.value}
                  onClick={() => {
                    setFilter(f.value);
                    setLimit(PAGE_SIZE);
                    setPicked(undefined);
                  }}
                  className={cn(
                    'rounded px-1.5 py-0.5 text-xs transition-colors',
                    activeFilter === f.value
                      ? 'bg-muted font-medium text-foreground'
                      : 'hover:bg-accent'
                  )}
                >
                  {ts(f.label)}
                  <span className="ml-1 tabular-nums">{f.count}</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {(!several || expanded) && (
        <>
          <ul className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-2 gap-y-1 pr-1">
            {visible.map(({ child, index, detail }) => {
              const active = selected === child.dagRunId;
              const label = several
                ? `#${String(index + 1).padStart(2, '0')}: ${child.dagName || subDagName}`
                : ts('Open sub-run: {name}', {
                    name: child.dagName || subDagName,
                  });
              const status =
                (active ? result.run?.status : undefined) ?? detail?.status;
              return (
                <li
                  key={child.dagRunId}
                  className="col-span-full grid grid-cols-subgrid"
                >
                  <div className="col-span-full grid grid-cols-subgrid items-center rounded-sm hover:bg-muted/50">
                    <div className="flex min-w-0 items-center gap-1">
                      <button
                        type="button"
                        aria-expanded={active}
                        aria-label={
                          ts('Steps') +
                          ' · ' +
                          (several ? label : child.dagName || subDagName)
                        }
                        className="rounded p-1.5 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                        onClick={() =>
                          setPicked(active ? null : child.dagRunId)
                        }
                      >
                        {active ? (
                          <ChevronDown aria-hidden className="size-3" />
                        ) : (
                          <ChevronRight aria-hidden className="size-3" />
                        )}
                      </button>
                      <button
                        type="button"
                        className={cn(linkClass, 'max-w-[65%] truncate py-1')}
                        title={ts(
                          'Open the sub-run (Cmd/Ctrl+Click opens a new tab)'
                        )}
                        onClick={(e) =>
                          open({
                            node,
                            index,
                            holder,
                            newTab: e.ctrlKey || e.metaKey,
                          })
                        }
                      >
                        {label}
                      </button>
                      {several && child.params && (
                        <bdi
                          className="min-w-0 truncate font-mono"
                          title={child.params}
                        >
                          {child.params}
                        </bdi>
                      )}
                    </div>
                    {active && !!childNodes?.length && (
                      <span
                        title={ts('Succeeded') + ' / ' + ts('Steps')}
                        className="justify-self-end whitespace-nowrap tabular-nums"
                      >
                        {done} / {childNodes.length}
                      </span>
                    )}
                    {status !== undefined && (
                      <span
                        className={cn(
                          'col-start-3 inline-flex items-center justify-self-end gap-1 whitespace-nowrap',
                          statusMarkText(statusTone(status))
                        )}
                      >
                        <RunStatusDot status={status} />
                        <span aria-hidden>{ts(runStatusText(status))}</span>
                      </span>
                    )}
                  </div>
                  {!several && child.params && (
                    <div className="col-span-full ml-6 [overflow-wrap:anywhere]">
                      {ts('Parameters:')}{' '}
                      <span className="font-mono">{child.params}</span>
                    </div>
                  )}
                  {active && (
                    <StepSubRunSteps
                      key={result.run?.attemptId}
                      result={result}
                      onOpen={(step, newTab) =>
                        open({ node, index, holder, step, newTab })
                      }
                    />
                  )}
                </li>
              );
            })}
          </ul>
          {shown.length > limit && (
            <button
              type="button"
              className={linkClass}
              onClick={() => setLimit(limit + PAGE_SIZE)}
            >
              {ts('Show more')} (+{shown.length - limit})
            </button>
          )}
        </>
      )}
      {opener.picker}
    </div>
  );
}
