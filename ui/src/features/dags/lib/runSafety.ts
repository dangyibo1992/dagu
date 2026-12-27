// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { NodeStatus, Status, type components } from '@/api/v1/schema';
import type { useClient } from '@/hooks/api';

type Run = components['schemas']['DAGRunDetails'];
type Client = ReturnType<typeof useClient>;
type State = Partial<Run>;

export const unknownOutcome =
  'The result is uncertain. Check the latest run before submitting again.';
export const retryDisabledReason =
  'This run cannot be retried. Check the saved inputs and submit a new run for review.';
export const retryImpact =
  'Retry uses the stored workflow. Check completed side effects before repeating failed steps.';
export const newRunImpact =
  'A new run starts from the beginning. Previously completed actions may run again.';

export function blockedRetry(run?: State) {
  if (
    run?.waitingBundleState === 'missing' ||
    (run?.retryDisabled &&
      run.error?.startsWith('The reviewed files are missing or corrupt.'))
  )
    return 'The reviewed snapshot is missing or damaged. Start a new run and request approval again.';
  if (run?.waitingBundleState === 'unavailable')
    return 'The reviewed snapshot could not be verified. Check storage and refresh before resuming.';
  if (run?.retryDisabled) return retryDisabledReason;
  if (run?.status === Status.Queued)
    return 'This run is queued. Check queue capacity before submitting another run.';
  if (run?.status === Status.Waiting) {
    if (run.approvalResumePending || run.humanTaskResumePending)
      return 'The decision was saved. Resume the existing run without repeating the decision.';
    return 'Open the waiting step to complete the required review or task.';
  }
  if (run?.status === Status.Running)
    return 'Retry unavailable while the DAG run is running.';

  return undefined;
}

export function recoveryAdvice(run: State) {
  if (run.status === Status.Running) return;
  const blocked = blockedRetry(run);
  if (blocked) return blocked;
  if (run.status === Status.Rejected)
    return 'Review the rejection before requesting approval in a new run.';
  if (
    run.status !== Status.Failed &&
    run.status !== Status.PartialSuccess &&
    run.status !== Status.Aborted
  )
    return;
  if (
    /(?:worker|heartbeat|lease).{0,60}(?:lost|disconnect|expired|unreachable|timed out|stale)|lost (?:worker|heartbeat)/i.test(
      run.error ?? ''
    )
  )
    return 'Check the Worker heartbeat and confirm the original process stopped before retrying.';
  if (run.nodes?.some((node) => node.status === NodeStatus.Failed))
    return 'Open the failed step log. Check side effects before retrying the step or its downstream steps.';
  return retryImpact;
}

export function runIdentity(run?: State) {
  return JSON.stringify([
    run?.workspace,
    run?.rootDAGRunName,
    run?.rootDAGRunId,
    run?.name,
    run?.dagRunId,
    run?.attemptId,
  ]);
}

export async function readBack(client: Client, run: State, remoteNode: string) {
  if (!run.name || !run.dagRunId) return;
  const child = !!run.rootDAGRunId && run.rootDAGRunId !== run.dagRunId;
  const query = { remoteNode };
  try {
    const { data } =
      child && run.rootDAGRunName && run.rootDAGRunId
        ? await client.GET(
            '/dag-runs/{name}/{dagRunId}/sub-dag-runs/{subDAGRunId}',
            {
              params: {
                query,
                path: {
                  name: run.rootDAGRunName,
                  dagRunId: run.rootDAGRunId,
                  subDAGRunId: run.dagRunId,
                },
              },
            }
          )
        : await client.GET('/dag-runs/{name}/{dagRunId}', {
            params: { query, path: { name: run.name, dagRunId: run.dagRunId } },
          });
    const latest = data?.dagRunDetails;
    if (latest?.dagRunId === run.dagRunId && latest.name === run.name)
      return latest;
  } catch {
    // A failed read must never replay a write.
  }
}

export async function setStepStatus(
  client: Client,
  run: Run,
  remoteNode: string,
  stepName: string,
  status: NodeStatus
) {
  const child =
    !!run.rootDAGRunId &&
    !!run.rootDAGRunName &&
    run.rootDAGRunId !== run.dagRunId;
  const path = {
    name: child ? run.rootDAGRunName : run.name,
    dagRunId: child ? run.rootDAGRunId : run.dagRunId,
    stepName,
  };
  const query = { remoteNode };
  const body = { status };
  try {
    const { error, response } = child
      ? await client.PATCH(
          '/dag-runs/{name}/{dagRunId}/sub-dag-runs/{subDAGRunId}/steps/{stepName}/status',
          {
            params: { query, path: { ...path, subDAGRunId: run.dagRunId } },
            body,
          }
        )
      : await client.PATCH(
          '/dag-runs/{name}/{dagRunId}/steps/{stepName}/status',
          { params: { query, path }, body }
        );
    if (!error) return { ok: true } as const;
    if (!uncertain(response))
      return {
        ok: false,
        error: error.message || 'Failed to update status',
      } as const;
  } catch {
    // The server may already have committed the status.
  }
  const latest = await readBack(client, run, remoteNode);
  if (
    latest &&
    (!run.attemptId || latest.attemptId === run.attemptId) &&
    latest.nodes?.some((n) => n.step.name === stepName && n.status === status)
  )
    return { ok: true, reconciled: true } as const;
  return { ok: false, uncertain: true, error: unknownOutcome } as const;
}
export function uncertain(response?: Response) {
  return !!response && (response.status === 408 || response.status >= 500);
}

// A timeout does not imply rejection. Never repeat a POST to determine its outcome.
export async function submitRetry(
  client: Client,
  remoteNode: string,
  run: Pick<Run, 'name' | 'dagRunId'>,
  asNew?: { dagRunId?: string; dagName?: string; useCurrentDagFile: boolean }
) {
  const params = {
    path: { name: run.name, dagRunId: run.dagRunId },
    query: { remoteNode },
  };
  try {
    if (asNew) {
      const { error, data, response } = await client.POST(
        '/dag-runs/{name}/{dagRunId}/reschedule',
        { params, body: asNew }
      );
      if (error && !uncertain(response))
        return {
          ok: false,
          error: error.message || 'Failed to reschedule DAG run',
        } as const;
      if (!error && data?.dagRunId)
        return { ok: true, id: data.dagRunId, queued: data.queued } as const;
    } else {
      const { error, response } = await client.POST(
        '/dag-runs/{name}/{dagRunId}/retry',
        { params, body: { dagRunId: run.dagRunId } }
      );
      if (!error) return { ok: true } as const;
      if (!uncertain(response))
        return {
          ok: false,
          error: error.message || 'Failed to retry DAG run',
        } as const;
    }
  } catch {
    // Read back the target when its identifier is known. A reschedule can
    // generate a new identifier, so callers also refresh the history list.
  }
  if (!asNew) await readBack(client, run, remoteNode);
  else if (asNew.dagRunId)
    await readBack(
      client,
      { name: asNew.dagName?.trim() || run.name, dagRunId: asNew.dagRunId },
      remoteNode
    );
  return { ok: false, error: unknownOutcome, uncertain: true } as const;
}
