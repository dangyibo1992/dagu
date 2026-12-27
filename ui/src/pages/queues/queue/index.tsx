// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  ArrowLeft,
  AlertTriangle,
  Search,
  X,
  CheckCircle2,
  Layers,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import React from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  components,
  QueueType,
  RunBackfillFilter,
  UserRole,
} from '@/api/v1/schema';
import { Input } from '@/components/ui/input';
import { useWorkspaceExecuteCheck } from '@/contexts/AuthContext';
import { findProject } from '@/lib/project';
import { roleAtLeast } from '@/lib/workspaceAccess';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { RefreshButton } from '@/components/ui/refresh-button';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useConfig } from '@/contexts/ConfigContext';
import { PeekHost } from '@/features/peek/PeekHost';
import {
  usePeekOrOpen,
  usePeekSequence,
  useRevealShownRow,
} from '@/features/peek/usePeekOrOpen';
import {
  ServiceDAGStateBadge,
  ServiceDAGStatusText,
} from '@/features/service-dags/components/ServiceDAGState';
import {
  idleServiceDAGQueue,
  ownsQueue,
} from '@/features/queues/lib/serviceDAGQueue';
import { useServiceDAGs } from '@/features/service-dags/hooks/useServiceDAGs';
import {
  formatQueuedCount,
  QueueStats,
} from '@/features/queues/components/QueueCard';
import QueueRunsTable from '@/features/queues/components/QueueRunsTable';
import RunProjectLabel from '@/features/queues/components/RunProjectLabel';
import { BackfillRunsFilter } from '@/features/backfills/components/BackfillRunsFilter';
import {
  QueueBatchResult,
  useQueueBatchDequeue,
} from '@/features/queues/hooks/useQueueBatchDequeue';
import { useQueuedItemsFeed } from '@/features/queues/hooks/useQueuedItemsFeed';
import {
  getQueueSelectionKey,
  useQueueSelection,
} from '@/features/queues/hooks/useQueueSelection';
import { otherProject } from '@/features/queues/lib/otherProject';
import { useQuery } from '@/hooks/api';
import Title from '@/components/ui/title';
import { I18nText } from '@/i18n/I18nText';
import { useI18n } from '@/i18n/I18nProvider';
import { useProjects, useRequestProject } from '@/contexts/ProjectContext';

import { I18nTemplate } from '@/i18n/I18nTemplate';
import { LoadErrorState, NotFoundState } from '@/components/PageStates';
import { isNotFoundQueryError } from '@/lib/queryErrors';

function useAutoLoadMore(
  sentinelRef: React.RefObject<HTMLDivElement | null>,
  enabled: boolean,
  onLoadMore: () => void
) {
  React.useEffect(() => {
    const element = sentinelRef.current;
    if (!element || !enabled || typeof IntersectionObserver === 'undefined') {
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          onLoadMore();
        }
      },
      { threshold: 0.1 }
    );

    observer.observe(element);
    return () => observer.disconnect();
  }, [enabled, onLoadMore, sentinelRef]);
}

function decodeQueueName(rawName: string | undefined): string {
  if (!rawName) {
    return '';
  }
  try {
    return decodeURIComponent(rawName);
  } catch {
    return rawName;
  }
}

function queueRefreshToken(
  queue: components['schemas']['Queue'] | undefined
): string {
  if (!queue) {
    return '';
  }
  return JSON.stringify({
    name: queue.name,
    queuedCount: queue.queuedCount,
    running: (queue.running ?? []).map(
      (dagRun) =>
        `${dagRun.project ?? ''}:${dagRun.name}:${dagRun.dagRunId}:${dagRun.status}`
    ),
  });
}

type QueueRun = components['schemas']['DAGRunSummary'];

function QueueDetailsPage() {
  const canExecute = useWorkspaceExecuteCheck();
  const { permissions, authMode } = useConfig();
  const { ts } = useI18n();
  const pageProject = useRequestProject();
  const { projects, enabled: projectsEnabled } = useProjects();
  const [search, setSearch] = React.useState('');
  const query = search.trim().toLowerCase();
  const searchRef = React.useRef<HTMLInputElement>(null);
  // A shared queue can include runs owned by other visible projects. Their
  // role is independent of the one in the project currently being viewed.
  const canSelect = React.useCallback(
    (run: QueueRun) => {
      const project = otherProject(run, pageProject);
      if (project && projectsEnabled && authMode === 'builtin') {
        const owner = findProject(projects, project);
        return (
          owner?.state === 'active' &&
          roleAtLeast(owner.role, UserRole.operator)
        );
      }
      return canExecute(run.workspace);
    },
    [authMode, canExecute, pageProject, projects, projectsEnabled]
  );
  const canDequeue = permissions.runDags;
  const { name } = useParams();
  const queueName = React.useMemo(() => decodeQueueName(name), [name]);
  const appBarContext = React.useContext(AppBarContext);
  const remoteNode = appBarContext.selectedRemoteNode || 'local';
  const peekOrOpen = usePeekOrOpen(remoteNode);
  const sentinelRef = React.useRef<HTMLDivElement>(null);
  const { serviceDAGs } = useServiceDAGs();

  React.useEffect(() => {
    appBarContext.setTitle(
      queueName ? ts('Queue {name}', { name: queueName }) : ts('Queue')
    );
  }, [appBarContext, queueName, ts]);

  const {
    data: fetchedQueue,
    error,
    isLoading,
    isValidating,
    mutate,
  } = useQuery(
    '/queues/{name}',
    queueName
      ? {
          params: {
            path: { name: queueName },
            query: {
              remoteNode,
            },
          },
        }
      : null,
    {
      refreshInterval: 3000,
      keepPreviousData: true,
      revalidateIfStale: false,
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
    }
  );

  // A global queue that has the name of a service DAG does not belong to it.
  // The server lists a DAG queue only while a run is alive or waiting, so for a
  // service DAG that is between two runs the queue is missing, and the page
  // shows it as idle.
  const owner = serviceDAGs.find(
    (candidate) => ownsQueue(candidate) && candidate.name === queueName
  );
  const dag = fetchedQueue
    ? fetchedQueue.type === QueueType.dag_based
      ? owner
      : undefined
    : error && isNotFoundQueryError(error)
      ? owner
      : undefined;
  const queue =
    fetchedQueue ?? (dag ? idleServiceDAGQueue(dag.name) : undefined);
  const refreshToken = React.useMemo(() => queueRefreshToken(queue), [queue]);
  const mayHaveQueuedItems =
    (queue?.queuedCount ?? 0) > 0 || queue?.queuedCountCapped === true;
  const [backfillFilter, setBackfillFilter] = React.useState(
    RunBackfillFilter.all
  );
  const {
    items: queuedItems,
    error: queuedItemsError,
    hasMore,
    isLoading: isQueuedItemsLoading,
    isLoadingMore,
    loadMore,
    reload,
  } = useQueuedItemsFeed({
    enabled: mayHaveQueuedItems,
    queueName,
    refreshToken,
    backfill: backfillFilter,
  });

  const visibleItems = React.useMemo(
    () =>
      query
        ? queuedItems.filter(
            (run) =>
              run.name.toLowerCase().includes(query) ||
              run.dagRunId.toLowerCase().includes(query)
          )
        : queuedItems,
    [query, queuedItems]
  );
  const selectableItems = React.useMemo(
    () => visibleItems.filter(canSelect),
    [visibleItems, canSelect]
  );
  const readOnlyCount = visibleItems.length - selectableItems.length;
  const handleLoadMore = React.useCallback(() => {
    void loadMore();
  }, [loadMore]);

  useAutoLoadMore(
    sentinelRef,
    !query && hasMore && !isLoadingMore && !queuedItemsError,
    handleLoadMore
  );

  const {
    clearSelection,
    isSelected,
    replaceSelection,
    selectAllLoaded,
    selectedRuns,
    toggleSelection,
  } = useQueueSelection(selectableItems);
  const selectedCount = selectedRuns.length;
  const changeSearch = (value: string) => {
    if (query !== value.trim().toLowerCase()) clearSelection();
    setSearch(value);
  };
  const clearSearch = () => {
    changeSearch('');
    searchRef.current?.focus();
  };

  const {
    activeBatch,
    closeDialog,
    isRunning,
    openBatchDialog,
    phase,
    progress,
    submitBatchDequeue,
  } = useQueueBatchDequeue({
    onActionComplete: async () => {
      await Promise.all([mutate(), reload()]);
    },
    onReplaceSelection: replaceSelection,
    selectedRuns,
  });

  React.useEffect(() => {
    if (!canDequeue) {
      clearSelection();
      if (phase !== null) {
        closeDialog();
      }
    }
  }, [canDequeue, clearSelection, closeDialog, phase]);

  const handleRefresh = React.useCallback(async () => {
    await Promise.all([mutate(), reload()]);
  }, [mutate, reload]);

  // A run opens over the queue; the overlay steps through the queued runs.
  const handleDAGRunClick = React.useCallback(
    (
      dagRun: components['schemas']['DAGRunSummary'],
      event?: { ctrlKey?: boolean; metaKey?: boolean }
    ) => {
      peekOrOpen({ dag: dagRun.name, run: dagRun.dagRunId }, event);
    },
    [peekOrOpen]
  );
  useRevealShownRow();
  usePeekSequence(
    [...(queue?.running ?? []), ...visibleItems]
      .filter((dagRun) => !otherProject(dagRun, pageProject))
      .map((dagRun) => ({
        dag: dagRun.name,
        run: dagRun.dagRunId,
      }))
  );

  const headerCheckboxState =
    selectableItems.length === 0
      ? false
      : selectedCount === selectableItems.length
        ? true
        : selectedCount > 0
          ? 'indeterminate'
          : false;

  const selectionSummary =
    canDequeue && selectedCount > 0
      ? ts('{selected} selected of {loaded} loaded', {
          selected: selectedCount,
          loaded: queuedItems.length,
        })
      : ts('{count} loaded', { count: queuedItems.length });

  const totalBatchCount = activeBatch?.snapshot.length ?? 0;
  const staleBatch = React.useMemo(() => {
    if (phase !== 'confirm' || !activeBatch) return false;
    const available = new Set(selectableItems.map(getQueueSelectionKey));
    return activeBatch.snapshot.some(
      (item) => !available.has(getQueueSelectionKey(item))
    );
  }, [activeBatch, phase, selectableItems]);
  const isDialogLocked = phase === 'running' || progress.isRefreshing;
  const isProcessing = phase === 'running' || phase === 'complete';

  const renderResultDetails = (result: QueueBatchResult): React.JSX.Element => {
    if (!result.ok) {
      return (
        <div className="mt-2 text-sm text-error">
          {result.error && ts(result.error)}
        </div>
      );
    }

    return (
      <div className="mt-2 text-sm text-muted-foreground">
        {ts(result.message ?? 'Dequeue request accepted.')}
      </div>
    );
  };

  if (!queueName) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="space-y-3 text-center">
          <Layers className="mx-auto h-10 w-10 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            <I18nText text={'Queue name is missing.'} />
          </p>
          <Button variant="outline" asChild>
            <Link to="/queues">
              <I18nText text={'Back to queues'} />
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  if (error && !queue) {
    if (isNotFoundQueryError(error)) {
      return (
        <NotFoundState
          title={ts('Queue not found')}
          description={
            <I18nTemplate
              text="No queue named {name} exists."
              values={{ name: <code>{queueName}</code> }}
            />
          }
          action={{ to: '/queues', label: ts('Back to queues') }}
        />
      );
    }
    return (
      <LoadErrorState
        title={ts('Failed to load queue details')}
        error={error}
        onRetry={() => void handleRefresh()}
      />
    );
  }

  return (
    <>
      <div className="@container flex h-full min-w-0 flex-col gap-3 overflow-hidden">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link to="/queues">
                <ArrowLeft aria-hidden className="size-4" />
                <I18nText text={'Back'} />
              </Link>
            </Button>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Title className="min-w-0 text-xl [overflow-wrap:anywhere]">
                {queue?.name || queueName}
              </Title>
              {dag && (
                <Link
                  to={`/dags/${encodeURIComponent(dag.fileName)}`}
                  className="flex items-center gap-2 rounded-md px-1.5 py-0.5 text-sm text-muted-foreground transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ServiceDAGStateBadge state={dag.state} />
                  <ServiceDAGStatusText dag={dag} />
                </Link>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <RefreshButton onRefresh={handleRefresh} />
          </div>
        </div>

        {queue ? (
          <QueueStats detail queue={queue} service={!!dag} />
        ) : (
          isLoading && (
            <span className="text-sm text-muted-foreground">
              {ts('Loading...')}
            </span>
          )
        )}
        <div className="flex-1 min-h-0 overflow-auto space-y-4 pr-1">
          <section className="rounded-lg border bg-card">
            <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
              <h2 className="text-sm font-semibold">
                {ts('Running ({count})', { count: queue?.runningCount || 0 })}
              </h2>
              {isValidating && queue && (
                <span className="text-xs text-muted-foreground">
                  {ts('Refreshing...')}
                </span>
              )}
            </div>
            <div className="p-2">
              {queue && queue.running.length > 0 ? (
                <QueueRunsTable
                  items={queue.running}
                  onDAGRunClick={handleDAGRunClick}
                />
              ) : (
                <div className="rounded-md border border-dashed px-3 py-4 text-sm text-muted-foreground">
                  <I18nText text={'No runs are executing in this queue.'} />
                </div>
              )}
            </div>
          </section>

          <section
            data-testid="queue-waiting"
            className="rounded-lg border bg-card"
          >
            <div className="border-b px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-sm font-semibold">
                    {ts('Queued ({count})', {
                      count: formatQueuedCount(
                        queue?.queuedCount || 0,
                        queue?.queuedCountCapped === true
                      ),
                    })}
                  </h2>
                  <span
                    aria-live="polite"
                    className="flex flex-wrap items-center gap-x-2 text-xs tabular-nums text-muted-foreground"
                  >
                    {(!query || selectedCount > 0) && (
                      <span
                        className={
                          selectedCount > 0
                            ? 'font-medium text-foreground'
                            : undefined
                        }
                      >
                        {selectionSummary}
                      </span>
                    )}
                    {query && (
                      <span>
                        {ts('{matches} matches in {loaded} loaded', {
                          matches: visibleItems.length,
                          loaded: queuedItems.length,
                        })}
                      </span>
                    )}
                    {canDequeue && readOnlyCount > 0 && (
                      <span>
                        {ts('{count} read-only', { count: readOnlyCount })}
                      </span>
                    )}
                  </span>
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <div className="relative min-w-0 flex-1 basis-56 @3xl:basis-auto @3xl:w-80">
                    <Search
                      aria-hidden
                      className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                      ref={searchRef}
                      data-testid="queue-loaded-search"
                      value={search}
                      type="search"
                      className="h-8 pl-7 pr-7 text-xs [&::-webkit-search-cancel-button]:hidden"
                      aria-label={ts(
                        'Search loaded runs by workflow or run ID'
                      )}
                      placeholder={ts(
                        'Search loaded runs by workflow or run ID'
                      )}
                      onChange={(event) =>
                        changeSearch(event.currentTarget.value)
                      }
                      onKeyDown={(event) => {
                        if (
                          event.key === 'Escape' &&
                          search &&
                          !event.nativeEvent.isComposing
                        ) {
                          event.preventDefault();
                          event.stopPropagation();
                          clearSearch();
                        }
                      }}
                    />
                    {search && (
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={ts('Clear search (Esc)')}
                        className="absolute right-0 top-0 size-8"
                        onClick={clearSearch}
                      >
                        <X aria-hidden />
                      </Button>
                    )}
                  </div>
                  <BackfillRunsFilter
                    value={backfillFilter}
                    onChange={(value) => {
                      clearSelection();
                      setBackfillFilter(value);
                    }}
                    className="h-8 w-full text-xs @xl:w-[180px]"
                  />
                </div>
                {canDequeue && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      data-testid="queue-select-visible"
                      size="sm"
                      variant="outline"
                      onClick={selectAllLoaded}
                      disabled={selectableItems.length === 0 || isRunning}
                    >
                      {query
                        ? ts('Select matching runs')
                        : ts('Select all loaded')}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={clearSelection}
                      disabled={selectedCount === 0 || isRunning}
                    >
                      <I18nText text={'Clear selection'} />
                    </Button>
                    <Button
                      size="sm"
                      data-testid="queue-dequeue-selected"
                      onClick={openBatchDialog}
                      disabled={selectedCount === 0 || isRunning}
                    >
                      <Trash2 aria-hidden className="h-3.5 w-3.5" />
                      <span className="ml-1">
                        <I18nText text={'Dequeue selected'} />
                      </span>
                      {selectedCount > 0 && (
                        <span
                          aria-hidden
                          className="rounded bg-background/20 px-1.5 tabular-nums"
                        >
                          {selectedCount}
                        </span>
                      )}
                    </Button>
                  </div>
                )}
              </div>
            </div>

            <div className="p-2">
              {isQueuedItemsLoading && queuedItems.length === 0 ? (
                <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
                  <I18nText text={'Loading queued items...'} />
                </div>
              ) : queuedItems.length > 0 ? (
                <>
                  {visibleItems.length === 0 ? (
                    <div className="flex flex-wrap items-center justify-center gap-2 rounded-md border border-dashed px-3 py-4 text-sm text-muted-foreground">
                      <span>{ts('No matches in loaded runs')}</span>
                      <Button size="xs" variant="outline" onClick={clearSearch}>
                        {ts('Clear filter')}
                      </Button>
                    </div>
                  ) : (
                    <QueueRunsTable
                      items={visibleItems}
                      canSelect={canSelect}
                      selectionLabel={
                        query ? ts('Select matching runs') : undefined
                      }
                      onDAGRunClick={handleDAGRunClick}
                      selectable={canDequeue}
                      disableSelection={isRunning}
                      headerCheckboxState={headerCheckboxState}
                      isSelected={isSelected}
                      onToggleAll={(checked) => {
                        if (checked) {
                          selectAllLoaded();
                          return;
                        }
                        clearSelection();
                      }}
                      onToggleSelection={(dagRun) =>
                        toggleSelection({
                          name: dagRun.name,
                          dagRunId: dagRun.dagRunId,
                          project: dagRun.project,
                        })
                      }
                      showQueuedAt
                    />
                  )}

                  {queuedItemsError && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-error/30 bg-error-muted px-3 py-2 text-sm text-error">
                      <span>{ts(queuedItemsError)}</span>
                      <Button size="sm" variant="outline" onClick={reload}>
                        <I18nText text={'Retry'} />
                      </Button>
                    </div>
                  )}

                  {isLoadingMore && (
                    <div className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      <I18nText text={'Loading more queued items...'} />
                    </div>
                  )}

                  {hasMore && !queuedItemsError && !isLoadingMore && (
                    <div ref={sentinelRef} className="mt-2 flex justify-center">
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={handleLoadMore}
                      >
                        {ts('Load more')}
                      </Button>
                    </div>
                  )}

                  {!hasMore && (
                    <div className="mt-3 text-xs text-muted-foreground">
                      <I18nText text={'End of queued items'} />
                    </div>
                  )}
                </>
              ) : mayHaveQueuedItems ? (
                <div className="space-y-3 rounded-md border border-dashed px-3 py-4 text-sm text-muted-foreground">
                  <div>
                    <I18nText
                      text={
                        'No visible queued items were returned for this queue.'
                      }
                    />
                  </div>
                  {queuedItemsError && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span>{ts(queuedItemsError)}</span>
                      <Button size="sm" variant="outline" onClick={reload}>
                        <I18nText text={'Retry'} />
                      </Button>
                    </div>
                  )}
                  {!queuedItemsError && hasMore && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleLoadMore}
                      disabled={isLoadingMore}
                    >
                      {isLoadingMore && (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      )}
                      {isLoadingMore ? (
                        <I18nText text={'Scanning...'} />
                      ) : (
                        <I18nText text={'Continue scanning'} />
                      )}
                    </Button>
                  )}
                </div>
              ) : (
                <div className="rounded-md border border-dashed px-3 py-4 text-sm text-muted-foreground">
                  <I18nText text={'No queued items in this queue.'} />
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      <Dialog
        open={canDequeue && phase !== null}
        onOpenChange={(open) => {
          if (!open) {
            closeDialog();
          }
        }}
      >
        <DialogContent
          hideCloseButton
          data-testid="queue-dequeue-dialog"
          className="flex min-w-0 max-h-[90dvh] w-[calc(100%-1.5rem)] flex-col overflow-y-auto rounded-xl p-4 sm:max-w-2xl sm:p-5 [overflow-wrap:anywhere]"
          onPointerDownOutside={(event) => {
            if (isDialogLocked) {
              event.preventDefault();
            }
          }}
          onEscapeKeyDown={(event) => {
            if (isDialogLocked) {
              event.preventDefault();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>
              <I18nText text={'Dequeue selected'} />
            </DialogTitle>
            <DialogDescription>
              {phase === 'confirm'
                ? ts('Review the queue and selected runs')
                : ts('Dequeue progress')}
            </DialogDescription>
          </DialogHeader>

          {phase === 'confirm' && activeBatch && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 rounded-md border bg-muted/30 px-3 py-2 text-sm">
                <span className="text-muted-foreground">{ts('Queue')}</span>
                <bdi className="font-medium">{queueName}</bdi>
                <bdi className="ml-auto font-mono text-xs text-muted-foreground">
                  {activeBatch.remoteNode}
                </bdi>
              </div>
              <p className="text-sm">
                {ts(
                  'Only the listed runs will be removed from the queue. Runs already in progress will continue.'
                )}
              </p>
              {staleBatch && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-md border p-3 text-sm"
                >
                  <AlertTriangle
                    aria-hidden
                    className="mt-0.5 size-4 shrink-0"
                  />
                  {ts(
                    'Some selected runs are no longer available. Close this dialog and review the selection.'
                  )}
                </div>
              )}
              <div className="max-h-[34dvh] divide-y overflow-y-auto rounded-md border">
                {activeBatch.snapshot.map((dagRun) => (
                  <div
                    key={getQueueSelectionKey(dagRun)}
                    className="p-2.5 text-sm"
                  >
                    <div className="font-medium">
                      {dagRun.name}
                      <RunProjectLabel dagRun={dagRun} />
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">
                      {dagRun.dagRunId}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {isProcessing && activeBatch && (
            <div className="space-y-4">
              <div className="rounded-md border bg-muted/20 p-4">
                <div className="flex items-start gap-3">
                  {isDialogLocked ? (
                    <RefreshCw className="mt-0.5 h-5 w-5 animate-spin text-muted-foreground" />
                  ) : progress.failureCount || progress.refreshError ? (
                    <AlertTriangle className="mt-0.5 size-5 shrink-0" />
                  ) : (
                    <CheckCircle2 className="mt-0.5 size-5 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="text-sm font-medium text-foreground">
                      {phase === 'running' ? (
                        <I18nText text={'Submitting requests...'} />
                      ) : progress.isRefreshing ? (
                        <I18nText text={'Refreshing queue data...'} />
                      ) : (
                        <I18nText text={'Finished submitting requests'} />
                      )}
                    </div>
                    <div
                      role="progressbar"
                      aria-label={ts('Dequeue progress')}
                      aria-valuemin={0}
                      aria-valuenow={progress.processedCount}
                      aria-valuemax={totalBatchCount}
                      className="h-1 overflow-hidden rounded-full bg-muted"
                    >
                      <div
                        className="h-full bg-foreground"
                        style={{
                          width:
                            (100 * progress.processedCount) / totalBatchCount +
                            '%',
                        }}
                      />
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span className="font-mono tabular-nums">
                        {progress.processedCount}/{totalBatchCount}{' '}
                        <I18nText text={'processed'} />
                      </span>
                      <span>
                        {progress.successCount} <I18nText text={'succeeded'} />
                      </span>
                      <span>
                        {progress.skippedCount} <I18nText text={'skipped'} />
                      </span>
                      <span>
                        {progress.failureCount} <I18nText text={'failed'} />
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-md border bg-muted/20 p-3">
                <div className="mb-1 text-xs font-medium text-muted-foreground">
                  <I18nText text={'Current item'} />
                </div>
                {progress.currentItem ? (
                  <>
                    <div className="font-medium">
                      {progress.currentItem.name}
                      <RunProjectLabel dagRun={progress.currentItem} />
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">
                      {progress.currentItem.dagRunId}
                    </div>
                  </>
                ) : (
                  <div className="text-sm text-muted-foreground">
                    {progress.isRefreshing ? (
                      <I18nText text={'Refreshing the queue detail page'} />
                    ) : (
                      <I18nText text={'All requests have been submitted'} />
                    )}
                  </div>
                )}
              </div>

              {progress.refreshError && (
                <div className="rounded-md border border-error/30 bg-error-muted p-3 text-sm text-error">
                  {ts(progress.refreshError)}
                </div>
              )}

              <div className="rounded-md border">
                <div className="border-b px-3 py-2 text-xs font-medium text-muted-foreground">
                  <I18nText text={'Results'} />
                </div>
                <div className="min-h-40 max-h-[45vh] space-y-3 overflow-y-auto p-3">
                  {progress.results.length === 0 ? (
                    <div className="flex min-h-32 items-center justify-center text-sm text-muted-foreground">
                      <I18nText
                        text={
                          'Results will appear here as each request finishes.'
                        }
                      />
                    </div>
                  ) : (
                    progress.results.map((result, index) => (
                      <div
                        key={`${result.name}-${result.dagRunId}-${index}`}
                        className="rounded-md border p-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-medium">
                              {result.name}
                              <RunProjectLabel dagRun={result} />
                            </div>
                            <div className="font-mono text-xs text-muted-foreground">
                              {result.dagRunId}
                            </div>
                          </div>
                          <div
                            className={
                              result.ok
                                ? 'text-xs font-medium text-success'
                                : 'text-xs font-medium text-error'
                            }
                          >
                            {result.ok ? (
                              result.skipped ? (
                                <I18nText text={'Skipped'} />
                              ) : (
                                <I18nText text={'Succeeded'} />
                              )
                            ) : (
                              <I18nText text={'Failed'} />
                            )}
                          </div>
                        </div>
                        {renderResultDetails(result)}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            {canDequeue && phase === 'confirm' && activeBatch && (
              <>
                <Button variant="outline" onClick={closeDialog}>
                  <I18nText text={'Cancel'} />
                </Button>
                <Button disabled={staleBatch} onClick={submitBatchDequeue}>
                  {ts(
                    activeBatch.snapshot.length === 1
                      ? 'Dequeue {count} Run'
                      : 'Dequeue {count} Runs',
                    { count: activeBatch.snapshot.length }
                  )}
                </Button>
              </>
            )}
            {(phase === 'running' || progress.isRefreshing) && (
              <Button disabled>
                <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                {phase === 'running' ? (
                  <I18nText text={'Submitting...'} />
                ) : (
                  <I18nText text={'Refreshing...'} />
                )}
              </Button>
            )}
            {phase === 'complete' && !progress.isRefreshing && (
              <Button variant="outline" onClick={closeDialog}>
                <I18nText text={'Close'} />
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function QueueDetails() {
  const { name } = useParams();
  const { selectedRemoteNode } = React.useContext(AppBarContext);
  const project = useRequestProject();
  // Reset the feed, selection and open confirmation when their scope changes.
  return (
    <PeekHost key={JSON.stringify([name, selectedRemoteNode, project])}>
      <QueueDetailsPage />
    </PeekHost>
  );
}

export default QueueDetails;
