import React from 'react';
import { ChevronDown, ChevronRight, Clock, Search } from 'lucide-react';
import type { components } from '../../../api/v1/schema';
import RelativeTime from '@/components/ui/relative-time';
import { cn } from '../../../lib/utils';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  countWorkersBehind,
  WorkerVersion,
} from '../../workers/components/WorkerVersion';
import { WorkerConnection } from '../../workers/components/WorkerConnection';
import {
  WorkerActionsNote,
  WorkerRemovalProgress,
  WorkerRemoveAction,
} from '../../workers/components/WorkerRemoval';
import {
  AddWorker,
  AddWorkerDialog,
  useCanAddWorker,
} from '../../workers/add-worker/AddWorker';
import { useRemoteNode } from '../../../contexts/RemoteNodeContext';
import { buildRunningTaskURL } from '../../dag-runs/lib/dagRunUrls';
import { useOpenPage } from '../../dag-runs/lib/useOpenPage';
import { otherProject } from '../../queues/lib/otherProject';
import RunProjectLabel from '../../queues/components/RunProjectLabel';
import { useRequestProject } from '@/contexts/ProjectContext';
import { projectLink } from '@/lib/project';
import { I18nText } from '@/i18n/I18nText';
import { useI18n } from '@/i18n/I18nProvider';

type Worker = components['schemas']['Worker'];
type RunningTask = components['schemas']['RunningTask'];

interface WorkersSummaryProps {
  workers: Worker[];
  isLoading: boolean;
  errors?: string[];
}

function utilization({
  totalPollers,
  busyPollers,
}: Pick<Worker, 'totalPollers' | 'busyPollers'>) {
  if (
    !Number.isSafeInteger(totalPollers) ||
    totalPollers <= 0 ||
    !Number.isSafeInteger(busyPollers) ||
    busyPollers < 0 ||
    busyPollers > totalPollers
  )
    return null;
  return Math.floor((busyPollers * 100) / totalPollers);
}

const filters = [
  ['all', 'All', () => true],
  ['healthy', 'Healthy', (w: Worker) => w.healthStatus === 'healthy'],
  ['attention', 'Needs attention', (w: Worker) => w.healthStatus !== 'healthy'],
  [
    'busy',
    'Busy workers',
    (w: Worker) => w.busyPollers > 0 || !!w.runningTasks?.length,
  ],
  ['full', 'At capacity', (w: Worker) => utilization(w) === 100],
] as const;

type Filter = (typeof filters)[number][0];

function matches(w: Worker, query: string) {
  const contains = (value: string) => value.toLowerCase().includes(query);
  return (
    !query ||
    contains(w.id) ||
    Object.entries(w.labels ?? {}).some(([key, value]) =>
      contains(key + '=' + value)
    ) ||
    w.runningTasks?.some(
      (task) => contains(task.dagRunId) || contains(task.dagName)
    )
  );
}

function WorkersSummary({ workers, isLoading, errors }: WorkersSummaryProps) {
  const { ts } = useI18n();
  const [filter, setFilter] = React.useState<Filter>('all');
  const [search, setSearch] = React.useState('');
  const query = search.trim().toLowerCase();
  const matched = React.useMemo(
    () => workers.filter((w) => matches(w, query)),
    [workers, query]
  );
  const available = !isLoading && !errors?.length;
  const visible = matched.filter(filters.find(([key]) => key === filter)![2]);
  const [expandedWorkers, setExpandedWorkers] = React.useState<Set<string>>(
    new Set()
  );
  // A plaintext worker's line opens Add worker for the invite it needs.
  const [adding, setAdding] = React.useState(false);
  const onAddWorker = useCanAddWorker() ? () => setAdding(true) : undefined;

  const toggleExpanded = (workerId: string) => {
    setExpandedWorkers((prev) => {
      const next = new Set(prev);
      if (next.has(workerId)) {
        next.delete(workerId);
      } else {
        next.add(workerId);
      }
      return next;
    });
  };

  // A worker may be busy with runs that are not visible to this project.
  const metrics = React.useMemo(() => {
    const totals = workers.reduce(
      (sum, w) => ({
        totalPollers: sum.totalPollers + w.totalPollers,
        busyPollers: sum.busyPollers + w.busyPollers,
        tasks: sum.tasks + (w.runningTasks?.length ?? 0),
      }),
      { totalPollers: 0, busyPollers: 0, tasks: 0 }
    );
    return {
      ...totals,
      percent: workers.every((w) => utilization(w) !== null)
        ? utilization(totals)
        : null,
      behind: countWorkersBehind(workers),
    };
  }, [workers]);

  return (
    <div data-testid="worker-fleet" className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2">
        {available && workers.length > 0 && (
          <div className="flex min-w-0 flex-1 basis-64 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {metrics.percent === null ? (
              <span>{ts('Capacity unknown')}</span>
            ) : (
              <>
                <span>
                  {ts('Busy pollers')}{' '}
                  <b className="font-semibold tabular-nums text-foreground">
                    {metrics.busyPollers}/{metrics.totalPollers}
                  </b>
                </span>
                <span>
                  {ts('Worker utilization')}{' '}
                  <b className="font-semibold tabular-nums text-foreground">
                    {metrics.percent}%
                  </b>
                </span>
              </>
            )}
            <span>
              {ts('Visible tasks')}{' '}
              <b className="font-semibold tabular-nums text-foreground">
                {metrics.tasks}
              </b>
            </span>
            {metrics.behind > 0 && (
              <span className="rounded border px-1.5 py-0.5 text-foreground">
                {ts('{count} on an older version', { count: metrics.behind })}
              </span>
            )}
          </div>
        )}
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
          <AddWorker workers={workers} refreshFailed={!!errors?.length} />
        </div>
      </div>
      {adding && (
        <AddWorkerDialog
          workers={workers}
          refreshFailed={!!errors?.length}
          onClose={() => setAdding(false)}
        />
      )}

      {/* Worker list */}
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        {isLoading && workers.length === 0 ? (
          <div className="flex flex-1 items-center justify-center py-6 text-sm text-muted-foreground">
            <I18nText text={'Loading workers...'} />
          </div>
        ) : errors && errors.length > 0 ? (
          <div className="p-2 text-sm text-warning">
            {errors.map((err, idx) => (
              <div key={idx}>{err}</div>
            ))}
          </div>
        ) : workers.length === 0 ? (
          <div className="flex flex-1 items-center justify-center py-6 text-sm text-muted-foreground">
            <I18nText text={'No workers connected'} />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
              <div className="relative min-w-0 flex-1 basis-56 @3xl:max-w-xs">
                <Search
                  aria-hidden
                  className="absolute left-2 top-2 size-3.5 text-muted-foreground"
                />
                <Input
                  type="search"
                  data-testid="worker-search"
                  aria-label={ts('Worker ID, label or run ID')}
                  placeholder={ts('Worker ID, label or run ID')}
                  className="h-8 pl-7 text-xs shadow-none placeholder:truncate"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === 'Escape' &&
                      search &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      e.stopPropagation();
                      setSearch('');
                    }
                  }}
                />
              </div>
              <div
                role="group"
                aria-label={ts('Filter workers')}
                className="flex flex-wrap gap-1 rounded-md bg-muted/60 p-0.5"
              >
                {filters.map(([key, label, predicate]) => (
                  <button
                    key={key}
                    type="button"
                    data-testid={'worker-filter-' + key}
                    aria-pressed={key === filter}
                    onClick={() => setFilter(key === filter ? 'all' : key)}
                    className="inline-flex min-h-7 items-center gap-1.5 rounded px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-foreground aria-pressed:text-background"
                  >
                    {ts(label)}{' '}
                    <span className="tabular-nums">
                      {matched.filter(predicate).length}
                    </span>
                  </button>
                ))}
              </div>
            </div>
            {!visible.length && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-center gap-2 p-4 text-sm text-muted-foreground"
              >
                {ts('No matches')}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setSearch('');
                    setFilter('all');
                  }}
                >
                  {ts('Show all workers')}
                </Button>
              </div>
            )}
            <div className="@container divide-y">
              {visible.map((worker) => {
                const isExpanded = expandedWorkers.has(worker.id);
                const hasRunningTasks =
                  worker.runningTasks && worker.runningTasks.length > 0;

                const percent = utilization(worker);
                const health =
                  worker.healthStatus === 'healthy'
                    ? 'Healthy'
                    : worker.healthStatus === 'warning'
                      ? 'Warning'
                      : worker.healthStatus === 'unhealthy'
                        ? 'Unhealthy worker'
                        : 'Unknown';
                return (
                  <div key={worker.id} data-testid="worker-row">
                    <div
                      className={cn(
                        'flex flex-col gap-2 px-3 py-2 text-sm @3xl:flex-row @3xl:items-center @3xl:gap-4',
                        isExpanded && 'bg-muted/30'
                      )}
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-1 @4xl:flex-row @4xl:items-center @4xl:gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                            {hasRunningTasks ? (
                              <button
                                data-testid="worker-expand"
                                type="button"
                                aria-label={ts('Tasks on {worker}', {
                                  worker: worker.id,
                                })}
                                aria-expanded={isExpanded}
                                onClick={() => toggleExpanded(worker.id)}
                                className="inline-flex min-w-0 items-center gap-1 rounded text-left font-mono font-medium break-all hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                {isExpanded ? (
                                  <ChevronDown
                                    aria-hidden
                                    className="size-4 shrink-0"
                                  />
                                ) : (
                                  <ChevronRight
                                    aria-hidden
                                    className="size-4 shrink-0"
                                  />
                                )}
                                {worker.id}
                              </button>
                            ) : (
                              <span className="break-all font-mono font-medium">
                                {worker.id}
                              </span>
                            )}
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px]',
                                worker.healthStatus === 'healthy'
                                  ? 'text-muted-foreground'
                                  : worker.healthStatus === 'unhealthy'
                                    ? 'border-foreground bg-foreground text-background'
                                    : 'border-foreground/50 bg-muted text-foreground'
                              )}
                            >
                              {ts(health)}
                            </span>
                          </div>
                          <WorkerVersion worker={worker} />
                          <div className="@5xl:hidden">
                            <WorkerConnection
                              worker={worker}
                              onAddWorker={onAddWorker}
                            />
                          </div>
                          <WorkerRemovalProgress worker={worker} />
                          <WorkerRemoveAction worker={worker} layout="inline" />
                        </div>

                        <div className="flex min-w-0 flex-wrap gap-1 @4xl:max-w-[42%] @4xl:justify-end">
                          {worker.labels &&
                            Object.entries(worker.labels)
                              .sort(
                                ([keyA], [keyB]) =>
                                  Number(keyA === 'os' || keyA === 'arch') -
                                  Number(keyB === 'os' || keyB === 'arch')
                              )
                              .map(([key, value]) => (
                                <span
                                  key={key}
                                  className="max-w-full truncate px-1.5 py-0.5 rounded text-xs font-medium bg-muted"
                                  title={`${key}=${value}`}
                                >
                                  {key}={value}
                                </span>
                              ))}
                        </div>
                      </div>

                      <div className="hidden w-56 min-w-0 @5xl:block">
                        <WorkerConnection
                          worker={worker}
                          onAddWorker={onAddWorker}
                        />
                      </div>

                      <div className="grid min-w-0 grid-cols-[1.4fr_1fr_1fr] items-start gap-3 text-xs tabular-nums @3xl:w-[20rem]">
                        <div className="space-y-1">
                          <div className="text-muted-foreground">
                            {ts('Busy pollers')}
                          </div>
                          {percent === null ? (
                            <span>{ts('Capacity unknown')}</span>
                          ) : (
                            <>
                              <div className="flex flex-wrap justify-between gap-x-1 font-medium">
                                <span>
                                  {worker.busyPollers}/{worker.totalPollers}
                                </span>
                                <span>{percent}%</span>
                              </div>
                              <div className="h-1 overflow-hidden rounded-full bg-muted">
                                <div
                                  className="h-full bg-foreground"
                                  style={{ width: percent + '%' }}
                                />
                              </div>
                            </>
                          )}
                        </div>
                        <div className="space-y-1">
                          <div className="text-muted-foreground">
                            {ts('Visible tasks')}
                          </div>
                          <div className="font-medium">
                            {worker.runningTasks?.length ?? 0}
                          </div>
                        </div>
                        <div className="space-y-1">
                          <div className="text-muted-foreground">
                            {ts('Worker heartbeat')}
                          </div>
                          <RelativeTime
                            timestamp={worker.lastHeartbeatAt}
                            fallback={ts('Unknown')}
                            compact
                            ago
                          />
                        </div>
                      </div>
                      <WorkerRemoveAction worker={worker} layout="column" />
                    </div>

                    {isExpanded && hasRunningTasks && (
                      <div className="bg-muted/20 border-t px-3 py-2 space-y-1">
                        {worker.runningTasks.map((task: RunningTask) => (
                          <TaskRow
                            key={JSON.stringify([
                              task.project,
                              task.dagName,
                              task.dagRunId,
                            ])}
                            task={task}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              <WorkerActionsNote workers={workers} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function TaskRow({ task }: { task: RunningTask }) {
  const remoteNode = useRemoteNode();
  const openPage = useOpenPage();
  // Workers run the tasks of every project; one of another project than the
  // page's opens its run in that project.
  const project = otherProject(task, useRequestProject()) ?? '';
  // A task opens its run on the workflow page; Cmd or Ctrl opens a new tab.
  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    openPage(projectLink(buildRunningTaskURL(task, remoteNode), project), e);
  };

  return (
    <button
      type="button"
      className="flex w-full flex-wrap items-center gap-2 rounded border bg-background p-2 text-left text-xs hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={handleClick}
    >
      <Clock aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="break-all font-medium">{task.dagName}</span>
      <RunProjectLabel dagRun={task} />
      <span className="break-all font-mono text-muted-foreground">
        {task.dagRunId}
      </span>
      <RelativeTime
        timestamp={task.startedAt}
        compact
        ago
        className="ml-auto text-muted-foreground"
      />
    </button>
  );
}

export default WorkersSummary;
