// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Hourglass } from 'lucide-react';
import * as React from 'react';
import { Link } from 'react-router-dom';
import { components, paths, Status } from '@/api/v1/schema';
import {
  EmptyState,
  InlineLoadError,
  LoadErrorState,
} from '@/components/PageStates';
import { Button } from '@/components/ui/button';
import { RefreshButton } from '@/components/ui/refresh-button';
import RelativeTime from '@/components/ui/relative-time';
import StatusChip from '@/components/ui/status-chip';
import Title from '@/components/ui/title';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useProjectQuery } from '@/contexts/ProjectContext';
import { mergeUniqueDAGRuns } from '@/features/dag-runs/hooks/dagRunPagination';
import { buildDAGRunPageURL } from '@/features/dag-runs/lib/dagRunUrls';
import { useClient } from '@/hooks/api';
import { useDAGRunsListSSE } from '@/hooks/useDAGRunsListSSE';
import { usePageVisible } from '@/hooks/usePageVisible';
import { useI18n } from '@/i18n/I18nProvider';
import dayjs from '@/lib/dayjs';
import { isUnsetTime } from '@/lib/dagRunTiming';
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
  signal: AbortSignal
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
        : 'Failed to load DAG runs';
    throw new Error(message);
  }
  return (response.data ?? { dagRuns: [] }) as DAGRunsPageResponse;
}

type WaitingRunsState = {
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
  const query = React.useMemo<DAGRunListQuery>(
    () => ({
      status: [Status.Waiting],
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
    { status: [Status.Waiting], ...workspaceQuery },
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
    const timer = setInterval(refresh, FALLBACK_INTERVAL_MS);
    return () => clearInterval(timer);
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
        const page = await fetchWaitingPage(client, query, controller.signal);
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
  }, [client, query, scopeKey, visible, reloadTick]);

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
        controller.signal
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

/**
 * The light approval center: the loaded waiting runs of the current scope,
 * oldest wait first, each with a link into the run page where the approval
 * detail and the confirmation live. The run list cannot tell an approval wait
 * from any other waiting input or name the waiting step, so every entry is
 * marked as needing verification and step details stay in the run page. No
 * approval actions, batches, or new permissions here.
 */
export default function ApprovalsPage(): React.ReactElement {
  const { t } = useI18n();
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
    (run: WaitingRun): string =>
      projectLink(
        buildDAGRunPageURL({
          rootDAGRunName: run.name,
          rootDAGRunId: run.dagRunId,
          remoteNode,
          workspace: workspaceQuery.workspace,
          // The run page's Actions dock holds the approval detail.
          dock: 'actions',
        }),
        project ?? ''
      ),
    [remoteNode, workspaceQuery.workspace, project]
  );

  const scopeNote = t('approvals.scopeNote');
  const showWorkspace = workspaceQuery.workspace === WorkspaceKind.all;

  let content: React.ReactNode;
  if (runs.length === 0 && error) {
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
    content = (
      <EmptyState
        icon={<Hourglass />}
        title={t('approvals.empty')}
        description={scopeNote}
      />
    );
  } else {
    content = (
      <>
        {error && (
          <div className="mb-2">
            <InlineLoadError error={error} onRetry={refresh} />
          </div>
        )}
        <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <p>{t('approvals.count', { count: runs.length })}</p>
          {hasMore && <p>{t('approvals.moreNote')}</p>}
        </div>
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="py-1 pr-3 font-medium">
                {t('approvals.workflow')}
              </th>
              <th className="py-1 pr-3 font-medium">{t('approvals.run')}</th>
              <th className="py-1 pr-3 font-medium">{t('approvals.step')}</th>
              <th className="py-1 pr-3 font-medium">{t('common.status')}</th>
              <th className="py-1 pr-3 font-medium">
                {t('approvals.waitingTime')}
              </th>
              {showWorkspace && (
                <th className="py-1 pr-3 font-medium">
                  {t('common.workspace')}
                </th>
              )}
              <th className="py-1 pr-3 font-medium">{t('common.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => {
              const waitKnown = waitingStartedAtMs(run) !== null;
              return (
                <tr
                  key={`${run.name}/${run.dagRunId}`}
                  className="border-t border-border"
                >
                  <td className="py-1 pr-3">
                    <Link
                      to={runHref(run)}
                      className="text-foreground underline-offset-2 hover:underline"
                    >
                      {run.name}
                    </Link>
                    <span className="ml-1.5 rounded bg-muted px-1 py-0.5 align-middle text-[10px] text-muted-foreground">
                      {t('approvals.toVerify')}
                    </span>
                  </td>
                  <td className="py-1 pr-3 font-mono text-xs text-muted-foreground">
                    {run.dagRunId}
                  </td>
                  <td className="py-1 pr-3 text-xs text-muted-foreground">
                    {t('approvals.stepInRun')}
                  </td>
                  <td className="py-1 pr-3">
                    <StatusChip status={run.status} size="xs">
                      {run.statusLabel}
                    </StatusChip>
                  </td>
                  <td className="py-1 pr-3 text-xs text-muted-foreground">
                    {waitKnown ? (
                      <RelativeTime timestamp={run.finishedAt} fallback="—" />
                    ) : (
                      t('approvals.waitingUnknown')
                    )}
                  </td>
                  {showWorkspace && (
                    <td className="py-1 pr-3 text-xs text-muted-foreground">
                      {run.workspace || '—'}
                    </td>
                  )}
                  <td className="py-1 pr-3">
                    <Link
                      to={runHref(run)}
                      className="text-xs text-primary underline-offset-2 hover:underline"
                    >
                      {t('approvals.viewRun')}
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {hasMore && (
          <div className="mt-3 flex justify-center">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isLoadingMore}
              onClick={() => void loadMore()}
            >
              {isLoadingMore
                ? t('common.loading')
                : t('approvals.loadMore')}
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
    <div className="flex h-full flex-col gap-4 overflow-hidden">
      <div className="flex flex-col gap-1">
        <div className="flex items-start justify-between gap-2">
          <Title>{t('approvals.title')}</Title>
          <RefreshButton onRefresh={refresh} isLoading={isLoading} />
        </div>
        <p className="text-sm text-muted-foreground">{scopeNote}</p>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">{content}</div>
    </div>
  );
}
