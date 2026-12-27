// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect, useRef } from 'react';
import useSWR, { unstable_serialize, useSWRConfig } from 'swr';
import type { components } from '@/api/v1/schema';
import { useRequestProject } from '@/contexts/ProjectContext';
import { useRemoteNode } from '@/contexts/RemoteNodeContext';
import { useClient } from '@/hooks/api';
import { usePageVisible } from '@/hooks/usePageVisible';
import { isSubDAGRun } from './useStepLogQuery';

export type StepProgressTarget = {
  run: Pick<
    components['schemas']['DAGRunDetails'],
    'name' | 'dagRunId' | 'rootDAGRunName' | 'rootDAGRunId' | 'attemptId'
  >;
  stepName: string;
  revision?: string;
};

type Execution = Pick<
  components['schemas']['Node'],
  'retryCount' | 'doneCount' | 'status'
>;

const ROOT = '/dag-runs/{name}/{dagRunId}/steps/{stepName}/log';
const SUB =
  '/dag-runs/{name}/{dagRunId}/sub-dag-runs/{subDAGRunId}/steps/{stepName}/log';

/** Share one authorized snapshot between the canvas and the open step panels. */
export function useStepProgress(
  { run, stepName, revision: progressRevision }: StepProgressTarget,
  node: Execution,
  progressAttempt?: number
) {
  const client = useClient();
  const remoteNode = useRemoteNode();
  const project = useRequestProject();
  const visible = usePageVisible();
  const { cache } = useSWRConfig();
  const sub = isSubDAGRun(run);
  const path = {
    name: sub ? run.rootDAGRunName : run.name,
    dagRunId: sub ? run.rootDAGRunId : run.dagRunId,
    stepName,
  };
  const query = { remoteNode, progress: true, progressAttempt };
  // A finished step loses its canvas subscriber. Its final read must not
  // reuse an in-flight request from the live step (or a previous attempt).
  // Keep event revisions out of the key to bound the cache during a run.
  const execution = [node.retryCount, node.doneCount, node.status].join('/');
  const revision = String(progressAttempt ?? progressRevision);
  const key = [
    'step-progress',
    sub ? SUB : ROOT,
    {
      project,
      path,
      query,
      id: run.dagRunId,
      attempt: run.attemptId,
      execution,
    },
  ];
  const { data, error, isValidating, mutate } = useSWR(
    key,
    async () => {
      const result = sub
        ? await client.GET(SUB, {
            params: { path: { ...path, subDAGRunId: run.dagRunId }, query },
          })
        : await client.GET(ROOT, { params: { path, query } });
      if (result.error) throw result.error;
      return { revision, history: result.data?.progress ?? null };
    },
    {
      refreshInterval: 0,
      shouldRetryOnError: false,
      dedupingInterval: 0,
      revalidateIfStale: false,
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
    }
  );

  // A second subscriber can render with the same pre-request state. Check the
  // shared cache before starting a manual revalidation for a changed revision.
  const id = unstable_serialize(key);
  const seen = useRef({ id, revision: data?.revision ?? revision });
  useEffect(() => {
    if (seen.current.id !== id || data?.revision === revision) {
      seen.current = { id, revision: data?.revision ?? revision };
    }
    if (!visible || isValidating || seen.current.revision === revision) return;
    seen.current = { id, revision };
    if (cache.get(id)?.isValidating) return;
    void mutate();
  }, [visible, isValidating, id, revision, data?.revision, cache, mutate]);
  return { history: error ? undefined : data?.history, error, mutate };
}
