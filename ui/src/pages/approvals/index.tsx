// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  ChevronRight,
  CircleHelp,
  Clock3,
  Hourglass,
  Logs,
  Search,
  X,
} from 'lucide-react';
import * as React from 'react';
import { ApprovalCenter } from './ApprovalCenter';
import { Link } from 'react-router-dom';
import { components, paths, Status } from '@/api/v1/schema';
import {
  EmptyState,
  InlineLoadError,
  LoadErrorState,
} from '@/components/PageStates';
import { Button } from '@/components/ui/button';
import { RefreshButton } from '@/components/ui/refresh-button';
import { Input } from '@/components/ui/input';
import { ToggleButton, ToggleGroup } from '@/components/ui/toggle-group';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import RelativeTime from '@/components/ui/relative-time';
import StatusChip from '@/components/ui/status-chip';
import Title from '@/components/ui/title';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useProjectQuery } from '@/contexts/ProjectContext';
import { matchingProject } from '@/features/dags/components/approval/reviewDecision';
import { mergeUniqueDAGRuns } from '@/features/dag-runs/hooks/dagRunPagination';
import { buildDAGRunPageURL } from '@/features/dag-runs/lib/dagRunUrls';
import { useClient } from '@/hooks/api';
import { subscribeClock, useClock } from '@/hooks/useClock';
import { useDAGRunsListSSE } from '@/hooks/useDAGRunsListSSE';
import { usePageVisible } from '@/hooks/usePageVisible';
import { useI18n } from '@/i18n/I18nProvider';
import dayjs from '@/lib/dayjs';
import { formatAbsoluteTime, isUnsetTime } from '@/lib/dagRunTiming';
import { projectLink } from '@/lib/project';
import { isAbortLikeError } from '@/lib/requestTimeout';
import { WorkspaceKind, workspaceSelectionQuery } from '@/lib/workspace';

type WaitingRun = components['schemas']['DAGRunSummary'];
type DAGRunsPageResponse = components['schemas']['DAGRunsPageResponse'];
type DAGRunListQuery = paths['/dag-runs']['get']['parameters']['query'];

/** REST fallback polling while the live run stream is unavailable. */
const FALLBACK_INTERVAL_MS = 5000;
/** Bursts of live invalidations merge into one refetch. */
const SSE_DEBOUNCE_MS = 300;
/** One page keeps the first request and every refresh bounded. */
const WAITING_PAGE_LIMIT = 50;

const HOUR = 60 * 60 * 1000;
type WaitFilter = 'all' | 'recent' | 'hour' | 'day' | 'unknown';

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

/**
 * A waiting run keeps the instant it paused as its finish time. The list has
 * no separate approval timestamp, and queued/start/schedule times are not
 * when the wait began.
 */
function validTimeMs(value: string | undefined): number | null {
  if (isUnsetTime(value)) {
    return null;
  }
  const ms = dayjs(value).valueOf();
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

function waitingStartedAtMs(run: WaitingRun): number | null {
  const finishedAt = validTimeMs(run.finishedAt);
  if (finishedAt === null) {
    return null;
  }
  const startedAt = validTimeMs(run.startedAt);
  if (startedAt !== null && finishedAt < startedAt) {
    return null;
  }
  return finishedAt;
}

function runKey(run: WaitingRun): string {
  return `${run.name}/${run.dagRunId}`;
}

/** Oldest valid wait first; runs with no trustworthy start time sort last. */
function sortWaitingRuns(runs: WaitingRun[]): WaitingRun[] {
  return [...runs].sort((left, right) => {
    const leftMs = waitingStartedAtMs(left);
    const rightMs = waitingStartedAtMs(right);
    if (leftMs === null && rightMs === null) {
      return runKey(left).localeCompare(runKey(right));
    }
    if (leftMs === null) {
      return 1;
    }
    if (rightMs === null) {
      return -1;
    }
    return leftMs - rightMs || runKey(left).localeCompare(runKey(right));
  });
}

async function fetchWaitingPage(
  client: ReturnType<typeof useClient>,
  query: DAGRunListQuery,
  signal: AbortSignal,
  fallback: string
): Promise<DAGRunsPageResponse> {
  const response = await client.GET('/dag-runs', {
    params: { query },
    signal,
  });
  if (response.error) {
    const message =
      response.error &&
      typeof response.error === 'object' &&
      'message' in response.error
        ? String(response.error.message)
        : fallback;
    throw new Error(message);
  }
  const page = response.data ?? { dagRuns: [] };
  // Never construct a run link in this project for another project's rows.
  return {
    ...page,
    dagRuns: (page.dagRuns ?? []).filter((run) =>
      matchingProject(run, query?.project || 'default')
    ),
  };
}

type WaitingRunsState = {
  supportsRecords?: boolean;
  scopeKey: string;
  runs: WaitingRun[];
  nextCursor: string | null;
  error: Error | null;
  isLoading: boolean;
  isLoadingMore: boolean;
  loadMoreError: Error | null;
};

function initialWaitingRunsState(scopeKey: string): WaitingRunsState {
  return {
    scopeKey,
    runs: [],
    nextCursor: null,
    error: null,
    isLoading: true,
    isLoadingMore: false,
    loadMoreError: null,
  };
}

type WaitingRunsResult = WaitingRunsState & {
  hasMore: boolean;
  refresh: () => void;
  loadMore: () => Promise<void>;
};

/**
 * Loads waiting runs one bounded page at a time, oldest first. The live run
 * stream only invalidates the head page; without the stream a fallback poll
 * refreshes that same head page while the tab is visible. Loading an older
 * page is always an explicit user action, and changing project, node, or
 * workspace drops the previous scope's rows and cursor before the new request.
 */
function useWaitingRuns(
  client: ReturnType<typeof useClient>,
  remoteNode: string,
  workspaceQuery: { workspace: string },
  project: string | undefined,
  visible: boolean
): WaitingRunsResult {
  const { ts } = useI18n();
  const loadError = ts('Failed to load runs');
  const query = React.useMemo<DAGRunListQuery>(
    () => ({
      status: [Status.Waiting],
      // Without a lower bound the API only returns runs started today.
      fromDate: 1,
      includeApprovals: true,
      limit: WAITING_PAGE_LIMIT,
      ...workspaceQuery,
      remoteNode,
      ...(project ? { project } : {}),
    }),
    [project, remoteNode, workspaceQuery]
  );
  const scopeKey = `${remoteNode}\u0000${project ?? ''}\u0000${workspaceQuery.workspace}`;
  const [state, setState] = React.useState<WaitingRunsState>(() =>
    initialWaitingRunsState(scopeKey)
  );
  const currentState =
    state.scopeKey === scopeKey ? state : initialWaitingRunsState(scopeKey);
  const [reloadTick, setReloadTick] = React.useState(0);
  const headGenerationRef = React.useRef(0);
  const loadMoreAbortRef = React.useRef<AbortController | null>(null);
  const loadMoreInFlightRef = React.useRef(false);
  const refresh = React.useCallback(
    () => setReloadTick((tick) => tick + 1),
    []
  );

  const sse = useDAGRunsListSSE(
    { status: [Status.Waiting], fromDate: 1, ...workspaceQuery },
    visible,
    remoteNode
  );

  // A live invalidation refreshes only the head page; bursts merge into one.
  React.useEffect(() => {
    if (!sse.isConnected || sse.data == null) {
      return;
    }
    const timer = setTimeout(
      () => setReloadTick((tick) => tick + 1),
      SSE_DEBOUNCE_MS
    );
    return () => clearTimeout(timer);
  }, [sse.isConnected, sse.data]);

  // Without the live stream, a short poll refreshes the head page only.
  React.useEffect(() => {
    if (!visible || sse.isConnected) {
      return;
    }
    return subscribeClock(FALLBACK_INTERVAL_MS, refresh);
  }, [visible, sse.isConnected, refresh]);

  React.useEffect(() => {
    if (!visible) {
      return;
    }
    const generation = ++headGenerationRef.current;
    loadMoreAbortRef.current?.abort();
    loadMoreAbortRef.current = null;
    loadMoreInFlightRef.current = false;
    const controller = new AbortController();

    setState((previous) => {
      const base =
        previous.scopeKey === scopeKey
          ? previous
          : initialWaitingRunsState(scopeKey);
      return {
        ...base,
        scopeKey,
        isLoading: true,
        error: null,
        isLoadingMore: false,
        loadMoreError: null,
      };
    });

    async function load(): Promise<void> {
      try {
        const page = await fetchWaitingPage(
          client,
          query,
          controller.signal,
          loadError
        );
        if (
          controller.signal.aborted ||
          generation !== headGenerationRef.current
        ) {
          return;
        }
        const pageRuns = page.dagRuns ?? [];
        setState((previous) =>
          previous.scopeKey === scopeKey
            ? {
                ...previous,
                supportsRecords: page.approvalsIncluded,
                runs: sortWaitingRuns(mergeUniqueDAGRuns(pageRuns, [])),
                nextCursor: page.nextCursor || null,
                error: null,
                isLoading: false,
                isLoadingMore: false,
                loadMoreError: null,
              }
            : previous
        );
      } catch (err) {
        if (
          controller.signal.aborted ||
          generation !== headGenerationRef.current ||
          isAbortLikeError(err)
        ) {
          return;
        }
        setState((previous) =>
          previous.scopeKey === scopeKey
            ? { ...previous, error: toError(err), isLoading: false }
            : previous
        );
      }
    }

    void load();
    return () => {
      controller.abort();
      loadMoreAbortRef.current?.abort();
      loadMoreAbortRef.current = null;
      loadMoreInFlightRef.current = false;
    };
  }, [client, query, scopeKey, visible, reloadTick, loadError]);

  const loadMore = React.useCallback(async (): Promise<void> => {
    const cursor = currentState.nextCursor;
    if (
      !cursor ||
      currentState.isLoading ||
      currentState.isLoadingMore ||
      loadMoreInFlightRef.current
    ) {
      return;
    }
    const generation = headGenerationRef.current;
    const scopeAtStart = scopeKey;
    const controller = new AbortController();
    loadMoreInFlightRef.current = true;
    loadMoreAbortRef.current = controller;
    setState((previous) =>
      previous.scopeKey === scopeAtStart
        ? { ...previous, isLoadingMore: true, loadMoreError: null }
        : previous
    );

    try {
      const page = await fetchWaitingPage(
        client,
        { ...query, cursor },
        controller.signal,
        loadError
      );
      if (
        controller.signal.aborted ||
        generation !== headGenerationRef.current
      ) {
        return;
      }
      setState((previous) =>
        previous.scopeKey === scopeAtStart
          ? {
              ...previous,
              runs: sortWaitingRuns(
                mergeUniqueDAGRuns(previous.runs, page.dagRuns ?? [])
              ),
              nextCursor: page.nextCursor || null,
              isLoadingMore: false,
              loadMoreError: null,
            }
          : previous
      );
    } catch (err) {
      if (
        controller.signal.aborted ||
        generation !== headGenerationRef.current ||
        isAbortLikeError(err)
      ) {
        return;
      }
      setState((previous) =>
        previous.scopeKey === scopeAtStart
          ? { ...previous, isLoadingMore: false, loadMoreError: toError(err) }
          : previous
      );
    } finally {
      if (loadMoreAbortRef.current === controller) {
        loadMoreAbortRef.current = null;
        loadMoreInFlightRef.current = false;
      }
    }
  }, [
    client,
    currentState.isLoading,
    currentState.isLoadingMore,
    currentState.nextCursor,
    loadError,
    query,
    scopeKey,
  ]);

  return {
    ...currentState,
    hasMore: currentState.nextCursor !== null,
    refresh,
    loadMore,
  };
}

// The list is sorted by wait start, with invalid timestamps last. A shared
// clock moves the cutoffs without rendering the entire table every second.
function useWaitCount(starts: (number | null)[], minimum: number) {
  return useClock(starts.length ? 1000 : null, (now) => {
    const end = starts.findIndex(
      (start) => start === null || start > now - minimum
    );
    return end === -1 ? starts.length : end;
  });
}

/** Filter only the records the operator has loaded, never fetch per-run details. */
function WaitingQueue({
  runs,
  hasMore,
  showWorkspace,
  runHref,
}: {
  runs: WaitingRun[];
  hasMore: boolean;
  showWorkspace: boolean;
  runHref: (run: WaitingRun, dock?: 'actions' | 'log') => string;
}) {
  const { t, ts } = useI18n();
  const [search, setSearch] = React.useState('');
  const [wait, setWait] = React.useState<WaitFilter>('all');
  const onlyMatch = React.useRef<HTMLAnchorElement>(null);
  const actionHint = React.useId();
  const input = React.useRef<HTMLInputElement>(null);
  const query = search.trim().toLowerCase();
  const found = React.useMemo(
    () =>
      query
        ? runs.filter(
            (run) =>
              run.name.toLowerCase().includes(query) ||
              run.dagRunId.toLowerCase().includes(query)
          )
        : runs,
    [query, runs]
  );
  const starts = React.useMemo(() => found.map(waitingStartedAtMs), [found]);
  const day = useWaitCount(starts, 24 * HOUR);
  const hour = useWaitCount(starts, HOUR);
  const known = useWaitCount(starts, 0);
  const filters = {
    all: { label: ts('All'), from: 0, to: found.length },
    recent: { label: ts('Under 1 hour'), from: hour, to: known },
    hour: { label: ts('1 to under 24 hours'), from: day, to: hour },
    day: { label: ts('24 hours or more'), from: 0, to: day },
    unknown: { label: ts('Wait unknown'), from: known, to: found.length },
  };
  const { from, to } = filters[wait];
  const matches = found.slice(from, to);
  const clear = () => {
    setSearch('');
    input.current?.focus();
  };
  const filterLabel = ts('Filter loaded runs by workflow or run ID');

  return (
    <>
      <span id={actionHint} className="sr-only">
        {t('approvals.stepInRun')}
      </span>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative flex min-w-0 grow basis-72 items-center @3xl:max-w-sm">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 size-4 text-muted-foreground"
          />
          <Input
            ref={input}
            type="text"
            data-testid="approval-search"
            value={search}
            aria-label={filterLabel}
            placeholder={filterLabel}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Escape' && search) {
                event.preventDefault();
                event.stopPropagation();
                clear();
              } else if (event.key === 'Enter' && query && onlyMatch.current) {
                event.preventDefault();
                onlyMatch.current.click();
              }
            }}
            className={
              search ? 'h-9 pl-9 pr-24' : 'h-9 pl-9 placeholder:truncate'
            }
          />
          {search && (
            <div className="absolute right-1.5 flex items-center gap-1">
              <span
                role="status"
                className="text-xs tabular-nums text-muted-foreground"
              >
                {matches.length}/{runs.length}
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={ts('Clear search (Esc)')}
                title={ts('Clear search (Esc)')}
                onClick={clear}
              >
                <X aria-hidden />
              </Button>
            </div>
          )}
        </div>
        <ToggleGroup
          aria-label={t('approvals.waitingTime')}
          className="grid w-full grid-cols-2 @2xl:flex @2xl:w-auto @2xl:flex-wrap"
        >
          {(Object.keys(filters) as WaitFilter[]).map((id) => {
            const { label, from, to } = filters[id];
            if (id === 'unknown' && from === to && wait !== id) return null;
            return (
              <ToggleButton
                key={id}
                value={id}
                groupValue={wait}
                onClick={() => setWait(id)}
                className="h-auto min-h-8 grow gap-2 px-2.5 py-1 aria-pressed:bg-foreground aria-pressed:text-background dark:aria-pressed:bg-foreground"
              >
                {label}
                <span
                  data-testid={'approval-wait-' + id}
                  className="rounded bg-current/10 px-1.5 text-xs tabular-nums"
                >
                  {to - from}
                </span>
              </ToggleButton>
            );
          })}
        </ToggleGroup>
        <div className="grow text-xs text-muted-foreground @3xl:text-right">
          <p>{t('approvals.count', { count: runs.length })}</p>
          {query && matches.length === 1 && (
            <p className="font-medium text-foreground">
              {ts('Press Enter to open this run')}
            </p>
          )}
          {hasMore && <p>{t('approvals.moreNote')}</p>}
        </div>
      </div>
      {matches.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-3 py-8 text-sm text-muted-foreground">
          {ts('No matches')}
          <Button
            size="sm"
            onClick={() => {
              setWait('all');
              clear();
            }}
          >
            {ts('Reset waiting filters')}
          </Button>
        </div>
      ) : (
        <Table className="block @4xl:table @4xl:table-fixed">
          <TableHeader className="sr-only @4xl:not-sr-only">
            <TableRow>
              <TableHead>
                {t('approvals.workflow')} / {t('approvals.run')}
              </TableHead>
              <TableHead className="w-32">{t('common.status')}</TableHead>
              <TableHead className="w-40">
                {t('approvals.waitingTime')}
              </TableHead>
              <TableHead className="w-32">{t('approvals.step')}</TableHead>
              {showWorkspace && (
                <TableHead className="w-36">{t('common.workspace')}</TableHead>
              )}
              <TableHead className="w-40 text-right">
                {t('common.actions')}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="block @4xl:table-row-group">
            {matches.map((run, index) => {
              const href = runHref(run);
              const waitKnown = index + from < known;
              const logLabel = ts('View logs for {name}', {
                name: run.dagRunId,
              });
              return (
                <TableRow
                  key={runKey(run)}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 p-3 focus-within:bg-muted/50 @4xl:table-row [&>td]:min-w-0 [&>td]:p-0 @4xl:[&>td]:px-3 @4xl:[&>td]:py-2.5"
                >
                  <TableCell>
                    <Link
                      to={href}
                      title={run.name}
                      className="block w-fit max-w-full truncate rounded-sm font-medium text-foreground underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {run.name}
                    </Link>
                    <bdi
                      className="mt-0.5 block truncate font-mono text-xs text-muted-foreground"
                      title={run.dagRunId}
                    >
                      {run.dagRunId}
                    </bdi>
                  </TableCell>
                  <TableCell className="text-right @4xl:text-left">
                    <StatusChip status={run.status} size="xs">
                      {run.statusLabel}
                    </StatusChip>
                  </TableCell>
                  <TableCell className="col-start-1 text-xs">
                    {waitKnown ? (
                      <div className="flex flex-wrap items-center gap-x-2 tabular-nums @4xl:block">
                        <span
                          className={
                            index + from < day
                              ? 'inline-flex items-center gap-1.5 rounded bg-foreground px-1.5 py-0.5 font-medium text-background'
                              : 'inline-flex items-center gap-1.5 font-medium'
                          }
                        >
                          <Clock3 aria-hidden className="size-3.5 opacity-75" />
                          <RelativeTime
                            timestamp={run.finishedAt}
                            compact
                            fallback="—"
                          />
                        </span>
                        <time
                          dateTime={run.finishedAt}
                          className="text-xs text-muted-foreground @4xl:block"
                        >
                          {formatAbsoluteTime(run.finishedAt, {
                            seconds: false,
                          })}
                        </time>
                      </div>
                    ) : (
                      <span className="text-muted-foreground">
                        {t('approvals.waitingUnknown')}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="col-start-1 text-xs text-muted-foreground">
                    <span
                      className="inline-flex items-center gap-1.5"
                      title={t('approvals.stepInRun')}
                    >
                      <CircleHelp aria-hidden className="size-3.5 shrink-0" />
                      {t('approvals.toVerify')}
                    </span>
                  </TableCell>
                  {showWorkspace && (
                    <TableCell
                      className="col-start-1 truncate text-xs text-muted-foreground"
                      title={run.workspace}
                    >
                      <span className="@4xl:hidden">
                        {t('common.workspace')} ·{' '}
                      </span>
                      {run.workspace || '—'}
                    </TableCell>
                  )}
                  <TableCell className="col-start-2 row-start-2 row-span-2 text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button asChild variant="ghost" size="icon-sm">
                        <Link
                          to={runHref(run, 'log')}
                          data-testid="approval-log"
                          aria-label={logLabel}
                          title={logLabel}
                        >
                          <Logs aria-hidden />
                        </Link>
                      </Button>
                      <Button asChild variant="outline" size="sm">
                        <Link
                          ref={matches.length === 1 ? onlyMatch : undefined}
                          data-testid="approval-open"
                          to={href}
                          aria-describedby={actionHint}
                        >
                          {t('approvals.viewRun')}
                          <ChevronRight aria-hidden />
                        </Link>
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </>
  );
}

export default function ApprovalsPage(): React.ReactElement {
  const { t, ts } = useI18n();
  const client = useClient();
  const appBarContext = React.useContext(AppBarContext);
  const remoteNode = appBarContext.selectedRemoteNode?.trim() || 'local';
  const workspaceQuery = React.useMemo(
    () => workspaceSelectionQuery(appBarContext.workspaceSelection),
    [appBarContext.workspaceSelection]
  );
  const { project } = useProjectQuery();
  const visible = usePageVisible();
  const {
    runs,
    supportsRecords,
    scopeKey,
    error,
    isLoading,
    isLoadingMore,
    loadMoreError,
    hasMore,
    refresh,
    loadMore,
  } = useWaitingRuns(client, remoteNode, workspaceQuery, project, visible);

  React.useEffect(() => {
    appBarContext.setTitle(t('approvals.title'));
  }, [appBarContext, t]);

  const runHref = React.useCallback(
    (run: WaitingRun, dock: 'actions' | 'log' = 'actions'): string =>
      projectLink(
        buildDAGRunPageURL({
          rootDAGRunName: run.name,
          rootDAGRunId: run.dagRunId,
          remoteNode,
          workspace: workspaceQuery.workspace,
          // The run page's Actions dock holds the approval detail.
          dock,
        }),
        project ?? ''
      ),
    [remoteNode, workspaceQuery.workspace, project]
  );

  const [version, bump] = React.useReducer((n: number) => n + 1, 0);
  const refreshAll = () => {
    refresh();
    bump();
  };
  const other = runs.filter(
    (r) => !r.approvals?.some((a) => a.outcome === 'pending')
  );
  const scopeNote = t('approvals.scopeNote');
  const showWorkspace = workspaceQuery.workspace === WorkspaceKind.all;

  let content: React.ReactNode;
  if (supportsRecords) {
    content = (
      <>
        {error && <InlineLoadError error={error} onRetry={refreshAll} />}
        <ApprovalCenter
          key={scopeKey}
          scope={{ project, remoteNode, ...workspaceQuery }}
          waiting={runs}
          refresh={refreshAll}
          version={version}
          runHref={runHref}
          moreWaiting={hasMore}
          loadWaiting={loadMore}
          loadingWaiting={isLoadingMore}
        />
        {loadMoreError && (
          <InlineLoadError error={loadMoreError} onRetry={loadMore} />
        )}
        {!!other.length && (
          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-muted-foreground">
              {t('review.other')} ({other.length})
            </summary>
            <WaitingQueue
              key={scopeKey}
              runs={other}
              runHref={runHref}
              hasMore={false}
              showWorkspace={showWorkspace}
            />
          </details>
        )}
      </>
    );
  } else if (runs.length === 0 && error) {
    content = (
      <LoadErrorState
        title={t('approvals.loadError')}
        error={error}
        onRetry={refresh}
      />
    );
  } else if (runs.length === 0 && isLoading) {
    content = (
      <p className="py-8 text-center text-sm text-muted-foreground">
        {t('common.loading')}
      </p>
    );
  } else if (runs.length === 0) {
    content = <EmptyState icon={<Hourglass />} title={t('approvals.empty')} />;
  } else {
    content = (
      <>
        {error && (
          <div className="mb-2">
            <InlineLoadError error={error} onRetry={refresh} />
          </div>
        )}
        <WaitingQueue
          key={scopeKey}
          runs={runs}
          runHref={runHref}
          hasMore={hasMore}
          showWorkspace={showWorkspace}
        />
        {hasMore && (
          <div className="mt-3 flex justify-center">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isLoadingMore}
              onClick={() => void loadMore()}
            >
              {isLoadingMore ? t('common.loading') : t('approvals.loadMore')}
            </Button>
          </div>
        )}
        {loadMoreError && (
          <div className="mt-2">
            <InlineLoadError
              error={loadMoreError}
              onRetry={() => void loadMore()}
            />
          </div>
        )}
      </>
    );
  }

  return (
    <div className="@container flex h-full min-w-0 flex-col gap-4 overflow-hidden">
      <div className="flex flex-col gap-1">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <Title>{t('approvals.title')}</Title>
            <div
              data-testid="approval-scope"
              className="flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground [overflow-wrap:anywhere]"
            >
              {project && (
                <span>
                  {ts('Project')}{' '}
                  <bdi className="font-mono text-foreground">{project}</bdi>
                </span>
              )}
              {remoteNode !== 'local' && (
                <span>
                  {ts('Review environment')}{' '}
                  <bdi className="font-mono text-foreground">{remoteNode}</bdi>
                </span>
              )}
              <bdi>
                {showWorkspace
                  ? ts('All workspaces')
                  : workspaceQuery.workspace === WorkspaceKind.default
                    ? t('common.defaultWorkspace')
                    : workspaceQuery.workspace}
              </bdi>
            </div>
          </div>
          <RefreshButton onRefresh={refreshAll} isLoading={isLoading} />
        </div>
        {!supportsRecords && (
          <p className="text-sm text-muted-foreground" title={scopeNote}>
            {ts(
              'Open a run to check the waiting step and whether approval is required.'
            )}
          </p>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">{content}</div>
    </div>
  );
}
