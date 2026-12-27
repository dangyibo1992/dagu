// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ChevronDown, ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { components, Status } from '../../../../api/v1/schema';
import {
  getDAGRunScheduleSortValue,
  isUnsetTime,
} from '../../../../lib/dagRunTiming';
import RelativeTime from '@/components/ui/relative-time';
import { RunStatusChip } from '../common/RunStatusChip';
import {
  DAGRunSelectionItem,
  getDAGRunSelectionKey,
} from '../../hooks/useBulkDAGRunSelection';
import { DAGRunArtifactsButton } from './DAGRunArtifactsButton';
import {
  PEEK_SHOWN_ROW,
  usePeekOrOpen,
  usePeekSequence,
  usePeekShown,
  useRevealShownRow,
} from '@/features/peek/usePeekOrOpen';
import { RunListDuration } from './RunListDuration';
import { useI18n } from '@/i18n/I18nProvider';
import { cn } from '@/lib/utils';
import { statusTone, toneClasses } from '@/lib/statusPalette';
import { runStatusText } from '@/lib/status-utils';
import { EmptyRunList, RunCheckbox, RunId, RunState } from './RunListParts';

interface DAGRunGroupedViewProps {
  dagRuns: components['schemas']['DAGRunSummary'][];
  /** True while the first page is being fetched; suppresses the empty state. */
  isLoading?: boolean;
  selectedRunKeys?: Set<string>;
  onToggleBulkSelect?: (dagRun: DAGRunSelectionItem) => void;
}

interface GroupedDAGRuns {
  [dagName: string]: components['schemas']['DAGRunSummary'][];
}

// Direct runs can start without a queue timestamp.
function runOrder(run: components['schemas']['DAGRunSummary']) {
  return getDAGRunScheduleSortValue({
    scheduleTime: isUnsetTime(run.scheduleTime) ? undefined : run.scheduleTime,
    queuedAt: isUnsetTime(run.queuedAt) ? run.startedAt : run.queuedAt,
  });
}

function DAGRunGroupedView({
  dagRuns,
  isLoading = false,
  selectedRunKeys,
  onToggleBulkSelect,
}: DAGRunGroupedViewProps) {
  const { ts } = useI18n();
  const peekOrOpen = usePeekOrOpen();
  const isShown = usePeekShown();
  useRevealShownRow();
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());

  // Group DAG runs by name
  const groupedDAGRuns = useMemo(() => {
    const groups: GroupedDAGRuns = Object.create(null);
    dagRuns.forEach((dagRun) => {
      if (!groups[dagRun.name]) {
        groups[dagRun.name] = [];
      }
      const runsList = groups[dagRun.name];
      if (runsList) {
        runsList.push(dagRun);
      }
    });
    // The first row also supplies the collapsed summary.
    Object.keys(groups).forEach((dagName) => {
      const runs = groups[dagName];
      if (runs) {
        runs.sort((a, b) => {
          return runOrder(b) - runOrder(a);
        });
      }
    });
    return groups;
  }, [dagRuns]);

  const toggleGroup = (dagName: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(dagName)) {
        next.delete(dagName);
      } else {
        next.add(dagName);
      }
      return next;
    });
  };

  const sortedDagNames = Object.keys(groupedDAGRuns).sort();

  // The peek steps through the runs of the open groups, in their order.
  usePeekSequence(
    sortedDagNames
      .filter((dagName) => expandedGroups.has(dagName))
      .flatMap((dagName) =>
        (groupedDAGRuns[dagName] ?? []).map((run) => ({
          dag: run.name,
          run: run.dagRunId,
        }))
      )
  );

  if (!dagRuns.length) return <EmptyRunList loading={isLoading} />;
  const isBulkSelected = (dagRun: DAGRunSelectionItem) =>
    selectedRunKeys?.has(getDAGRunSelectionKey(dagRun)) ?? false;
  return (
    <div className="@container divide-y rounded-lg border bg-card">
      {sortedDagNames.map((dagName) => {
        const runs = groupedDAGRuns[dagName];
        const latest = runs?.[0];
        if (!runs || !latest) return null;
        const counts = new Map<Status, number>();
        for (const { status } of runs)
          counts.set(status, (counts.get(status) ?? 0) + 1);
        const isExpanded = expandedGroups.has(dagName);
        return (
          <div key={dagName}>
            <div
              onClick={() => toggleGroup(dagName)}
              className={cn(
                'flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5 transition-colors hover:bg-muted/50',
                isExpanded && 'bg-muted/50'
              )}
            >
              <div className="flex min-w-0 basis-full items-center gap-2 @2xl:flex-1">
                <button
                  type="button"
                  className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                  aria-expanded={isExpanded}
                  aria-label={ts(
                    isExpanded ? 'Collapse {name}' : 'Expand {name}',
                    { name: dagName }
                  )}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleGroup(dagName);
                  }}
                >
                  {isExpanded ? (
                    <ChevronDown size={16} />
                  ) : (
                    <ChevronRight size={16} />
                  )}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      title={dagName}
                      className="truncate text-[13px] font-semibold"
                    >
                      {dagName}
                    </span>
                    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[11px] tabular-nums text-muted-foreground">
                      {ts(runs.length === 1 ? '{count} run' : '{count} runs', {
                        count: runs.length,
                      })}
                    </span>
                  </div>
                  {counts.size > 1 && (
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] tabular-nums text-muted-foreground">
                      {[...counts].map(([status, count]) => (
                        <span
                          key={status}
                          className="inline-flex items-center gap-1"
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              'size-1.5 rounded-full',
                              toneClasses(statusTone(status)).dot
                            )}
                          />
                          {count} {ts(runStatusText(status))}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pl-8 text-xs tabular-nums text-muted-foreground @2xl:pl-0">
                <span>{ts('Latest run')}</span>
                <div className="@2xl:w-28">
                  <RunStatusChip
                    name={latest.name}
                    dagRunId={latest.dagRunId}
                    status={latest.status}
                    size="xs"
                  >
                    {latest.statusLabel}
                  </RunStatusChip>
                </div>
                <span className="@2xl:w-24">
                  <span className="sr-only">{ts('Started:')} </span>
                  <RelativeTime
                    timestamp={latest.startedAt}
                    absolute={latest.startedAt}
                    compact
                    ago
                  />
                </span>
                <span className="text-right font-medium text-foreground @2xl:w-24">
                  <span className="sr-only">{ts('Duration:')} </span>
                  <RunListDuration {...latest} />
                </span>
              </div>
            </div>
            {isExpanded && (
              <div className="divide-y divide-border/60 border-t">
                {runs.map((run) => {
                  const target = { dag: run.name, run: run.dagRunId };
                  const shown = isShown(target);
                  return (
                    <div
                      key={run.dagRunId}
                      tabIndex={0}
                      data-peek-shown={shown || undefined}
                      className={cn(
                        'group/run flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-xs transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring @2xl:pl-11',
                        isBulkSelected(run) && 'bg-muted',
                        shown && PEEK_SHOWN_ROW
                      )}
                      onClick={(e) => peekOrOpen(target, e)}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter' || e.target !== e.currentTarget)
                          return;
                        e.preventDefault();
                        peekOrOpen(target, e);
                      }}
                    >
                      {onToggleBulkSelect && (
                        <RunCheckbox
                          run={run}
                          checked={isBulkSelected(run)}
                          onToggle={onToggleBulkSelect}
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <RunId run={run} linked />
                      </div>
                      <DAGRunArtifactsButton dagRun={run} />
                      <div className="max-w-[38%] @2xl:w-28">
                        <RunState run={run} />
                      </div>
                      <div className="flex basis-full flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground tabular-nums @2xl:basis-auto">
                        <span className="@2xl:w-24">
                          <span className="@2xl:sr-only">
                            {ts('Started:')}{' '}
                          </span>
                          <RelativeTime
                            timestamp={run.startedAt}
                            absolute={run.startedAt}
                            compact
                            ago
                          />
                        </span>
                        <span className="ml-auto text-right font-medium text-foreground @2xl:w-24">
                          <span className="@2xl:sr-only">
                            {ts('Duration:')}{' '}
                          </span>
                          <RunListDuration {...run} />
                        </span>
                      </div>
                      {(run.scheduleTime || !isUnsetTime(run.queuedAt)) && (
                        <div className="flex w-full flex-wrap gap-x-3 gap-y-1 text-muted-foreground tabular-nums [overflow-wrap:anywhere]">
                          {run.scheduleTime && (
                            <span>
                              {ts('Scheduled:')} {run.scheduleTime}
                            </span>
                          )}
                          {!isUnsetTime(run.queuedAt) && (
                            <span>
                              {ts('Queued:')}{' '}
                              <RelativeTime
                                timestamp={run.queuedAt}
                                absolute={run.queuedAt}
                                compact
                                ago
                              />
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default DAGRunGroupedView;
