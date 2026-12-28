// SPDX-License-Identifier: GPL-3.0-or-later
import { Status, type components } from '@/api/v1/schema';
import type { useClient } from '@/hooks/api';
import { matchingProject } from '@/features/dags/components/approval/reviewDecision';
import dayjs from '@/lib/dayjs';

type Client = ReturnType<typeof useClient>;
type Run = components['schemas']['DAGRunSummary'];
type File = components['schemas']['DAGFile'];
export type Scope = { remoteNode: string; project?: string; workspace: string };
export const states = [
  'planned',
  'excluded',
  'running',
  'waiting',
  'success',
  'failed',
  'expired',
  'missed',
  'other',
] as const;
export type State = (typeof states)[number];
export type Entry = {
  at: number;
  name: string;
  file: string;
  workspace?: string;
  tags: string[];
  state: State;
  run?: Run;
};
export function classify(run: Run): State {
  if (
    run.approvals?.some((a) => a.outcome === 'expired') &&
    run.status !== Status.Success &&
    run.status !== Status.Waiting &&
    run.status !== Status.Running
  )
    return 'expired';
  switch (run.status) {
    case Status.Running:
    case Status.Queued:
      return 'running';
    case Status.Waiting:
      return 'waiting';
    case Status.Success:
      return 'success';
    case Status.PartialSuccess:
    case Status.Failed:
      return 'failed';
    default:
      return 'other';
  }
}
export const exception = (e: Entry) =>
  ['failed', 'expired', 'missed'].includes(e.state);
export function rangeOf(
  date: string,
  week: boolean,
  tz: string,
  completeWeeks = false
) {
  const day = dayjs.utc(date);
  // Do calendar arithmetic on civil dates, then resolve each boundary in the server zone.
  const base = week ? day : day.startOf('month');
  const first =
    week || completeWeeks ? base.subtract((base.day() + 6) % 7, 'day') : base;
  const next = base.add(1, 'month');
  const last = week
    ? first.add(7, 'day')
    : completeWeeks
      ? next.add((8 - next.day()) % 7, 'day')
      : next;
  const dates = Array.from({ length: last.diff(first, 'day') }, (_, i) =>
    first.add(i, 'day').format('YYYY-MM-DD')
  );
  return {
    dates,
    from: dayjs.tz(dates[0], tz).unix(),
    until: dayjs.tz(last.format('YYYY-MM-DD'), tz).unix(),
  };
}

export async function loadSchedule(
  client: Client,
  scope: Scope,
  from: number,
  until: number,
  signal: AbortSignal
) {
  const events: Entry[] = [];
  const byName = new Map<string, File>();
  const key = (name: string, workspace?: string) =>
    JSON.stringify([workspace || '', name]);
  let partial = false;
  // The schedule API accepts at most 32 days. Keep the history cursor
  // continuous, splitting only the projection into adjacent half-open windows.
  const chunk = 28 * 86400;
  const split = until - from > 32 * 86400 ? from + chunk : until;
  for (const [lo, hi] of [
    [from, split],
    [split, until],
  ] as const) {
    if (lo === hi) continue;
    for (let page = 1; ; page++) {
      const { data, error } = await client.GET('/dags', {
        signal,
        params: {
          query: {
            ...scope,
            page,
            perPage: 100,
            scheduleFrom: new Date(lo * 1000).toISOString(),
            scheduleUntil: new Date(hi * 1000).toISOString(),
          },
        },
      });
      if (error || !data) throw Error('catalog');
      partial ||= !!data.errors?.length;
      for (const file of data.dags) {
        const { dag } = file;
        byName.set(key(dag.name, dag.workspace), file);
        partial ||= !!file.scheduleIncomplete || !!file.errors?.length;
        const base = {
          file: file.fileName,
          name: dag.name,
          workspace: dag.workspace,
          tags: dag.labels ?? dag.tags ?? [],
        };
        for (const at of file.plannedStarts ?? [])
          events.push({ ...base, at, state: 'planned' });
        for (const at of file.calendarSkippedStarts ?? [])
          events.push({ ...base, at, state: 'excluded' });
        for (const at of file.missedStarts ?? [])
          events.push({ ...base, at, state: 'missed' });
      }
      if (!data.pagination.hasNextPage) break;
      if (page >= 100 || events.length >= 100000) {
        partial = true;
        break;
      }
    }
  }
  let cursor: string | undefined;
  const seen = new Set<string>();
  if (from <= Date.now() / 1000)
    for (let page = 0; ; page++) {
      const response = await client.GET('/dag-runs', {
        signal,
        params: {
          query: {
            ...scope,
            fromDate: from,
            toDate: until,
            limit: 500,
            cursor,
            includeApprovals: true,
          },
        },
      });
      const data: components['schemas']['DAGRunsPageResponse'] | undefined =
        response.data;
      if (response.error || !data) throw Error('history');
      for (const run of data.dagRuns) {
        if (!matchingProject(run, scope.project || 'default')) continue;
        const id = key(run.name, run.workspace) + run.dagRunId;
        if (seen.has(id)) continue;
        seen.add(id);
        const file = byName.get(key(run.name, run.workspace));
        const at = [
          run.startedAt,
          run.queuedAt,
          run.scheduleTime,
          run.finishedAt,
        ]
          .map((v) => (v ? Date.parse(v) / 1000 : NaN))
          .find((n) => n > 0);
        if (at === undefined) {
          partial = true;
          continue;
        }
        if (at < from || at >= until) continue;
        events.push({
          at,
          run,
          name: run.name,
          file: file?.fileName ?? run.name,
          workspace: run.workspace,
          state: classify(run),
          tags: run.labels ?? run.tags ?? file?.dag.labels ?? [],
        });
      }
      if (!data.nextCursor) break;
      if (data.nextCursor === cursor || page >= 199) {
        partial = true;
        break;
      }
      cursor = data.nextCursor;
    }
  return {
    events: events.sort((a, b) => a.at - b.at || a.name.localeCompare(b.name)),
    partial,
  };
}

export async function dayLabels(
  client: Client,
  remoteNode: string,
  name: string,
  years: number[],
  signal: AbortSignal
) {
  const result = new Map<string, components['schemas']['CalendarDay']>();
  if (!name) return result;
  const file = await client.GET('/calendars/{name}', {
    signal,
    params: { path: { name }, query: { remoteNode } },
  });
  if (!file.data) throw Error('calendar');
  for (const year of years) {
    const { data } = await client.POST('/calendars/{name}/preview', {
      signal,
      params: { path: { name }, query: { remoteNode } },
      body: { spec: file.data.spec, year },
    });
    if (!data || data.errors.length) throw Error('preview');
    for (const day of data.days) result.set(day.date, day);
  }
  return result;
}
