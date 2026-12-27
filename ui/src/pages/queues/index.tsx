// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  ArrowDownWideNarrow,
  Layers,
  Search,
  X,
  PauseCircle,
} from 'lucide-react';
import React from 'react';
import { components } from '../../api/v1/schema';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { ToggleButton, ToggleGroup } from '@/components/ui/toggle-group';
import { Input } from '@/components/ui/input';
import { RefreshButton } from '@/components/ui/refresh-button';
import { AppBarContext } from '../../contexts/AppBarContext';
import { useSearchState } from '../../contexts/SearchStateContext';
import { useSchedulerPause } from '@/hooks/useSchedulerPause';
import { queueLoad } from '@/features/queues/components/QueueCard';
import QueueList, {
  type QueueOrder,
} from '../../features/queues/components/QueueList';
import { countIdleServiceDAGQueues } from '../../features/queues/lib/serviceDAGQueue';
import { useServiceDAGs } from '../../features/service-dags/hooks/useServiceDAGs';
import { useQuery } from '../../hooks/api';
import { useQueuesListSSE } from '../../hooks/useQueuesListSSE';
import {
  sseFallbackOptions,
  useSSECacheSync,
} from '../../hooks/useSSECacheSync';
import Title from '@/components/ui/title';
import { I18nText } from '@/i18n/I18nText';
import { useI18n } from '@/i18n/I18nProvider';

const activities = [
  ['all', 'All'],
  ['queued', 'With queued runs'],
  ['running', 'Running'],
  ['full', 'At capacity'],
] as const;
type Activity = (typeof activities)[number][0];

function Queues() {
  const { t, ts } = useI18n();
  const appBarContext = React.useContext(AppBarContext);
  const searchState = useSearchState();
  const [activity, setActivity] = React.useState<Activity>('all');
  const [order, setOrder] = React.useState<QueueOrder>('name');
  const { paused } = useSchedulerPause();
  const remoteKey = appBarContext.selectedRemoteNode || 'local';

  type QueueFilters = {
    searchText: string;
  };

  function areQueueFiltersEqual(a: QueueFilters, b: QueueFilters): boolean {
    return a.searchText === b.searchText;
  }

  const defaultFilters = React.useMemo<QueueFilters>(
    () => ({
      searchText: '',
    }),
    []
  );

  const [searchText, setSearchText] = React.useState(defaultFilters.searchText);

  const currentFilters = React.useMemo<QueueFilters>(
    () => ({
      searchText,
    }),
    [searchText]
  );

  const currentFiltersRef = React.useRef(currentFilters);
  React.useEffect(() => {
    currentFiltersRef.current = currentFilters;
  }, [currentFilters]);

  const lastPersistedFiltersRef = React.useRef<QueueFilters | null>(null);

  React.useEffect(() => {
    setActivity('all');
    const stored = searchState.readState<QueueFilters>('queues', remoteKey);
    const next = stored
      ? {
          searchText: stored.searchText ?? defaultFilters.searchText,
        }
      : defaultFilters;

    const current = currentFiltersRef.current;
    if (current && areQueueFiltersEqual(current, next)) {
      if (!stored) {
        searchState.writeState('queues', remoteKey, next);
      }
      lastPersistedFiltersRef.current = next;
      return;
    }

    setSearchText(next.searchText);
    lastPersistedFiltersRef.current = next;
    searchState.writeState('queues', remoteKey, next);
  }, [defaultFilters, remoteKey, searchState]);

  React.useEffect(() => {
    const persisted = lastPersistedFiltersRef.current;
    if (persisted && areQueueFiltersEqual(persisted, currentFilters)) {
      return;
    }
    lastPersistedFiltersRef.current = currentFilters;
    searchState.writeState('queues', remoteKey, currentFilters);
  }, [currentFilters, remoteKey, searchState]);

  React.useEffect(() => {
    appBarContext.setTitle(ts('Queues'));
  }, [appBarContext, ts]);

  const queuesSSE = useQueuesListSSE();

  const { data, error, isLoading, mutate } = useQuery(
    '/queues',
    {
      params: {
        query: {
          remoteNode: appBarContext.selectedRemoteNode || 'local',
        },
      },
    },
    sseFallbackOptions(queuesSSE, 3000)
  );
  useSSECacheSync(queuesSSE, mutate);
  const { serviceDAGs } = useServiceDAGs();

  async function handleRefresh(): Promise<void> {
    await mutate();
  }

  // Count queues matching the name before applying the activity filter.
  // Capacity is shared, but the queued and running filters only use visible runs.
  const { filteredQueues, counts, matchingServices } = React.useMemo(() => {
    const search = searchText.trim().toLowerCase();
    const matches = ({ name }: { name: string }) =>
      name.toLowerCase().includes(search);
    const named = (data?.queues ?? []).filter(matches);
    const matchingServices = serviceDAGs.filter(matches);
    const counts = {
      all: named.length + countIdleServiceDAGQueues(named, matchingServices),
      queued: 0,
      running: 0,
      full: 0,
    };
    const filteredQueues = named.filter((queue) => {
      const queued = queue.queuedCount > 0;
      const running = queue.runningCount > 0;
      const full = (queueLoad(queue) ?? 0) >= 1;
      if (queued) counts.queued++;
      if (running) counts.running++;
      if (full) counts.full++;
      return activity === 'all' || { queued, running, full }[activity];
    });
    return { filteredQueues, counts, matchingServices };
  }, [data?.queues, serviceDAGs, searchText, activity]);
  // Only a service DAG that owns its queue gets a card, and that queue has the
  // name of the DAG. A server older than the queue field leaves it out.
  const filteredServiceDAGs = React.useMemo(() => {
    if (activity !== 'all') {
      const matching = new Set(filteredQueues.map((queue) => queue.name));
      return serviceDAGs.filter((dag) => matching.has(dag.name));
    }
    return matchingServices;
  }, [serviceDAGs, matchingServices, activity, filteredQueues]);
  // The count includes the queues of service DAGs that the page draws as idle.
  const totalQueues =
    (data?.queues.length ?? 0) +
    countIdleServiceDAGQueues(data?.queues ?? [], serviceDAGs);
  const hiddenTotal =
    (data?.summary.totalHiddenRunning ?? 0) +
    (data?.summary.totalHiddenQueued ?? 0);
  const shownQueues = counts[activity];

  if (error) {
    const errorData = error as components['schemas']['Error'];
    return (
      <div className="flex h-full items-center justify-center">
        <div className="space-y-2 text-center">
          <Layers className="mx-auto h-12 w-12 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            {errorData?.message || (
              <I18nText text={'Failed to load queue information'} />
            )}
          </p>
          <Button size="sm" variant="outline" onClick={handleRefresh}>
            {ts('Retry')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-4 overflow-hidden">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Title>{ts('Queues')}</Title>
            {data?.queues && (
              <span
                role="status"
                className="rounded-md border bg-muted px-1.5 py-0.5 text-xs font-medium tabular-nums text-muted-foreground"
              >
                {shownQueues !== totalQueues
                  ? ts('{shown} of {total} queues', {
                      shown: shownQueues,
                      total: totalQueues,
                    })
                  : ts(totalQueues === 1 ? '{count} queue' : '{count} queues', {
                      count: totalQueues,
                    })}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {paused ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <PauseCircle aria-hidden className="size-4 shrink-0" />
                {ts(
                  'Scheduling is paused. Queued runs will wait until it resumes.'
                )}
              </span>
            ) : (
              ts('Concurrency limits and backlog for each queue.')
            )}
          </p>
        </div>
        <RefreshButton onRefresh={handleRefresh} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 grow basis-36 sm:max-w-xs">
          <Search
            aria-hidden
            className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="text"
            placeholder={ts('Search queues...')}
            aria-label={ts('Search queues...')}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === 'Escape' &&
                searchText &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                e.stopPropagation();
                setSearchText('');
              }
            }}
            className="h-9 px-9 text-sm"
          />
          {searchText && (
            <IconButton
              icon={X}
              size="sm"
              label={ts('Clear search (Esc)')}
              className="absolute right-1 top-1/2 -translate-y-1/2"
              onClick={() => setSearchText('')}
            />
          )}
        </div>
        <ToggleGroup
          aria-label={ts('Queue activity')}
          className="grid min-h-9 w-full grid-cols-2 sm:flex sm:w-auto sm:grow-0 sm:flex-wrap"
        >
          {activities.map(([id, label]) => (
            <ToggleButton
              key={id}
              value={id}
              groupValue={activity}
              onClick={() => setActivity(id)}
              className="h-auto min-h-8 grow gap-2 px-2.5 py-1 text-left aria-pressed:bg-foreground aria-pressed:text-background dark:aria-pressed:bg-foreground"
              aria-label={ts(label)}
            >
              {ts(label)}
              {data && (
                <span
                  data-testid={'queue-activity-' + id}
                  className="rounded bg-current/10 px-1.5 text-xs tabular-nums"
                >
                  {counts[id]}
                </span>
              )}
            </ToggleButton>
          ))}
        </ToggleGroup>
        <label className="relative ml-auto min-w-0 max-w-full max-sm:w-full">
          <ArrowDownWideNarrow
            aria-hidden
            className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <select
            data-testid="queue-sort"
            aria-label={ts('Sort queues')}
            value={order}
            onChange={(e) => setOrder(e.target.value as QueueOrder)}
            className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card pl-8 pr-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="name">{ts('Name A–Z')}</option>
            <option value="backlog">{ts('Most queued first')}</option>
            <option value="load">{ts('Highest utilization first')}</option>
          </select>
        </label>
        {hiddenTotal > 0 && (
          <span className="ml-auto text-xs text-muted-foreground">
            {t('common.runsInOtherProjects', { count: hiddenTotal })}
          </span>
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-auto p-0.5">
        {data && totalQueues > 0 && shownQueues === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-8 text-sm">
            <p className="text-muted-foreground">{ts('No matching queues')}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSearchText('');
                setActivity('all');
              }}
            >
              {ts('Clear all filters')}
            </Button>
          </div>
        ) : (
          <QueueList
            order={order}
            queues={filteredQueues}
            isLoading={isLoading && !data}
            serviceDAGs={filteredServiceDAGs}
          />
        )}
      </div>
    </div>
  );
}

export default Queues;
