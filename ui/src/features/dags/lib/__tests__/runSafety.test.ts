// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, it, expect, vi } from 'vitest';
import {
  NodeStatus,
  Status,
  DAGRunDetailsWaitingBundleState as Bundle,
  type components,
} from '@/api/v1/schema';
import { setStepStatus, recoveryAdvice, blockedRetry } from '../runSafety';
import { canChangeStepStatus, canRetryStep } from '../stepStatusGate';

const run = {
  name: 'job',
  dagRunId: 'id',
  status: Status.Failed,
  attemptId: 'a',
  nodes: [{ step: { name: 's' }, status: NodeStatus.Failed }],
} as components['schemas']['DAGRunDetails'];
const node = run.nodes[0]!;
describe('Run recovery', () => {
  it('distinguishes waiting, missing snapshots and disconnected workers', () => {
    expect(recoveryAdvice(run)).toContain('failed step');
    expect(recoveryAdvice({ ...run, error: 'worker disconnected' })).toContain(
      'heartbeat'
    );
    expect(
      recoveryAdvice({
        ...run,
        status: Status.Waiting,
        approvalResumePending: true,
      })
    ).toContain('saved');
    expect(recoveryAdvice({ ...run, status: Status.Queued })).toContain(
      'queued'
    );
    for (const waitingBundleState of [Bundle.missing, Bundle.unavailable]) {
      const failed = { ...run, waitingBundleState };
      expect(blockedRetry(failed)).toContain('snapshot');
      expect(
        canRetryStep(failed, node, { runDags: true, rootRunning: false })
          .disabled
      ).toBe(true);
    }
  });
  it('blocks manual approval status overrides', () => {
    expect(
      canChangeStepStatus(
        run,
        { ...node, step: { ...node.step, approval: {} } },
        { runDags: true }
      ).ok
    ).toBe(false);
  });
  it.each(['root', 'child'])(
    'reads back the same %s and never repeats the patch',
    async (scope) => {
      const child = scope === 'child';
      const source = child
        ? { ...run, rootDAGRunName: 'parent', rootDAGRunId: 'outer' }
        : run;
      const PATCH = vi.fn().mockRejectedValue(new Error('timeout'));
      const GET = vi.fn().mockResolvedValue({
        data: {
          dagRunDetails: {
            ...source,
            nodes: [{ ...node, status: NodeStatus.Success }],
          },
        },
      });
      const result = await setStepStatus(
        { GET, PATCH } as unknown as Parameters<typeof setStepStatus>[0],
        source,
        'west',
        's',
        NodeStatus.Success
      );
      expect(result).toEqual({ ok: true, reconciled: true });
      expect(PATCH).toHaveBeenCalledTimes(1);
      expect(GET).toHaveBeenCalledWith(
        child
          ? '/dag-runs/{name}/{dagRunId}/sub-dag-runs/{subDAGRunId}'
          : '/dag-runs/{name}/{dagRunId}',
        {
          params: {
            path: child
              ? { name: 'parent', dagRunId: 'outer', subDAGRunId: 'id' }
              : { name: 'job', dagRunId: 'id' },
            query: { remoteNode: 'west' },
          },
        }
      );
    }
  );
  it('cannot attribute a later attempt to an uncertain change', async () => {
    const PATCH = vi
      .fn()
      .mockResolvedValue({ error: {}, response: { status: 502 } });
    const GET = vi.fn().mockResolvedValue({
      data: {
        dagRunDetails: {
          ...run,
          attemptId: 'b',
          nodes: [{ ...node, status: NodeStatus.Success }],
        },
      },
    });
    expect(
      await setStepStatus(
        { GET, PATCH } as unknown as Parameters<typeof setStepStatus>[0],
        run,
        'local',
        's',
        NodeStatus.Success
      )
    ).toMatchObject({ ok: false, uncertain: true });
    expect(PATCH).toHaveBeenCalledTimes(1);
  });
});
