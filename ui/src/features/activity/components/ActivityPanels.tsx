// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  ArrowRight,
  CircleAlert,
  CircleCheck,
  CalendarClock,
  ListChecks,
  FileText,
  Search,
} from 'lucide-react';
import React from 'react';
import { Link } from 'react-router-dom';
import {
  DAGRunActivityQueueBlockedReason,
  Status,
  StatusLabel,
  type components,
} from '@/api/v1/schema';
import { Input } from '@/components/ui/input';
import { RelativeTime } from '@/components/ui/relative-time';
import StatusChip from '@/components/ui/status-chip';
import Ticker from '@/components/ui/ticker';
import { ToggleButton, ToggleGroup } from '@/components/ui/toggle-group';
import { useCanAccessSystemStatus } from '@/contexts/AuthContext';
import { useRequestProject } from '@/contexts/ProjectContext';
import { buildDAGPageURL } from '@/features/dag-runs/lib/dagRunUrls';
import { ServiceDAGFailure } from '@/features/service-dags/components/ServiceDAGState';
import { DAGRunActions } from '@/features/dag-runs/components/common';
import { PeekLink } from '@/features/peek/PeekLink';
import { projectLink } from '@/lib/project';
import { I18nText } from '@/i18n/I18nText';
import { useI18n } from '@/i18n/I18nProvider';
import dayjs from '@/lib/dayjs';
import { formatDurationMs, formatRoughDurationMs } from '@/lib/formatDuration';
import { runStatusText } from '@/lib/status-utils';
import { statusClasses } from '@/lib/statusPalette';
import { cn } from '@/lib/utils';
import { executionsURL } from '../lib/activityLinks';
import {
  type ActivityQueue,
  type ActivityRun,
  type AttentionItem,
  isQueueStalled,
  type SystemAlert,
  type TimeRange,
} from '../lib/activityModel';

type DAGRunSummary = components['schemas']['DAGRunSummary'];
type Upcoming = components['schemas']['DAGRunActivityUpcoming'];

/** Why a queue's runs cannot start, as a sentence and as a short label. */
const BLOCKED_REASONS: Record<
  DAGRunActivityQueueBlockedReason,
  { message: string; label: string }
> = {
  [DAGRunActivityQueueBlockedReason.noMatchingWorker]: {
    message:
      'Queued runs in {queue} cannot start: no healthy worker matches their selector.',
    label: 'no matching worker',
  },
  [DAGRunActivityQueueBlockedReason.noAvailableWorker]: {
    message:
      'Queued runs in {queue} cannot start: no healthy worker is available.',
    label: 'no worker available',
  },
  [DAGRunActivityQueueBlockedReason.workerDispatchUnavailable]: {
    message:
      'Queued runs in {queue} cannot start: they cannot be handed to a worker right now.',
    label: 'worker unreachable',
  },
};

/** Labels of the statuses a retry can start from. */
const RETRYABLE_LABELS: Partial<Record<Status, StatusLabel>> = {
  [Status.Failed]: StatusLabel.failed,
  [Status.Aborted]: StatusLabel.aborted,
  [Status.Rejected]: StatusLabel.rejected,
  [Status.PartialSuccess]: StatusLabel.partially_succeeded,
};

function isoTime(seconds?: number): string | undefined {
  return seconds === undefined ? undefined : dayjs.unix(seconds).toISOString();
}

/** The run fields the shared run actions read, built from activity data. */
function retrySummary(name: string, run: ActivityRun): DAGRunSummary | null {
  const statusLabel = RETRYABLE_LABELS[run.status];
  if (!statusLabel) return null;
  return {
    name,
    dagRunId: run.dagRunId,
    status: run.status,
    statusLabel,
    autoRetryCount: 0,
    startedAt: isoTime(run.startedAt) ?? '',
    finishedAt: isoTime(run.finishedAt) ?? '',
    artifactsAvailable: false,
  };
}

function SectionTitle({
  children,
  count,
}: {
  children: React.ReactNode;
  count?: number;
}): React.ReactElement {
  return (
    <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
      {children}
      {count !== undefined && (
        <span className="rounded border border-border bg-muted/50 px-1.5 text-xs font-medium text-muted-foreground tabular-nums">
          {count}
        </span>
      )}
    </h2>
  );
}

function RunLink({
  name,
  run,
  remoteNode,
  children,
  className,
  direct,
  workspace,
}: {
  name: string;
  run: ActivityRun;
  remoteNode: string;
  children: React.ReactNode;
  className?: string;
  /** Review and log links go directly to the relevant dock. */
  direct?: 'actions' | 'log';
  workspace?: string;
}): React.ReactElement {
  const project = useRequestProject();
  const target = { dag: name, run: run.dagRunId };
  if (direct) {
    const url = buildDAGPageURL({
      fileName: name,
      run: run.dagRunId,
      remoteNode,
      workspace,
      dock: direct,
      step: direct === 'log' ? run.failedStep : undefined,
    });
    return (
      <Link
        to={projectLink(url, project)}
        data-testid={
          direct === 'log' ? 'attention-step-log' : 'attention-review'
        }
        className={className}
      >
        {children}
      </Link>
    );
  }
  return (
    <PeekLink peek={target} remoteNode={remoteNode} className={className}>
      {children}
    </PeekLink>
  );
}

/** One system alert: what is wrong, and where to look. */
function SystemAlertRow({
  alert,
  canAccessSystemStatus,
}: {
  alert: SystemAlert;
  canAccessSystemStatus: boolean;
}): React.ReactElement {
  const { ts } = useI18n();
  const linkClass =
    'inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground';
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-muted/40 px-3 py-2">
      <CircleAlert
        className="h-4 w-4 shrink-0 text-foreground"
        aria-hidden="true"
      />
      <span className="min-w-0 flex-1 text-sm text-foreground [overflow-wrap:anywhere]">
        {systemAlertText(alert, ts)}
      </span>
      {alert.kind === 'queue' ? (
        <Link
          to={`/queues/${encodeURIComponent(alert.queue)}`}
          className={linkClass}
        >
          {ts('Open')}
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </Link>
      ) : (
        canAccessSystemStatus && (
          <Link to="/system-status" className={linkClass}>
            <I18nText text={'System Status'} />
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        )
      )}
    </li>
  );
}

function systemAlertText(
  alert: SystemAlert,
  ts: ReturnType<typeof useI18n>['ts']
): string {
  switch (alert.kind) {
    case 'scheduler':
      return ts(
        'The scheduler is not running, so scheduled and queued runs will not start.'
      );
    case 'queue':
      return ts(BLOCKED_REASONS[alert.reason].message, { queue: alert.queue });
    case 'disk':
      return ts(
        'The data disk is {percent}% full. Runs fail once it fills up.',
        { percent: alert.usedPercent }
      );
  }
}

/** Category order of the attention items: problems, then waits, then slow. */
function attentionRank(item: AttentionItem) {
  return item.kind === 'waiting' ? 1 : item.kind === 'slow' ? 2 : 0;
}

/**
 * The time a todo entry is about, when the run records it: a failure's is
 * when the run finished, a wait's is when it paused for input — the backend
 * keeps that pause time as the finish time — and a slow run's is when it
 * started, which measures how long it has held out. Undefined when the run
 * has no usable time, a nonsensical one, or a finish before its start, so
 * clock skew cannot order the list; entries without a usable time sort last.
 */
function attentionAt(item: AttentionItem): number | undefined {
  const { finishedAt, startedAt } = item.run;
  if (item.kind === 'slow') {
    return startedAt !== undefined && startedAt > 0 ? startedAt : undefined;
  }
  if (finishedAt === undefined || finishedAt <= 0) return undefined;
  if (startedAt !== undefined && finishedAt < startedAt) return undefined;
  return finishedAt;
}

type AttentionOrder = 'urgency' | 'newest' | 'oldest';

/**
 * In urgency order: the failure that finished most recently first,
 * then the waits ordered by when each paused for input, the longest first,
 * then the slow runs that have held out longest first. Entries without a
 * usable time stay at the end of their group, in the order the model built
 * them. Sorts a copy, so the caller's order stays as the model built it.
 */
function orderAttention(
  items: AttentionItem[],
  order: AttentionOrder
): AttentionItem[] {
  return [...items].sort((left, right) => {
    const rank = attentionRank(left) - attentionRank(right);
    if (order === 'urgency' && rank !== 0) return rank;
    const leftAt = attentionAt(left);
    const rightAt = attentionAt(right);
    if (leftAt === undefined && rightAt === undefined) return 0;
    if (leftAt === undefined) return 1;
    if (rightAt === undefined) return -1;
    const descending =
      order === 'newest' || (order === 'urgency' && attentionRank(left) === 0);
    return descending ? rightAt - leftAt : leftAt - rightAt;
  });
}

/**
 * What needs a person now; one quiet line when nothing does. System alerts,
 * which hold back work of many runs, come first.
 */
export function NeedsAttention({
  items,
  alerts,
  remoteNode,
  workspace,
  onChanged,
}: {
  items: AttentionItem[];
  alerts: SystemAlert[];
  remoteNode: string;
  workspace?: string;
  onChanged: () => void;
}): React.ReactElement {
  const { ts } = useI18n();
  const canAccessSystemStatus = useCanAccessSystemStatus();
  const [order, setOrder] = React.useState<AttentionOrder>('urgency');
  const [search, setSearch] = React.useState('');
  const query = search.trim().toLowerCase();
  const [filter, setFilter] = React.useState<number | null>(null);
  const categories = ['Failures', 'Waiting', 'Slow runs']
    .map((label, rank) => ({
      label,
      rank,
      count: items.filter((item) => attentionRank(item) === rank).length,
    }))
    .filter((category) => category.count > 0);
  // When a refresh resolves the last run of a category, restore the whole
  // list. System alerts are never hidden by this filter.
  if (
    filter !== null &&
    (categories.length < 2 ||
      !categories.some((category) => category.rank === filter))
  )
    setFilter(null);
  if (items.length === 0 && search) setSearch('');
  const visibleItems = orderAttention(
    items.filter(
      (item) =>
        (filter === null || attentionRank(item) === filter) &&
        (!query ||
          item.run.dagRunId.toLowerCase().includes(query) ||
          item.run.failedStep?.toLowerCase().includes(query))
    ),
    order
  );
  // Kept mounted across refreshes, so a screen reader announces an alert
  // when a refresh adds it.
  const alertStatus = (
    <p role="status" className="sr-only">
      {alerts.map((alert) => systemAlertText(alert, ts)).join(' ')}
    </p>
  );
  if (items.length === 0 && alerts.length === 0) {
    return (
      <>
        {alertStatus}
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <CircleCheck className="h-4 w-4 text-success" aria-hidden="true" />
          <I18nText
            text={'All clear. No failing workflows or runs waiting for input.'}
          />
        </p>
      </>
    );
  }
  return (
    <>
      {alertStatus}
      <section
        className="min-w-0 overflow-hidden rounded-lg border bg-card"
        aria-labelledby="needs-attention-title"
        data-testid="activity-attention"
      >
        <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-3 py-2">
          <div id="needs-attention-title" className="mr-auto">
            <SectionTitle count={items.length + alerts.length}>
              <I18nText text={'Needs attention'} />
            </SectionTitle>
          </div>
          {alerts.length > 0 && (
            <span className="rounded border bg-background px-2 py-1 text-xs font-medium">
              {ts('Pinned system alerts')} {alerts.length}
            </span>
          )}
          {categories.length > 1 && (
            <div
              className="flex min-w-0"
              data-testid="activity-attention-filter"
            >
              <ToggleGroup
                aria-label={ts('Filter runs needing attention')}
                className="max-w-full flex-wrap border bg-background"
              >
                {[
                  { label: 'All', rank: null, count: items.length },
                  ...categories,
                ].map(({ label, rank, count }) => (
                  <ToggleButton
                    key={label}
                    value={String(rank)}
                    groupValue={String(filter)}
                    onClick={() => setFilter(filter === rank ? null : rank)}
                    className="h-auto min-h-7 gap-1.5 px-2 py-1 tabular-nums focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-foreground aria-pressed:text-background aria-pressed:hover:text-background"
                  >
                    {ts(label)} {count}
                  </ToggleButton>
                ))}
              </ToggleGroup>
            </div>
          )}
          {(items.length > 1 || search) && (
            <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full sm:flex-nowrap">
              <div className="relative min-w-0 flex-1 basis-52">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute left-2 top-2 size-3.5 text-muted-foreground"
                />
                <Input
                  type="search"
                  data-testid="attention-search"
                  className="h-8 w-full pl-7 text-xs shadow-none placeholder:truncate"
                  aria-label={ts('Run ID or failed step')}
                  placeholder={ts('Run ID or failed step')}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (
                      event.key === 'Escape' &&
                      search &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      event.stopPropagation();
                      setSearch('');
                    }
                  }}
                />
              </div>
              <select
                data-testid="attention-sort"
                className="h-8 max-w-full rounded-md border border-input bg-background px-2 text-xs focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={ts('Sort runs needing attention')}
                value={order}
                onChange={(event) =>
                  setOrder(event.target.value as AttentionOrder)
                }
              >
                <option value="urgency">{ts('By urgency')}</option>
                <option value="newest">{ts('Newest first')}</option>
                <option value="oldest">{ts('Oldest first')}</option>
              </select>
            </div>
          )}
        </div>
        <ul className="divide-y divide-border">
          {alerts.map((alert) => (
            <SystemAlertRow
              key={alert.kind === 'queue' ? `queue:${alert.queue}` : alert.kind}
              alert={alert}
              canAccessSystemStatus={canAccessSystemStatus}
            />
          ))}
          {visibleItems.map((item) => {
            const summary =
              item.kind === 'failing'
                ? retrySummary(item.name, item.run)
                : null;
            return (
              <li
                key={`${item.kind}:${item.name}:${item.run.dagRunId}`}
                className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 hover:bg-muted/40 sm:gap-x-3 sm:py-1.5"
              >
                <div className="sm:min-w-20">
                  <StatusChip status={item.run.status} size="xs">
                    {runStatusText(item.run.status)}
                  </StatusChip>
                </div>
                <div className="min-w-[min(100%,6rem)] flex-1 sm:w-[22%] sm:flex-none">
                  <RunLink
                    name={item.name}
                    run={item.run}
                    remoteNode={remoteNode}
                    className="block truncate text-sm font-medium text-foreground hover:underline"
                  >
                    {item.name}
                  </RunLink>
                  <span
                    title={item.run.dagRunId}
                    className="block truncate font-mono text-[11px] text-muted-foreground"
                  >
                    {item.run.dagRunId}
                  </span>
                </div>
                {/* On a phone the description takes a line of its own, as
                    there is no room beside the name. */}
                <span className="order-last min-w-0 basis-full text-xs text-muted-foreground [overflow-wrap:anywhere] sm:order-none sm:flex-1 sm:basis-0 sm:truncate">
                  {item.kind === 'failing' &&
                    (item.run.failedStep
                      ? [item.run.failedStep, item.run.error]
                          .filter(Boolean)
                          .join(': ')
                      : (item.run.error ?? ''))}
                  {item.kind === 'serviceFailing' && (
                    <ServiceDAGFailure dag={item.dag} />
                  )}
                  {item.kind === 'waiting' && ts('Waiting for input')}
                  {item.kind === 'slow' && (
                    <Ticker intervalMs={1000}>
                      {() => (
                        <span>
                          {ts('Running {elapsed}, usually {usual}', {
                            elapsed: formatDurationMs(
                              Date.now() - (item.run.startedAt ?? 0) * 1000
                            ),
                            usual: formatDurationMs(item.usualSeconds * 1000),
                          })}
                        </span>
                      )}
                    </Ticker>
                  )}
                </span>
                {item.kind === 'waiting' && attentionAt(item) === undefined ? (
                  // No pause time to show: say when the run started, so the
                  // row never implies a wait it did not measure.
                  <span className="text-xs text-muted-foreground">
                    {ts('Started')}{' '}
                    <RelativeTime
                      timestamp={isoTime(item.run.startedAt)}
                      compact
                    />
                  </span>
                ) : (
                  <RelativeTime
                    timestamp={isoTime(attentionAt(item) ?? item.run.startedAt)}
                    compact
                    className="text-xs text-muted-foreground"
                  />
                )}
                <div className="ml-auto flex flex-wrap items-center gap-1">
                  {item.kind === 'failing' && item.run.failedStep && (
                    <RunLink
                      name={item.name}
                      run={item.run}
                      remoteNode={remoteNode}
                      workspace={workspace}
                      direct="log"
                      className="inline-flex h-7 items-center gap-1 rounded-md border bg-background px-2 text-xs font-medium text-foreground hover:bg-muted"
                    >
                      <FileText className="size-3.5" aria-hidden />
                      {ts('Step log')}
                    </RunLink>
                  )}
                  {summary && (
                    <DAGRunActions
                      dagRun={summary}
                      name={item.name}
                      refresh={onChanged}
                      hideUnavailable
                    />
                  )}
                  <RunLink
                    name={item.name}
                    run={item.run}
                    remoteNode={remoteNode}
                    workspace={workspace}
                    direct={item.kind === 'waiting' ? 'actions' : undefined}
                    className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    {item.kind === 'waiting' ? ts('Review') : ts('Open')}
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </RunLink>
                </div>
              </li>
            );
          })}
        </ul>
        {query && visibleItems.length === 0 && (
          <div className="flex flex-wrap items-center justify-center gap-2 px-3 py-4 text-xs text-muted-foreground">
            <span role="status">{ts('No matching runs loaded')}</span>
            <button
              type="button"
              className="text-foreground underline underline-offset-2"
              onClick={() => setSearch('')}
            >
              {ts('Clear search (Esc)')}
            </button>
          </div>
        )}
      </section>
    </>
  );
}

/**
 * Active runs, oldest first by default, then one line
 * per queue with work: how full it is and how long its next run has waited.
 */
export function InProgress({
  runs,
  queues,
  remoteNode,
  nowSeconds,
  serviceDAGsRunning = 0,
}: {
  runs: ActivityRun[];
  queues: ActivityQueue[];
  remoteNode: string;
  nowSeconds: number;
  /** Service DAGs with a run alive, whose runs the activity leaves out. */
  serviceDAGsRunning?: number;
}): React.ReactElement {
  const { ts, locale } = useI18n();
  const project = useRequestProject();
  const [search, setSearch] = React.useState('');
  const [newest, setNewest] = React.useState(false);
  const query = search.trim().toLowerCase();
  const startTime = (run: ActivityRun) =>
    run.startedAt !== undefined &&
    Number.isFinite(run.startedAt) &&
    run.startedAt <= 8_640_000_000_000 &&
    run.startedAt > 0
      ? run.startedAt
      : undefined;
  const visible = runs
    .filter(
      (run) =>
        !query ||
        [run.name, run.dagRunId, run.queue].some((value) =>
          value?.toLowerCase().includes(query)
        )
    )
    .sort((left, right) => {
      const a = startTime(left);
      const b = startTime(right);
      if (a === undefined) return b === undefined ? 0 : 1;
      if (b === undefined) return -1;
      return newest ? b - a : a - b;
    });
  const dateFormat = React.useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        dateStyle: 'short',
        timeStyle: 'medium',
      }),
    [locale]
  );
  return (
    <section
      data-testid="activity-in-progress"
      className="flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle count={runs.length}>
          <I18nText text={'In progress'} />
        </SectionTitle>
        {(runs.length > 1 || search) && (
          <div className="flex min-w-0 flex-1 basis-64 flex-wrap items-center justify-end gap-2">
            <div className="relative min-w-0 max-w-64 flex-1 basis-40">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-2 top-2 size-3.5 text-muted-foreground"
              />
              <Input
                type="search"
                data-testid="live-run-search"
                className="h-8 w-full pl-7 text-xs shadow-none placeholder:truncate"
                aria-label={ts('Workflow, run ID or queue')}
                placeholder={ts('Workflow, run ID or queue')}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key === 'Escape' &&
                    search &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.stopPropagation();
                    event.preventDefault();
                    setSearch('');
                  }
                }}
              />
            </div>
            <select
              data-testid="live-run-order"
              aria-label={ts('Sort active runs')}
              value={newest ? 'newest' : 'oldest'}
              onChange={(event) => setNewest(event.target.value === 'newest')}
              className="h-8 max-w-full rounded-md border border-input bg-background px-2 text-xs focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="oldest">{ts('Oldest first')}</option>
              <option value="newest">{ts('Newest first')}</option>
            </select>
          </div>
        )}
      </div>
      {query && visible.length === 0 ? (
        <div className="flex flex-wrap items-center gap-2 py-2 text-xs text-muted-foreground">
          <span role="status">{ts('No matching runs loaded')}</span>
          <button
            type="button"
            onClick={() => setSearch('')}
            className="text-foreground underline underline-offset-2"
          >
            {ts('Clear search (Esc)')}
          </button>
        </div>
      ) : runs.length === 0 && queues.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          <I18nText
            text={
              serviceDAGsRunning > 0
                ? 'Only service DAGs are running.'
                : 'Nothing is running.'
            }
          />
        </p>
      ) : (
        visible.length > 0 && (
          <ul className="divide-y divide-border">
            {visible.map((run) => {
              const start = startTime(run);
              const queued = run.status === Status.Queued;
              const when =
                start === undefined
                  ? ts(queued ? 'Queue time unknown' : 'Start time unknown')
                  : ts(queued ? 'Queued at {time}' : 'Started at {time}', {
                      time: dateFormat.format(start * 1000),
                    });
              return (
                <li
                  key={JSON.stringify([run.name, run.dagRunId])}
                  data-testid="live-run-row"
                  className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5 text-sm"
                >
                  <StatusChip status={run.status} size="xs">
                    {runStatusText(run.status)}
                  </StatusChip>
                  <div className="min-w-0 flex-1 basis-28">
                    <RunLink
                      name={run.name}
                      run={run}
                      remoteNode={remoteNode}
                      className="block truncate font-medium text-foreground hover:underline"
                    >
                      {run.name}
                    </RunLink>
                    <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                      <span
                        title={run.dagRunId}
                        className="truncate font-mono text-[11px]"
                      >
                        {run.dagRunId}
                      </span>
                      {run.queue && (
                        <Link
                          to={projectLink(
                            '/queues/' + encodeURIComponent(run.queue),
                            project
                          )}
                          title={run.queue}
                          className="max-w-[45%] shrink-0 truncate rounded bg-muted px-1.5 hover:text-foreground hover:underline"
                        >
                          {run.queue}
                        </Link>
                      )}
                    </div>
                  </div>
                  <span title={when} className="ml-auto text-xs tabular-nums">
                    <span className="sr-only">{when}</span>
                    {start === undefined ? (
                      '—'
                    ) : (
                      <Ticker intervalMs={1000}>
                        {() => (
                          <span>
                            {formatDurationMs(
                              Math.max(0, Date.now() - start * 1000)
                            )}
                          </span>
                        )}
                      </Ticker>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )
      )}
      {queues.length > 0 && (
        <ul
          aria-label={ts('Queues')}
          className={cn(
            'flex flex-col gap-1',
            runs.length > 0 && 'border-t border-border pt-2'
          )}
        >
          {queues.map((queue) => (
            <li key={queue.name} className="flex flex-col text-sm">
              <Link
                to={projectLink(
                  '/queues/' + encodeURIComponent(queue.name),
                  project
                )}
                className="truncate text-foreground hover:underline"
              >
                {queue.name}
              </Link>
              <span className="text-xs text-muted-foreground tabular-nums">
                {queue.maxConcurrency === undefined
                  ? ts('{running} running', { running: runningCount(queue) })
                  : ts('{running} of {max} running', {
                      running: runningCount(queue),
                      max: queue.maxConcurrency,
                    })}
                {queue.queued > 0 || queue.queuedCapped ? (
                  <>
                    {' · '}
                    {ts(
                      queue.queuedCapped ? '{count}+ queued' : '{count} queued',
                      { count: queue.queued }
                    )}
                  </>
                ) : null}
                {queue.nextQueuedAt !== undefined && (
                  <span
                    className={cn(
                      'whitespace-nowrap',
                      !queue.blockedReason &&
                        isQueueStalled(queue, nowSeconds) &&
                        'text-warning'
                    )}
                  >
                    {' · '}
                    <Ticker intervalMs={1000}>
                      {() => (
                        <span>
                          {ts('next waiting {elapsed}', {
                            elapsed: formatRoughDurationMs(
                              Math.max(
                                0,
                                Date.now() - (queue.nextQueuedAt ?? 0) * 1000
                              )
                            ),
                          })}
                        </span>
                      )}
                    </Ticker>
                  </span>
                )}
              </span>
              {!queue.blockedReason &&
                (queue.queued > 0 || queue.queuedCapped) &&
                isQueueStalled(queue, nowSeconds) && (
                  <span className="text-xs font-medium">
                    {ts('Long queue wait')}
                  </span>
                )}
              {queue.blockedReason && (
                <span className="text-xs text-error">
                  {ts(BLOCKED_REASONS[queue.blockedReason].label)}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** A queue's running count, marked when it is a lower bound. */
function runningCount(queue: ActivityQueue): string | number {
  return queue.runningCapped ? `${queue.running}+` : queue.running;
}

/** The next scheduled runs with a countdown to each. */
export function UpNext({
  upcoming,
  remoteNode,
  tzOffsetSeconds = 0,
}: {
  upcoming: Upcoming[];
  remoteNode: string;
  tzOffsetSeconds?: number;
}): React.ReactElement {
  return (
    // The stats row links here, so the id must hold wherever the panel sits.
    <section
      id="up-next"
      className="flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-3"
    >
      <SectionTitle>
        <I18nText text={'Up next'} />
      </SectionTitle>
      {upcoming.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          <I18nText text={'No scheduled runs.'} />
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {upcoming.map((item) => (
            <li key={item.fileName} className="flex items-center gap-2 text-sm">
              <PeekLink
                peek={{ dag: item.fileName }}
                remoteNode={remoteNode}
                className="min-w-0 flex-1 truncate text-foreground hover:underline"
              >
                {item.name}
              </PeekLink>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {dayjs
                  .unix(item.nextRun)
                  .utcOffset(tzOffsetSeconds / 60)
                  .format('HH:mm')}
              </span>
              <span className="min-w-16 shrink-0 whitespace-nowrap text-right text-xs text-muted-foreground tabular-nums">
                <Ticker intervalMs={1000}>
                  {() => (
                    <span>
                      {formatRoughDurationMs(
                        Math.max(0, item.nextRun * 1000 - Date.now())
                      )}
                    </span>
                  )}
                </Ticker>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Statuses in the order the counts row lists them. */
const COUNT_ORDER = [
  Status.Success,
  Status.Failed,
  Status.Running,
  Status.Waiting,
  Status.Queued,
  Status.Aborted,
  Status.PartialSuccess,
  Status.Rejected,
  Status.NotStarted,
];

/**
 * Counts of the loaded runs by status, each linking to the matching runs of
 * the window. They cover every run in the window only when none is left to
 * load, so the total says "latest runs" otherwise.
 */
export function ActivityCounts({
  runs,
  window: range,
  hasMore,
  upcoming,
}: {
  runs: ActivityRun[];
  window: TimeRange;
  hasMore: boolean;
  /** Runs the scheduler will start next; passed on the live view only. */
  upcoming?: number;
}): React.ReactElement {
  const { ts, locale } = useI18n();
  const metricClass =
    'group relative flex min-w-0 flex-[1_1_8rem] items-center gap-2 bg-card px-3 py-3 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-4';
  const numberClass =
    'text-xl font-semibold text-foreground tabular-nums group-hover:underline';
  const counts = new Map<Status, number>();
  for (const run of runs) {
    counts.set(run.status, (counts.get(run.status) ?? 0) + 1);
  }
  const links: React.ReactElement[] = [];
  for (const status of COUNT_ORDER) {
    const count = counts.get(status) ?? 0;
    if (count > 0 || status === Status.Success || status === Status.Failed) {
      const share = runs.length ? count / runs.length : 0;
      const description = runs.length
        ? ts('{share} of loaded runs', {
            share: share.toLocaleString(locale, {
              style: 'percent',
              maximumFractionDigits: 1,
            }),
          })
        : undefined;
      links.push(
        <Link
          title={description}
          aria-description={description}
          key={status}
          to={executionsURL({ ...range, status })}
          className={metricClass}
        >
          <span
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-foreground/65"
            style={{ transform: `scaleX(${share})` }}
          />
          <span
            aria-hidden="true"
            className={cn(
              'size-2 shrink-0 rounded-full',
              statusClasses(status).dot
            )}
          />
          <span className={numberClass}>{count.toLocaleString(locale)}</span>
          <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {locale === 'en'
              ? ts(runStatusText(status)).toLowerCase()
              : ts(runStatusText(status))}
          </span>
        </Link>
      );
    }
    // Scheduled runs follow the queued ones, as work that has not started
    // either. They are not in the window, so they link to the list below.
    if (status === Status.Queued && upcoming) {
      links.push(
        <Link
          key="upcoming"
          to="#up-next"
          onClick={() => {
            // The router scrolls to a hash only inside a data router, so
            // bring the panel into view here.
            document.getElementById('up-next')?.scrollIntoView();
          }}
          className={metricClass}
        >
          <CalendarClock
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <span className={numberClass}>{upcoming.toLocaleString(locale)}</span>
          <span className="text-xs text-muted-foreground">
            {ts('upcoming')}
          </span>
        </Link>
      );
    }
  }
  return (
    <div
      data-testid="activity-counts"
      className="flex shrink-0 flex-wrap gap-px overflow-hidden rounded-lg border bg-border"
    >
      <Link to={executionsURL(range)} className={metricClass}>
        <ListChecks
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <span className={numberClass}>
          {runs.length.toLocaleString(locale)}
        </span>
        <span className="text-xs text-muted-foreground">
          {hasMore ? (
            <I18nText text={'latest runs'} />
          ) : (
            <I18nText text={'runs'} />
          )}
        </span>
      </Link>
      {links}
    </div>
  );
}
