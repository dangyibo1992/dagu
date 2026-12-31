import {
  Activity,
  Calendar,
  ChevronDown,
  RefreshCw,
  Server,
  TriangleAlert,
} from 'lucide-react';
import React from 'react';
import { useSearchParams } from 'react-router-dom';
import type { components } from '../../api/v1/schema';
import { Spinner } from '@/components/ui/spinner';
import Title from '@/components/ui/title';
import { Button } from '@/components/ui/button';
import { AppBarContext } from '../../contexts/AppBarContext';
import { useConfig } from '../../contexts/ConfigContext';
import WorkersSummary from '../../features/dashboard/components/WorkersSummary';
import WorkerInvites, {
  inviteBaseline,
} from '../../features/workers/components/WorkerInvites';
import { WorkerActionsHost } from '../../features/workers/components/WorkerRemoval';
import { useWorkersList } from '../../features/workers/hooks/useWorkersList';
import { isValidSample } from '../../features/system-status/metricSample';
import H2CCallers from '../../features/system-status/components/H2CCallers';
import PathsCard from '../../features/system-status/components/PathsCard';
import { useResourceHistory } from '@/features/system-status/useResourceHistory';
import {
  ResourceRangeMenu,
  resourceWindow,
} from '@/features/system-status/components/ResourceRangeMenu';
import ResourceChart from '../../features/system-status/components/ResourceChart';
import SchedulerPauseControl from '../../features/system-status/components/SchedulerPauseControl';
import ServiceCard from '../../features/system-status/components/ServiceCard';
import TunnelStatusCard from '../../features/system-status/components/TunnelStatusCard';
import { useQuery } from '../../hooks/api';
import { cn } from '../../lib/utils';
import { I18nText } from '@/i18n/I18nText';
import { I18nProps } from '@/i18n/I18nProps';
import { useI18n } from '@/i18n/I18nProvider';
import { getQueryErrorMessage } from '@/lib/queryErrors';

type SchedulerInstance = components['schemas']['SchedulerInstance'];
type CoordinatorInstance = components['schemas']['CoordinatorInstance'];
type TunnelStatusResponse = components['schemas']['TunnelStatusResponse'];

const views = [
  ['overview', 'Overview'],
  ['services', 'Services'],
  ['resources', 'Resource Usage'],
  ['workers', 'Workers'],
] as const;

function SystemStatus() {
  const resourceSyncId = React.useId();
  const [params, setParams] = useSearchParams();
  const view =
    views.find(([id]) => id === params.get('section'))?.[0] ?? 'overview';
  const preset = resourceWindow(params.get('duration'));
  const duration = preset.id;
  const from = Number(params.get('from')),
    to = Number(params.get('to'));
  const fixed =
    Number.isSafeInteger(from) &&
    Number.isSafeInteger(to) &&
    from > 0 &&
    to > from &&
    to <= 8.64e12
      ? { from, to }
      : undefined;
  const setWindow = (id: string, range?: { from: number; to: number }) => {
    const next = new URLSearchParams(params);
    if (id === '15m') next.delete('duration');
    else next.set('duration', id);
    for (const key of ['from', 'to'] as const) {
      if (range) next.set(key, String(range[key]));
      else next.delete(key);
    }
    setParams(next, { replace: true, preventScrollReset: true });
  };
  const changeParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true, preventScrollReset: true });
  };
  const { t, ts, locale } = useI18n();
  const errorText = (error: unknown): string | undefined =>
    error ? getQueryErrorMessage(error, t('common.requestFailed')) : undefined;
  const appBarContext = React.useContext(AppBarContext);
  const config = useConfig();
  const remoteNode = appBarContext.selectedRemoteNode || 'local';
  const workerId = params.get('worker') || undefined;
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [autoRefresh, setAutoRefresh] = React.useState(true);
  // Each manual refresh reads the invites list again.
  const [refreshes, setRefreshes] = React.useState(0);

  React.useEffect(() => {
    appBarContext.setTitle(t('navigation.systemStatus'));
  }, [appBarContext, t]);

  // Fetch all data with remoteNode support and auto-refresh
  const {
    data: schedulerData,
    error: schedulerError,
    mutate: mutateScheduler,
  } = useQuery(
    '/services/scheduler',
    {
      params: {
        query: {
          remoteNode,
        },
      },
    },
    {
      refreshInterval: autoRefresh ? 5000 : 0,
    }
  );

  const {
    data: coordinatorData,
    error: coordinatorError,
    mutate: mutateCoordinator,
  } = useQuery(
    '/services/coordinator',
    {
      params: {
        query: {
          remoteNode,
        },
      },
    },
    {
      refreshInterval: autoRefresh ? 5000 : 0,
    }
  );

  const {
    data: resourceData,
    error: resourceError,
    mutate: mutateResource,
    read,
  } = useResourceHistory(
    remoteNode,
    duration,
    autoRefresh && (view === 'overview' || view === 'resources'),
    fixed,
    workerId
  );

  const workersList = useWorkersList(remoteNode, autoRefresh);
  const workerIds = new Set(resourceData?.workerIds);
  if (resourceData?.workerIds) {
    for (const worker of workersList.workers ?? []) workerIds.add(worker.id);
  }
  if (workerId) workerIds.add(workerId);

  const {
    data: tunnelData,
    error: tunnelError,
    mutate: mutateTunnel,
  } = useQuery(
    '/services/tunnel',
    {
      params: {
        query: {
          remoteNode,
        },
      },
    },
    {
      refreshInterval: autoRefresh ? 5000 : 0,
    }
  );

  const handleRefresh = async () => {
    setIsRefreshing(true);
    setRefreshes((count) => count + 1);
    try {
      await Promise.allSettled([
        mutateResource(),
        mutateScheduler(),
        mutateCoordinator(),
        workersList.mutate(),
        mutateTunnel(),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  };

  const metrics = [
    { title: ts('CPU Usage'), label: 'CPU', data: resourceData?.cpu },
    {
      title: ts('Memory Usage'),
      label: ts('Memory'),
      data: resourceData?.memory,
      totalBytes: resourceData?.memoryTotalBytes,
      usedBytes: resourceData?.memoryUsedBytes,
    },
    {
      title: ts('Disk Usage'),
      label: ts('Disk'),
      data: resourceData?.disk,
      totalBytes: resourceData?.diskTotalBytes,
      usedBytes: resourceData?.diskUsedBytes,
    },
    {
      title: ts('Load average'),
      label: ts('Load'),
      data: resourceData?.load,
      unit: '',
    },
  ];
  // The local clock is not proof that the selected node sent new data.
  const lastSample = Math.max(
    0,
    ...metrics.map(
      ({ data: points }) =>
        points?.reduce(
          (latest, point) =>
            isValidSample(point) ? Math.max(latest, point.timestamp) : latest,
          0
        ) ?? 0
    )
  );
  const workerAttention = workersList.available
    ? (workersList.workers ?? []).filter((w) => w.healthStatus !== 'healthy')
        .length
    : 0;
  // Worker errors (including a disabled coordinator) have their own guidance.
  const refreshError =
    schedulerError || coordinatorError || resourceError || tunnelError;
  return (
    <div className="@container flex min-w-0 flex-col gap-3 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Title className="text-[20px] leading-7">{ts('System Status')}</Title>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {ts('Monitor and manage Dagu services and system health')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PathsCard />
          <SchedulerPauseControl key={remoteNode} />
          <Button
            variant="outline"
            size="sm"
            data-testid="monitor-live"
            onClick={() => setAutoRefresh(!autoRefresh)}
            aria-pressed={autoRefresh}
            aria-label={ts('Auto-refresh {state}', {
              state: ts(autoRefresh ? 'enabled' : 'disabled'),
            })}
            title={ts('Toggle auto-refresh (currently {state})', {
              state: ts(autoRefresh ? 'ON' : 'OFF'),
            })}
          >
            <Activity aria-hidden className="size-4" />
            {ts(autoRefresh ? 'Auto-refresh on' : 'Auto-refresh off')}
          </Button>
          <I18nProps>
            <Button
              variant="outline"
              size="icon-sm"
              onClick={handleRefresh}
              disabled={isRefreshing}
              aria-busy={isRefreshing}
              aria-label="Refresh system status"
              title="Refresh system status"
            >
              {isRefreshing ? <Spinner /> : <RefreshCw aria-hidden />}
            </Button>
          </I18nProps>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav
          aria-label={ts('System status sections')}
          className="flex min-w-0 flex-wrap gap-1 rounded-lg border bg-muted/50 p-1 max-sm:grid max-sm:w-full max-sm:grid-cols-2"
        >
          {views.map(([id, label]) => (
            <Button
              key={id}
              variant="ghost"
              size="sm"
              data-testid={'system-section-' + id}
              aria-pressed={view === id}
              onClick={() =>
                changeParam('section', id === 'overview' ? '' : id)
              }
              className="h-auto min-h-8 min-w-0 gap-1.5 whitespace-normal rounded-md px-3 py-1 text-xs text-muted-foreground hover:text-foreground aria-pressed:bg-foreground aria-pressed:text-background"
            >
              {ts(label)}
              {id === 'workers' && workerAttention > 0 && (
                <span className="inline-flex items-center gap-1 rounded border border-current/25 px-1 text-[11px] tabular-nums">
                  <TriangleAlert aria-hidden className="size-3" />
                  <span aria-hidden>{workerAttention}</span>
                  <span className="sr-only">
                    {ts('Workers needing attention · {count}', {
                      count: workerAttention,
                    })}
                  </span>
                </span>
              )}
            </Button>
          ))}
        </nav>
        {view !== 'overview' && view !== 'resources' && (
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <Server aria-hidden className="size-3.5 shrink-0" />
            {ts('Monitoring node')}
            <bdi
              className="min-w-0 truncate font-mono text-foreground"
              title={remoteNode}
            >
              {remoteNode}
            </bdi>
          </span>
        )}
      </div>
      {!!refreshError && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs"
        >
          <TriangleAlert aria-hidden className="size-4 shrink-0 text-error" />
          <span className="min-w-0 flex-1">
            {ts('Some status data could not be refreshed.')}
          </span>
          <Button
            variant="outline"
            size="xs"
            disabled={isRefreshing}
            onClick={handleRefresh}
          >
            {ts('Retry')}
          </Button>
        </div>
      )}
      {(view === 'overview' || view === 'services') && (
        <section
          aria-label={ts('Services')}
          className="grid min-w-0 grid-cols-1 gap-3 @3xl:grid-cols-3"
        >
          {/* Scheduler Service */}
          <I18nProps>
            <ServiceCard
              title="Scheduler Service"
              instances={
                schedulerData?.schedulers?.map((s: SchedulerInstance) => ({
                  instanceId: s.instanceId,
                  host: s.host,
                  status: s.status,
                  startedAt: s.startedAt,
                })) || []
              }
              icon={<Calendar className="h-4 w-4" />}
              isLoading={!schedulerData && !schedulerError}
              error={errorText(schedulerError)}
            />
          </I18nProps>

          {/* Coordinator Service */}
          <I18nProps>
            <ServiceCard
              title="Coordinator Service"
              instances={
                coordinatorData?.coordinators?.map(
                  (c: CoordinatorInstance) => ({
                    instanceId: c.instanceId,
                    host: c.host,
                    port: c.port,
                    status: c.status,
                    startedAt: c.startedAt,
                    detail: c.h2cCallers?.length ? (
                      <H2CCallers callers={c.h2cCallers} />
                    ) : undefined,
                  })
                ) || []
              }
              icon={<Server className="h-4 w-4" />}
              isLoading={!coordinatorData && !coordinatorError}
              error={errorText(coordinatorError)}
            />
          </I18nProps>

          {/* Tunnel Service */}
          <TunnelStatusCard
            data={tunnelData as TunnelStatusResponse}
            isLoading={!tunnelData && !tunnelError}
            error={errorText(tunnelError)}
          />
        </section>
      )}

      {(view === 'overview' || view === 'resources') && (
        <section className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              <h2 className="text-base font-semibold">
                {ts('Resource Usage')}
              </h2>
              <label className="relative inline-flex h-8 min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-md border bg-card px-2.5 text-xs font-medium hover:bg-muted focus-within:ring-2 focus-within:ring-ring">
                <Server aria-hidden className="size-3.5 shrink-0" />
                <span className="shrink-0 text-muted-foreground">
                  {ts('Monitoring node')}
                </span>
                <bdi className="min-w-0 truncate font-mono">
                  {workerId ?? remoteNode}
                </bdi>
                <ChevronDown aria-hidden className="size-3.5 shrink-0" />
                <select
                  aria-label={ts('Monitoring node')}
                  className="absolute inset-0 w-full cursor-pointer opacity-0"
                  value={workerId ?? ''}
                  onChange={(e) => changeParam('worker', e.target.value)}
                >
                  <option value="">{remoteNode}</option>
                  {Array.from(workerIds)
                    .sort()
                    .map((id) => (
                      <option key={id} value={id}>
                        {id}
                      </option>
                    ))}
                </select>
              </label>
              <ResourceRangeMenu
                preset={preset}
                fixed={fixed}
                onChange={setWindow}
              />
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
              {fixed && (
                <span>
                  {new Date(fixed.from * 1000).toLocaleString(locale)}
                  {' – '}
                  {new Date(fixed.to * 1000).toLocaleString(locale)}
                </span>
              )}
              {!!resourceData?.bucketSeconds && (
                <span>
                  {ts('Extrema per {seconds}s', {
                    seconds: resourceData.bucketSeconds,
                  })}
                </span>
              )}
              {!resourceError && lastSample > 0 && (
                <span>
                  {ts('Last sample at {time}', {
                    time: new Date(lastSample * 1000).toLocaleTimeString(
                      locale
                    ),
                  })}
                </span>
              )}
              <span>
                {ts(
                  autoRefresh && !fixed
                    ? 'Auto-refresh every 5 seconds'
                    : 'Auto-refresh paused'
                )}
              </span>
            </div>
          </div>
          <div
            className={cn(
              'grid min-w-0 grid-cols-1 gap-3 @md:grid-cols-2',
              view === 'overview' && '@5xl:grid-cols-4'
            )}
          >
            {metrics.map((metric, series) => (
              <ResourceChart
                key={[
                  remoteNode,
                  workerId,
                  duration,
                  fixed?.from,
                  fixed?.to,
                  metric.title,
                ].join(':')}
                syncId={resourceSyncId}
                series={series}
                metrics={metrics}
                readHistory={read}
                history={resourceData}
                {...metric}
                isLoading={!resourceData && !resourceError}
                error={errorText(resourceError)}
              />
            ))}
          </div>
        </section>
      )}
      <section
        key={remoteNode}
        className={cn(
          'min-w-0 space-y-2',
          view !== 'overview' && view !== 'workers' && 'hidden'
        )}
      >
        <h2 className="text-base font-semibold">
          <I18nText text={'Workers'} />
        </h2>
        {/* Bounded so a long worker list scrolls inside the card. */}
        <div
          className={cn(
            'flex min-h-32 flex-col overflow-hidden rounded-lg border border-border bg-card',
            view === 'workers' ? 'max-h-[80vh]' : 'max-h-[60vh]'
          )}
        >
          <WorkerActionsHost
            workers={workersList.workers || []}
            available={workersList.available}
          >
            <WorkersSummary
              workers={workersList.workers || []}
              isLoading={workersList.isLoading}
              errors={workersList.errors}
            />
          </WorkerActionsHost>
        </div>
        <WorkerInvites
          workers={inviteBaseline(workersList)}
          live={autoRefresh}
          refreshes={refreshes}
        />
      </section>
      <div className="text-xs text-muted-foreground text-right">
        <div>
          <I18nText text={'Dagu v'} />
          {config.version}
        </div>
      </div>
    </div>
  );
}

export default SystemStatus;
