// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { act, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NodeStatus, Status } from '@/api/v1/schema';
import { StepProgressPanel } from '@/features/dags/components/step-details/StepProgressPanel';
import {
  deferred,
  node,
  run,
} from '@/features/workflow-workspace/data/__tests__/fixtures';
import { buildRunOverlay } from '../../run/runOverlay';
import { CanvasProgress } from '../nodes/CanvasProgress';

const get = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/api', () => ({ useClient: () => ({ GET: get }) }));
vi.mock('@/contexts/RemoteNodeContext', () => ({
  useRemoteNode: () => 'edge',
}));
const phase = {
  name: 'Batch',
  sequence: 1,
  startedAt: '2026-01-15T02:00:00Z',
  status: 'running',
};
const live = { ...phase, current: 5, total: 10, message: 'private detail' };
function reply(...phases: unknown[]) {
  return {
    data: {
      content: 'sensitive log',
      progress: { attempt: 1, latestAttempt: 1, phases },
    },
  };
}

function setup() {
  const cache = new Map();
  const canvas = (
    progressRevision?: string,
    {
      panel = false,
      retryCount = 0,
      stepStatus = NodeStatus.Running,
      runStatus = Status.Running,
      sub = false,
    } = {}
  ) => {
    const step = node('work', stepStatus, { progressRevision, retryCount });
    const details = run(sub ? 'child' : 'r1', [step], runStatus, {
      rootDAGRunName: 'demo',
      rootDAGRunId: 'r1',
    });
    return (
      <SWRConfig value={{ provider: () => cache }}>
        <CanvasProgress node={{ run: buildRunOverlay(details).work }} />
        {panel && <StepProgressPanel run={details} node={step} />}
      </SWRConfig>
    );
  };
  const { rerender } = render(canvas());
  return (...args: Parameters<typeof canvas>) => rerender(canvas(...args));
}

beforeEach(() => {
  get.mockReset();
  vi.stubGlobal('IntersectionObserver', undefined);
});
afterEach(() => vi.unstubAllGlobals());

it('never reads logs for an unreported, inactive or offscreen step', async () => {
  let show: (visible: boolean) => void;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: (events: { isIntersecting: boolean }[]) => void) {
        show = (visible) => callback([{ isIntersecting: visible }]);
      }
      observe() {}
      disconnect() {}
    }
  );
  const update = setup();
  update('a', { stepStatus: NodeStatus.Success });
  update('a', { runStatus: Status.Failed });
  update('a');
  expect(get).not.toHaveBeenCalled();
  get.mockResolvedValueOnce(reply(phase));
  act(() => show(true));
  expect(await screen.findByText('Batch')).toBeVisible();
  expect(screen.queryByRole('progressbar')).toBeNull();
  act(() => show(false));
  update('b');
  expect(get).toHaveBeenCalledOnce();
  expect(screen.queryByTestId('ve-node-progress')).toBeNull();
});

it('shows only the current sequential phase and counts parallel states without averaging', async () => {
  get
    .mockResolvedValueOnce(
      reply({ ...phase, status: 'success' }, { ...live, sequence: 2 })
    )
    .mockResolvedValueOnce(
      reply(
        { ...live, id: 'a' },
        { ...live, id: 'b', sequence: 2 },
        { ...phase, id: 'c', sequence: 3, status: 'success' },
        { ...phase, id: 'd', sequence: 4, status: 'failed' }
      )
    );
  const update = setup();
  update('first', { sub: true });
  expect(await screen.findByText('50%')).toBeVisible();
  expect(screen.getByRole('progressbar', { name: 'Batch' })).toHaveAttribute(
    'aria-valuenow',
    '5'
  );
  expect(screen.queryByText('private detail')).toBeNull();
  expect(screen.queryByText('sensitive log')).toBeNull();
  expect(get).toHaveBeenCalledWith(
    '/dag-runs/{name}/{dagRunId}/sub-dag-runs/{subDAGRunId}/steps/{stepName}/log',
    {
      params: {
        path: {
          name: 'demo',
          dagRunId: 'r1',
          subDAGRunId: 'child',
          stepName: 'work',
        },
        query: {
          remoteNode: 'edge',
          progress: true,
          progressAttempt: undefined,
        },
      },
    }
  );
  update('second', { sub: true });
  expect(
    await screen.findByText('Running 2 · Succeeded 1 · Failed 1')
  ).toBeVisible();
  expect(screen.queryByRole('progressbar')).toBeNull();
});

it('shares a snapshot and its updates with the step panel and clears it on retry', async () => {
  const slow = deferred();
  get
    .mockResolvedValueOnce(reply(live))
    .mockResolvedValueOnce(reply({ ...live, current: 7 }))
    .mockReturnValueOnce(slow.promise);
  const update = setup();
  update('a');
  expect(await screen.findByText('50%')).toBeVisible();
  update('a', { panel: true });
  expect(await screen.findAllByText('50%')).toHaveLength(2);
  expect(get).toHaveBeenCalledOnce();
  update('b', { panel: true });
  await waitFor(() => expect(screen.getAllByText('70%')).toHaveLength(2));
  expect(get).toHaveBeenCalledTimes(2);
  update('c', { panel: true, retryCount: 1 });
  expect(screen.queryByText('70%')).toBeNull();
  await act(async () => slow.resolve({ error: { message: 'private error' } }));
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.queryByTestId('ve-node-progress')).toBeNull();
  expect(screen.queryByText('private error')).toBeNull();
  expect(get).toHaveBeenCalledTimes(3);
  expect(
    within(screen.getByTestId('step-progress')).queryByText('50%')
  ).toBeNull();
});

it('reads the final snapshot while a live update is still in flight', async () => {
  const slow = deferred();
  get
    .mockResolvedValueOnce(reply(live))
    .mockReturnValueOnce(slow.promise)
    .mockResolvedValueOnce(
      reply({ ...phase, status: 'failed', message: 'Final message' })
    );
  const update = setup();
  update('a', { panel: true });
  await waitFor(() => expect(screen.getAllByText('50%')).toHaveLength(2));
  update('b', { panel: true });
  await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  update('c', {
    panel: true,
    stepStatus: NodeStatus.Success,
    runStatus: Status.Success,
  });
  expect(await screen.findByText('Final message')).toBeVisible();
  await act(async () => slow.resolve(reply(live)));
  expect(screen.getByText('Final message')).toBeVisible();
  expect(screen.queryByTestId('ve-node-progress')).toBeNull();
});
