// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect, useRef, useState } from 'react';
import { useElementWidth } from '@/hooks/useElementWidth';
import { cn } from '@/lib/utils';
import { isUnsetTime } from '@/lib/dagRunTiming';
import { PeekLink } from '@/features/peek/PeekLink';
import { SlidersHorizontal } from 'lucide-react';
import type { components } from '../../../../api/v1/schema';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useConfig } from '../../../../contexts/ConfigContext';
import dayjs from '../../../../lib/dayjs';
import RelativeTime from '@/components/ui/relative-time';
import { TriggerTypeIndicator } from '../../../dags/components/common/TriggerTypeIndicator';
import {
  DAGRunSelectionItem,
  getDAGRunSelectionKey,
} from '../../hooks/useBulkDAGRunSelection';
import {
  PEEK_SHOWN_ROW,
  usePeekIsOpen,
  usePeekOrOpen,
  usePeekSequence,
  usePeekShown,
  useRevealShownRow,
} from '@/features/peek/usePeekOrOpen';
import { DAGRunArtifactsButton } from './DAGRunArtifactsButton';
import { RunListDuration } from './RunListDuration';
import { useI18n } from '@/i18n/I18nProvider';
import { EmptyRunList, RunCheckbox, RunId, RunState } from './RunListParts';

type Run = components['schemas']['DAGRunSummary'];

interface DAGRunTableProps {
  dagRuns: components['schemas']['DAGRunSummary'][];
  /** True while the first page is being fetched; suppresses the empty state. */
  isLoading?: boolean;
  selectedRunKeys?: Set<string>;
  onToggleBulkSelect?: (dagRun: DAGRunSelectionItem) => void;
}

function isInteractiveEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  if (target.isContentEditable) {
    return true;
  }

  return Boolean(
    target.closest(
      'input, textarea, select, button, a, [role="button"], [role="combobox"], [role="textbox"], [role="option"], [role="menuitem"], [contenteditable="true"]'
    )
  );
}

function DAGRunTable({
  dagRuns,
  isLoading = false,
  selectedRunKeys,
  onToggleBulkSelect,
}: DAGRunTableProps) {
  const config = useConfig();
  const peekOrOpen = usePeekOrOpen();
  const peekOpen = usePeekIsOpen();
  // The peek steps through the runs of the table, in their order.
  usePeekSequence(
    dagRuns.map((dagRun) => ({ dag: dagRun.name, run: dagRun.dagRunId }))
  );
  const openRun = (
    dagRun: DAGRunSelectionItem,
    event?: Pick<MouseEvent, 'ctrlKey' | 'metaKey'>
  ) => peekOrOpen({ dag: dagRun.name, run: dagRun.dagRunId }, event);
  const { ts } = useI18n();
  const [selectedIndex, setSelectedIndex] = useState<number>(-1);
  const tableRef = useRef<HTMLDivElement>(null);
  // The highlight follows the run that the overlay shows, so the list shows
  // where its arrow keys ended, and the keys of the list go on from there.
  // It follows a change of the shown run only: a refresh that moves the row
  // of that run leaves the highlight where the list keys put it.
  const isShown = usePeekShown();
  const shownIndex = dagRuns.findIndex((dagRun) =>
    isShown({ dag: dagRun.name, run: dagRun.dagRunId })
  );
  const shownRun = shownIndex === -1 ? null : dagRuns[shownIndex];
  const shownKey = shownRun ? `${shownRun.name}\n${shownRun.dagRunId}` : null;
  const [followedKey, setFollowedKey] = useState<string | null>(null);
  if (followedKey !== shownKey) {
    setFollowedKey(shownKey);
    if (shownIndex !== -1) setSelectedIndex(shownIndex);
  }
  useRevealShownRow();
  const width = useElementWidth(tableRef);

  // Helper function to scroll to the selected row
  const scrollToSelectedRow = (index: number) => {
    if (index >= 0 && tableRef.current) {
      const rows = tableRef.current.querySelectorAll('[data-run-row]');
      if (rows[index]) {
        rows[index].scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
        });
      }
    }
  };

  // Keyboard navigation: arrows move the highlighted row, Enter opens its run.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // A popup item or another control took the key, or the peek has it.
      if (
        peekOpen ||
        event.defaultPrevented ||
        isInteractiveEventTarget(event.target)
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        const newIndex =
          selectedIndex < dagRuns.length - 1
            ? selectedIndex + 1
            : selectedIndex;
        if (newIndex !== selectedIndex) {
          setSelectedIndex(newIndex);
          scrollToSelectedRow(newIndex);
        }
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        const newIndex = selectedIndex > 0 ? selectedIndex - 1 : 0;
        if (newIndex !== selectedIndex) {
          setSelectedIndex(newIndex);
          scrollToSelectedRow(newIndex);
        }
      } else if (event.key === 'Enter' && selectedIndex >= 0) {
        const selectedItem = dagRuns[selectedIndex];
        if (selectedItem) {
          openRun(selectedItem);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [dagRuns, selectedIndex, peekOpen, peekOrOpen]);

  // Initialize selection when dagRuns change
  useEffect(() => {
    if (dagRuns.length > 0 && selectedIndex === -1) {
      setSelectedIndex(0);
    } else if (selectedIndex >= dagRuns.length) {
      setSelectedIndex(dagRuns.length - 1);
    }
  }, [dagRuns, selectedIndex]);

  // Format timezone information for display
  const getTimezoneInfo = (): string => {
    if (config.tzOffsetInSec === undefined) return 'Local Timezone';

    // Convert seconds to hours and minutes
    const offsetInMinutes = config.tzOffsetInSec / 60;
    const hours = Math.floor(Math.abs(offsetInMinutes) / 60);
    const minutes = Math.abs(offsetInMinutes) % 60;

    // Format with sign and padding
    const sign = offsetInMinutes >= 0 ? '+' : '-';
    const formattedHours = hours.toString().padStart(2, '0');
    const formattedMinutes = minutes.toString().padStart(2, '0');

    return `${sign}${formattedHours}:${formattedMinutes}`;
  };

  const timezoneInfo = getTimezoneInfo();
  const formatScheduleTime = (scheduleTime: string): string => {
    const value = dayjs(scheduleTime);
    const configuredTime =
      config.tzOffsetInSec === undefined
        ? value
        : value.utcOffset(config.tzOffsetInSec / 60);
    return configuredTime.format('YYYY-MM-DD HH:mm:ss');
  };
  const showScheduleColumn = dagRuns.some((dagRun) =>
    Boolean(dagRun.scheduleTime)
  );
  const showProfileColumn = dagRuns.some((dagRun) =>
    Boolean(dagRun.profileName)
  );
  const isBulkSelected = (dagRun: DAGRunSelectionItem) =>
    selectedRunKeys?.has(getDAGRunSelectionKey(dagRun)) ?? false;

  const showQueued = dagRuns.some((run) => !isUnsetTime(run.queuedAt));
  const showWorker = dagRuns.some((run) => Boolean(run.workerId));
  // The side rail and optional columns determine the available name width.
  const minWidth =
    640 +
    (showQueued ? 104 : 0) +
    (showWorker ? 110 : 0) +
    (showProfileColumn ? 110 : 0) +
    (showScheduleColumn ? 160 : 0);
  const cards = width !== null ? width < minWidth : window.innerWidth < 768;
  // Reserve at least 10rem for the name even with every optional column.
  const compact = width !== null && width < minWidth + 440;

  if (!dagRuns.length) {
    return (
      <div ref={tableRef}>
        <EmptyRunList loading={isLoading} />
      </div>
    );
  }
  const selection = (run: Run) =>
    onToggleBulkSelect && (
      <RunCheckbox
        run={run}
        checked={isBulkSelected(run)}
        onToggle={onToggleBulkSelect}
      />
    );
  const workflow = (run: Run) => (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <div className="min-w-0 space-y-0.5">
        <PeekLink
          peek={{ dag: run.name, run: run.dagRunId }}
          title={run.name}
          className="block truncate text-[13px] font-semibold leading-5 text-foreground hover:underline"
          onClick={(e) => e.stopPropagation()}
        >
          {run.name}
        </PeekLink>
        <RunId run={run} />
      </div>
      <DAGRunArtifactsButton dagRun={run} />
    </div>
  );
  const trigger = (run: Run) => (
    <TriggerTypeIndicator type={run.triggerType} actor={run.triggerActor} />
  );
  const profile = (run: Run) =>
    run.profileName && (
      <span
        className="inline-flex min-w-0 max-w-full items-center gap-1 align-middle font-mono text-xs"
        title={run.profileName}
      >
        <SlidersHorizontal
          className="size-3 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <span className="truncate">{run.profileName}</span>
      </span>
    );
  const schedule = (run: Run) =>
    run.scheduleTime && (
      <span title={run.scheduleTime}>
        {formatScheduleTime(run.scheduleTime)}
      </span>
    );
  const time = (stamp?: string) => (
    <RelativeTime timestamp={stamp} absolute={stamp} compact ago />
  );
  const rowProps = (run: Run, index: number) => ({
    'data-run-row': true,
    'data-peek-shown': index === shownIndex || undefined,
    className: cn(
      'group/run cursor-pointer transition-colors hover:bg-muted/50',
      index === selectedIndex && 'bg-muted/40',
      isBulkSelected(run) && 'bg-muted',
      index === shownIndex && PEEK_SHOWN_ROW
    ),
    onClick: (event: React.MouseEvent) => {
      setSelectedIndex(index);
      openRun(run, event);
    },
  });
  if (cards) {
    return (
      <div ref={tableRef} className="space-y-2">
        {dagRuns.map((run, index) => {
          const row = rowProps(run, index);
          return (
            <div
              key={getDAGRunSelectionKey(run)}
              {...row}
              className={cn(
                'rounded-lg border bg-card px-3 py-2.5 text-xs',
                row.className
              )}
            >
              <div className="flex min-w-0 items-center gap-2">
                {selection(run)}
                {workflow(run)}
                <div className="max-w-[38%]">
                  <RunState run={run} alignEnd />
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 border-t pt-2 tabular-nums">
                <span className="whitespace-nowrap">
                  <span className="text-muted-foreground">
                    {ts('Started:')}{' '}
                  </span>
                  {time(run.startedAt)}
                </span>
                <span className="ml-auto whitespace-nowrap font-medium">
                  <span className="font-normal text-muted-foreground">
                    {ts('Duration:')}{' '}
                  </span>
                  <RunListDuration {...run} />
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground [overflow-wrap:anywhere]">
                {trigger(run)}
                {run.workerId && (
                  <span>
                    {ts('Worker:')} {run.workerId}
                  </span>
                )}
                {profile(run)}
                {!isUnsetTime(run.queuedAt) && (
                  <span>
                    {ts('Queued:')} {time(run.queuedAt)}
                  </span>
                )}
                {run.scheduleTime && (
                  <span>
                    {ts('Scheduled:')} {schedule(run)} {timezoneInfo}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div ref={tableRef}>
      <Table className="table-fixed text-xs [&_th]:px-2.5 [&_td]:px-2.5 [&_td]:py-1.5 [&_td]:text-xs">
        <TableHeader>
          <TableRow>
            {onToggleBulkSelect && (
              <TableHead className="w-12">
                <span className="sr-only">{ts('Select')}</span>
              </TableHead>
            )}
            <TableHead>{ts('Workflow name')}</TableHead>
            <TableHead className="w-28">{ts('Status')}</TableHead>
            <TableHead className={compact ? 'w-28' : 'w-[17%]'}>
              {ts('Trigger')}
            </TableHead>
            {showProfileColumn && (
              <TableHead className={compact ? 'w-24' : 'w-[11%]'}>
                {ts('Profile')}
              </TableHead>
            )}
            {showWorker && (
              <TableHead className={compact ? 'w-24' : 'w-[12%]'}>
                {ts('Worker')}
              </TableHead>
            )}
            {showScheduleColumn && (
              <TableHead className="w-40">
                <span>{ts('Scheduled At')}</span>{' '}
                <span className="font-normal text-muted-foreground">
                  {timezoneInfo}
                </span>
              </TableHead>
            )}
            {showQueued && (
              <TableHead className="w-28">{ts('Queued At')}</TableHead>
            )}
            <TableHead className={compact ? 'w-24' : 'w-[14%]'}>
              {ts('Started At')}
            </TableHead>
            <TableHead className="w-28 text-right">{ts('Duration')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {dagRuns.map((run, index) => (
            <TableRow
              key={getDAGRunSelectionKey(run)}
              {...rowProps(run, index)}
            >
              {onToggleBulkSelect && <TableCell>{selection(run)}</TableCell>}
              <TableCell>{workflow(run)}</TableCell>
              <TableCell>
                <RunState run={run} />
              </TableCell>
              <TableCell
                className="truncate [&>span]:whitespace-nowrap"
                title={run.triggerActor}
              >
                {trigger(run)}
              </TableCell>
              {showProfileColumn && (
                <TableCell>{profile(run) || '-'}</TableCell>
              )}
              {showWorker && (
                <TableCell
                  className="truncate text-muted-foreground"
                  title={run.workerId}
                >
                  {run.workerId || '-'}
                </TableCell>
              )}
              {showScheduleColumn && (
                <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">
                  {schedule(run) || '-'}
                </TableCell>
              )}
              {showQueued && (
                <TableCell className="tabular-nums text-muted-foreground">
                  {time(run.queuedAt)}
                </TableCell>
              )}
              <TableCell className="tabular-nums">
                {time(run.startedAt)}
              </TableCell>
              <TableCell className="text-right font-medium tabular-nums">
                <RunListDuration {...run} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export default DAGRunTable;
