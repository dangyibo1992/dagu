// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { useCallback, useMemo } from 'react';
import useSWR from 'swr';
import type { components, operations } from '@/api/v1/schema';
import { useRequestProject } from '@/contexts/ProjectContext';
import { useClient } from '@/hooks/api';
import { isValidSample } from './metricSample';

export type History = components['schemas']['ResourceHistory'];
type Query = NonNullable<
  operations['getResourceHistory']['parameters']['query']
>;
export type HistoryReader = (
  params: Query,
  signal?: AbortSignal
) => Promise<History>;
export const seriesKeys = ['cpu', 'memory', 'disk', 'load'] as const;

// Series are chronological, but a worker heartbeat may omit any metric.
function latestSample(history: History) {
  let latest: number | undefined;
  for (const key of seriesKeys) {
    const points = history[key];
    if (!points) continue;
    for (let i = points.length - 1; i >= 0; i--) {
      const point = points[i];
      if (!point || !isValidSample(point)) continue;
      latest = Math.max(latest ?? 0, point.timestamp);
      break;
    }
  }
  return latest;
}

export function mergeHistory(
  previous: History | undefined,
  delta: History
): History {
  const { keepFrom, replaceFrom } = delta;
  if (!previous || keepFrom == null || replaceFrom == null) return delta;
  const result = { ...delta };
  for (const key of seriesKeys) {
    const middle =
      previous[key]?.filter(
        (p) => p.timestamp >= keepFrom && p.timestamp < replaceFrom
      ) ?? [];
    const ends = delta[key] ?? [];
    const right = ends.findIndex((p) => p.timestamp >= replaceFrom);
    result[key] =
      right < 0
        ? [...ends, ...middle]
        : [...ends.slice(0, right), ...middle, ...ends.slice(right)];
  }
  return result;
}

export function useResourceHistory(
  remoteNode: string,
  duration: string,
  live: boolean,
  fixed?: { from: number; to: number },
  workerId?: string
) {
  const client = useClient();
  const project = useRequestProject();
  const read = useCallback<HistoryReader>(
    async (query, signal) => {
      const result = await client.GET('/services/resources/history', {
        params: { query: { ...query, remoteNode, workerId } },
        signal,
      });
      if (result.error) throw result.error;
      // Older remote servers ignore workerId and would show their own CPU.
      if (workerId && query.view === 'trend' && !result.data.workerIds)
        return {};
      return result.data;
    },
    [client, remoteNode, workerId]
  );
  const from = fixed?.from,
    to = fixed?.to;
  const fetcher = useMemo(() => {
    let latest: History | undefined;
    let revision = 0;
    return async () => {
      const rev = ++revision;
      const before = latest;
      const since = from == null && before ? latestSample(before) : undefined;
      const query = { view: 'trend', duration, from, to };
      const delta = await read({ ...query, since });
      // On a retention or resolution change, previously sealed buckets are not reusable.
      const next =
        delta.replaceFrom != null &&
        before?.bucketSeconds !== delta.bucketSeconds
          ? await read(query)
          : mergeHistory(before, delta);
      if (revision === rev) latest = next;
      return next;
    };
  }, [read, project, duration, from, to]);
  const state = useSWR(
    ['resource-history', project, remoteNode, workerId, duration, from, to],
    fetcher,
    {
      refreshInterval: live && !fixed ? 5000 : 0,
      keepPreviousData: false,
      refreshWhenHidden: false,
      revalidateOnFocus: live && !fixed,
      revalidateOnReconnect: live && !fixed,
    }
  );
  return { ...state, read };
}
