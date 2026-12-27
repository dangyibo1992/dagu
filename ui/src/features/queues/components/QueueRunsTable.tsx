// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import React from 'react';
import { components, DAGRunConditionStatus, Status } from '@/api/v1/schema';
import { Checkbox } from '@/components/ui/checkbox';
import { useConfig } from '@/contexts/ConfigContext';
import { useRequestProject } from '@/contexts/ProjectContext';
import {
  humanizeIdentifier,
  runtimeConditionLabel,
  RuntimeCondition,
} from '@/features/dag-runs/components/common/runtimeConditions';
import { PEEK_SHOWN_ROW, usePeekShown } from '@/features/peek/usePeekOrOpen';
import { useClock } from '@/hooks/useClock';
import { formatElapsed, isUnsetTime } from '@/lib/dagRunTiming';
import dayjs from '@/lib/dayjs';
import { cn } from '@/lib/utils';
import { RunStatusChip } from '@/features/dag-runs/components/common/RunStatusChip';
import { I18nText } from '@/i18n/I18nText';
import { useI18n } from '@/i18n/I18nProvider';
import { getQueueSelectionKey } from '../hooks/useQueueSelection';
import { otherProject } from '../lib/otherProject';
import RunProjectLabel from './RunProjectLabel';

type QueueDAGRun = components['schemas']['DAGRunSummary'];

interface QueueRunsTableProps {
  items: QueueDAGRun[];
  /**
   * Gets the event, whose Ctrl or Cmd key asks for a new tab. A run of
   * another project does not open here.
   */
  onDAGRunClick: (
    dagRun: QueueDAGRun,
    event?: { ctrlKey?: boolean; metaKey?: boolean }
  ) => void;
  selectable?: boolean;
  disableSelection?: boolean;
  canSelect?: (run: QueueDAGRun) => boolean;
  selectionLabel?: string;
  headerCheckboxState?: boolean | 'indeterminate';
  isSelected?: (dagRun: QueueDAGRun) => boolean;
  onToggleSelection?: (dagRun: QueueDAGRun) => void;
  onToggleAll?: (checked: boolean) => void;
  showQueuedAt?: boolean;
}

const QUEUED_CONDITION_FALLBACK_PRIORITY = [
  'QueueReady',
  'RunRecordReady',
  'ConcurrencyReady',
  'WorkerReady',
  'WorkerAssignmentReady',
  'StartObserved',
];

function queuedConditionFallbackRank(condition: RuntimeCondition): number {
  const index = QUEUED_CONDITION_FALLBACK_PRIORITY.indexOf(condition.type);
  return index === -1 ? QUEUED_CONDITION_FALLBACK_PRIORITY.length : index;
}

function compareQueuedConditionFallback(
  left: RuntimeCondition,
  right: RuntimeCondition
): number {
  return (
    queuedConditionFallbackRank(left) - queuedConditionFallbackRank(right) ||
    left.type.localeCompare(right.type) ||
    left.status.localeCompare(right.status) ||
    (left.reason ?? '').localeCompare(right.reason ?? '') ||
    (left.checkedAt ?? '').localeCompare(right.checkedAt ?? '')
  );
}

function getQueuedConditionSummary(
  conditions: RuntimeCondition[] | undefined
): RuntimeCondition | undefined {
  const runnable = conditions?.find(
    (condition) =>
      condition.type === 'Runnable' &&
      condition.status !== DAGRunConditionStatus.True
  );
  return (
    runnable ??
    conditions
      ?.filter((condition) => condition.status !== DAGRunConditionStatus.True)
      .sort(compareQueuedConditionFallback)[0]
  );
}

// Only the time label subscribes to the shared clock, not the full table.
function QueueElapsed({
  run,
  waiting,
}: {
  run: QueueDAGRun;
  waiting: boolean;
}) {
  const { ts } = useI18n();
  const from = waiting ? run.queuedAt : run.startedAt;
  const duration = useClock(isUnsetTime(from) ? null : 1000, (now) =>
    formatElapsed(from, undefined, { live: true, now })
  );
  if (!duration) return null;
  return (
    <span className="font-medium tabular-nums text-foreground">
      {waiting
        ? ts('Waiting for {duration}', { duration })
        : ts('Running for {duration}', { duration })}
    </span>
  );
}

function QueueRunsTable({
  items,
  onDAGRunClick,
  selectable = false,
  disableSelection = false,
  canSelect,
  selectionLabel,
  headerCheckboxState = false,
  isSelected,
  onToggleSelection,
  onToggleAll,
  showQueuedAt = false,
}: QueueRunsTableProps) {
  const { ts, locale } = useI18n();
  const config = useConfig();
  const isShown = usePeekShown();
  const pageProject = useRequestProject();
  const dateFormatter = React.useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
        timeZone: config.tzOffsetInSec !== undefined ? 'UTC' : undefined,
      }),
    [locale, config.tzOffsetInSec]
  );

  const formatDateTime = React.useCallback(
    (datetime: string | undefined): string => {
      if (!datetime || isUnsetTime(datetime)) return ts('N/A');
      const date = dayjs(datetime);
      const offset = config.tzOffsetInSec;
      if (!date.isValid()) return ts('N/A');
      if (locale !== 'en') {
        // Keep the configured UTC offset, even if the viewer is in another zone.
        return dateFormatter.format(date.valueOf() + (offset ?? 0) * 1000);
      }
      const format = 'MMM D, HH:mm:ss';
      return offset !== undefined
        ? date.utcOffset(offset / 60).format(format)
        : date.format(format);
    },
    [config.tzOffsetInSec, dateFormatter, locale, ts]
  );

  const noneSelectable = canSelect && !items.some(canSelect);
  return (
    <div className="@container/runs min-w-0">
      <table className="block w-full table-fixed text-xs @2xl/runs:table">
        <thead className="hidden @2xl/runs:table-header-group">
          <tr className="border-b border-border bg-muted/40">
            {selectable && (
              <th className="w-10 py-1 px-2 align-middle">
                <div className="flex h-8 w-8 items-center justify-center">
                  <Checkbox
                    aria-label={
                      selectionLabel ?? ts('Select all loaded queue items')
                    }
                    checked={headerCheckboxState}
                    disabled={
                      disableSelection || items.length === 0 || noneSelectable
                    }
                    onCheckedChange={(checked) =>
                      onToggleAll?.(Boolean(checked))
                    }
                  />
                </div>
              </th>
            )}
            <th className="w-[24%] text-left py-2 px-2 font-medium text-muted-foreground">
              <I18nText text={'Workflow'} />
            </th>
            <th className="w-[19%] text-left py-2 px-2 font-medium text-muted-foreground">
              <I18nText text={'Status'} />
            </th>
            <th className="text-left py-1 px-2 font-medium text-muted-foreground">
              <I18nText text={'Timing'} />
            </th>
            <th className="w-[23%] text-left py-2 px-2 font-medium text-muted-foreground">
              <I18nText text={'Run ID'} />
            </th>
          </tr>
        </thead>
        <tbody className="block divide-y divide-border/70 @2xl/runs:table-row-group">
          {items.map((dagRun) => {
            const readOnly = selectable && canSelect && !canSelect(dagRun);
            const selected =
              selectable && !readOnly && Boolean(isSelected?.(dagRun));
            // The run pages read the page's project only, so a run of
            // another project does not open, and its row says why.
            const project = otherProject(dagRun, pageProject);
            const shown =
              !project && isShown({ dag: dagRun.name, run: dagRun.dagRunId });
            const queuedConditionSummary =
              dagRun.status === Status.Queued
                ? getQueuedConditionSummary(dagRun.conditions)
                : undefined;

            return (
              <tr
                key={getQueueSelectionKey(dagRun)}
                onClick={
                  project ? undefined : (event) => onDAGRunClick(dagRun, event)
                }
                onKeyDown={
                  project
                    ? undefined
                    : (event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          onDAGRunClick(dagRun, event);
                        }
                      }
                }
                role={project ? undefined : 'button'}
                tabIndex={project ? undefined : 0}
                title={
                  project
                    ? ts('This run belongs to project {project}', { project })
                    : undefined
                }
                data-peek-shown={shown || undefined}
                className={cn(
                  'grid grid-cols-[minmax(0,1fr)_auto] items-center py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring @2xl/runs:table-row @2xl/runs:py-0',
                  selectable && 'grid-cols-[auto_minmax(0,1fr)_auto]',
                  project
                    ? 'cursor-not-allowed'
                    : 'cursor-pointer hover:bg-muted/30',
                  selected &&
                    'bg-muted/70 shadow-[inset_2px_0_0_var(--foreground)]',
                  shown && PEEK_SHOWN_ROW
                )}
              >
                {selectable && (
                  <td
                    className="w-10 py-1.5 px-2 align-middle"
                    onClick={(event) => event.stopPropagation()}
                    onKeyDown={(event) => event.stopPropagation()}
                  >
                    <div className="flex h-8 w-8 items-center justify-center">
                      <Checkbox
                        aria-label={ts('Select {name} {runId}', {
                          name: dagRun.name,
                          runId: dagRun.dagRunId,
                        })}
                        checked={selected}
                        disabled={disableSelection || readOnly}
                        onCheckedChange={() => onToggleSelection?.(dagRun)}
                      />
                    </div>
                  </td>
                )}
                <td className="min-w-0 px-2 py-1.5 text-[13px] font-medium [overflow-wrap:anywhere] @2xl/runs:w-[24%]">
                  <bdi>{dagRun.name}</bdi>
                  <RunProjectLabel dagRun={dagRun} />
                  {readOnly && (
                    <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                      {ts('Read-only')}
                    </span>
                  )}
                  {dagRun.backfillId && (
                    <span
                      className="ml-1.5 rounded border px-1 py-px text-[10px] font-normal text-muted-foreground"
                      title={ts('Backfill {id}', { id: dagRun.backfillId })}
                    >
                      {ts('Backfill')}
                    </span>
                  )}
                </td>
                <td className="min-w-0 py-1.5 px-2 [overflow-wrap:anywhere]">
                  <RunStatusChip
                    name={dagRun.name}
                    dagRunId={project ? undefined : dagRun.dagRunId}
                    status={dagRun.status}
                    size="xs"
                  >
                    {dagRun.statusLabel}
                  </RunStatusChip>
                </td>
                <td className="col-span-full min-w-0 px-2 py-1.5 text-xs tabular-nums text-muted-foreground [overflow-wrap:anywhere]">
                  <div className="flex flex-col gap-0.5">
                    <QueueElapsed run={dagRun} waiting={showQueuedAt} />
                    {!isUnsetTime(dagRun.scheduleTime) && (
                      <span>
                        <span className="text-muted-foreground">
                          <I18nText text={'Scheduled'} />{' '}
                        </span>
                        {formatDateTime(dagRun.scheduleTime)}
                      </span>
                    )}
                    <span>
                      <span className="text-muted-foreground">
                        {showQueuedAt ? (
                          <I18nText text={'Queued '} />
                        ) : (
                          <I18nText text={'Started '} />
                        )}
                      </span>
                      {formatDateTime(
                        showQueuedAt ? dagRun.queuedAt : dagRun.startedAt
                      )}
                    </span>
                    {queuedConditionSummary && (
                      <span className="mt-1 flex max-w-xl flex-wrap gap-x-1 gap-y-0.5 whitespace-normal break-words rounded-md border bg-muted/40 px-2 py-1.5 leading-snug">
                        <span className="font-medium text-foreground">
                          {ts(runtimeConditionLabel(queuedConditionSummary))}
                        </span>

                        <span className="text-muted-foreground">
                          {ts(queuedConditionSummary.message)}
                        </span>
                        {queuedConditionSummary.reason && (
                          <span className="text-muted-foreground">
                            <I18nText text={'Reason:'} />{' '}
                            {ts(
                              humanizeIdentifier(queuedConditionSummary.reason)
                            )}
                          </span>
                        )}
                        <span className="text-muted-foreground">
                          {ts('Checked {time}', {
                            time: formatDateTime(
                              queuedConditionSummary.checkedAt
                            ),
                          })}
                        </span>
                      </span>
                    )}
                  </div>
                </td>
                <td className="col-span-full min-w-0 px-2 py-1.5 font-mono text-[11px] text-muted-foreground [overflow-wrap:anywhere] @2xl/runs:w-[24%]">
                  <span className="font-sans @2xl/runs:hidden">
                    {ts('Run ID')} ·{' '}
                  </span>
                  <bdi>{dagRun.dagRunId}</bdi>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default QueueRunsTable;
