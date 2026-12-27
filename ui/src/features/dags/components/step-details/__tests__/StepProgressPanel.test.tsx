// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeStatus, Status } from '@/api/v1/schema';
import { loadStaticMessages, translateStatic } from '@/i18n/translateStatic';
import {
  deferred,
  node,
  run,
} from '@/features/workflow-workspace/data/__tests__/fixtures';
import { StepProgressPanel } from '../StepProgressPanel';

const get = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/api', () => ({ useClient: () => ({ GET: get }) }));
vi.mock('@/contexts/RemoteNodeContext', () => ({
  useRemoteNode: () => 'edge',
}));

const base = { sequence: 1, name: 'Patch', startedAt: '2026-01-15T02:00:00Z' };
const live = { ...base, status: 'running', current: 26, total: 40 };
const done = { ...base, status: 'success', finishedAt: '2026-01-15T02:00:03Z' };
const reply = (phases: unknown[], extra = {}) => ({
  data: {
    content: '',
    progress: {
      attempt: 1,
      latestAttempt: 1,
      truncated: false,
      phases,
      ...extra,
    },
  },
});

function setup() {
  const viewLog = vi.fn();
  const cache = new Map();
  const panel = (
    progressRevision?: string,
    sub = false,
    status = NodeStatus.Running,
    retryCount = 0
  ) => {
    const step = node('install', status, { progressRevision, retryCount });
    const details = run(sub ? 'child' : 'r1', [step], Status.Running, {
      rootDAGRunName: 'demo',
      rootDAGRunId: 'r1',
    });
    return (
      <SWRConfig value={{ provider: () => cache }}>
        <StepProgressPanel run={details} node={step} onViewLog={viewLog} />
      </SWRConfig>
    );
  };
  const { rerender } = render(panel());
  return {
    viewLog,
    show: (...args: Parameters<typeof panel>) => rerender(panel(...args)),
  };
}

beforeEach(() => {
  get.mockReset();
});

describe('StepProgressPanel', () => {
  it('loads the translated tab and phase labels from the Simplified Chinese catalog', async () => {
    expect(await loadStaticMessages('zh-CN')).toBe(true);
    expect(translateStatic('zh-CN', 'Progress')).toBe('进度');
    expect(translateStatic('zh-CN', 'Reported by the program')).toBe(
      '由程序上报'
    );
    expect(translateStatic('zh-CN', 'Interrupted')).toBe('已中断');
  });

  it('distinguishes no reports from an older worker with no new reads', () => {
    const step = node('install', NodeStatus.Running, { progressEnabled: true });
    const remote = run('r1', [step], Status.Running, { workerId: 'edge-3' });
    const renderFor = (details: typeof remote) => (
      <StepProgressPanel run={details} node={step} />
    );
    const { rerender } = render(renderFor(remote));
    expect(screen.getByText('edge-3')).toBeVisible();
    expect(
      screen.getByText(/has not advertised progress support/)
    ).toBeVisible();
    rerender(renderFor({ ...remote, stepProgressSupported: true }));
    expect(screen.getByText('No progress reported yet.')).toBeVisible();
    rerender(renderFor({ ...remote, workerId: 'local' }));
    expect(screen.queryByText('local')).toBeNull();
    expect(screen.getByText('No progress reported yet.')).toBeVisible();
    expect(get).not.toHaveBeenCalled();
  });

  it('shows saved phases across a gap even without a worker capability flag', async () => {
    const step = node('install', NodeStatus.Running, {
      progressEnabled: true,
      progressRevision: 'remote',
    });
    const remote = run('r1', [step], Status.Running, { workerId: 'edge-3' });
    const reportedAt = '2023-02-01T02:00:00Z';
    get.mockResolvedValueOnce(reply([live], { reportedAt, gap: true }));
    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <StepProgressPanel run={remote} node={step} />
      </SWRConfig>
    );
    expect(await screen.findByText('65%')).toBeVisible();
    expect(screen.getByText(/Some progress reports were missed/)).toBeVisible();
    expect(screen.getByTestId('step-last-report')).toHaveAttribute(
      'dateTime',
      reportedAt
    );
    expect(screen.queryByText(/has not advertised/)).toBeNull();
    expect(screen.queryByText('Failed')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(get).toHaveBeenCalledOnce();
  });

  it('omits bad timestamps and clears a prior gap when changing attempts', async () => {
    get
      .mockResolvedValueOnce(
        reply([live], {
          reportedAt: '2023-02-01T01:00:00Z',
          gap: true,
          attempt: 2,
          latestAttempt: 2,
        })
      )
      .mockResolvedValueOnce(
        reply([done], { reportedAt: 'bad', latestAttempt: 2 })
      );
    const { show } = setup();
    show('v2');
    expect(await screen.findByTestId('step-last-report')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Previous attempt' }));
    expect(await screen.findByText('Attempt 1 of 2')).toBeVisible();
    expect(screen.queryByText(/Some progress reports were missed/)).toBeNull();
    expect(screen.queryByTestId('step-last-report')).toBeNull();
  });

  it('does not request logs without progress and keeps log content out of the panel', async () => {
    const { show, viewLog } = setup();
    expect(get).not.toHaveBeenCalled();
    expect(screen.queryByTestId('step-progress')).toBeNull();
    get.mockResolvedValueOnce({ data: { content: 'old log' } });
    show('no-file');
    await waitFor(() =>
      expect(screen.queryByTestId('step-progress')).toBeNull()
    );
    get.mockResolvedValueOnce(reply([live]));
    show('v1');
    expect(await screen.findByText('65%')).toBeVisible();
    expect(screen.getByText('26/40')).toBeVisible();
    expect(screen.getByRole('progressbar', { name: 'Patch' })).toHaveAttribute(
      'aria-valuemax',
      '40'
    );
    expect(screen.getByText('Reported by the program')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'View log' }));
    expect(viewLog).toHaveBeenCalledOnce();
    expect(get).toHaveBeenLastCalledWith(
      '/dag-runs/{name}/{dagRunId}/steps/{stepName}/log',
      {
        params: {
          path: { name: 'demo', dagRunId: 'r1', stepName: 'install' },
          query: { remoteNode: 'edge', progress: true },
        },
      }
    );
    show('v1');
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('distinguishes same-name phases even with masked IDs and keeps active phases first', async () => {
    const a = { ...live, id: '***', current: 1 };
    const b = { ...live, id: '***', sequence: 2 };
    get
      .mockResolvedValueOnce(reply([a, b]))
      .mockResolvedValueOnce(
        reply([
          { ...a, ...done },
          b,
          { ...done, sequence: 3, status: 'failed' },
        ])
      );
    const { show } = setup();
    show('first');
    expect(await screen.findByText('Running 2')).toBeVisible();
    expect(
      screen.getByRole('progressbar', { name: 'Patch (***) #1' })
    ).toHaveAttribute('aria-valuenow', '1');
    expect(
      screen.getByRole('progressbar', { name: 'Patch (***) #2' })
    ).toHaveAttribute('aria-valuenow', '26');
    show('next');
    expect(await screen.findByText('Running 1')).toBeVisible();
    expect(screen.getByText('Succeeded 1')).toBeVisible();
    expect(screen.getByText('Failed 1')).toBeVisible();
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('#2');
  });

  it('filters parallel phases locally and returns to all when a status disappears', async () => {
    const a = { ...live, id: 'first' };
    const b = { ...done, id: 'second', sequence: 2, status: 'failed' };
    const c = { ...done, id: 'third', sequence: 3 };
    get
      .mockResolvedValueOnce(reply([a, b, c]))
      .mockResolvedValueOnce(reply([{ ...done, id: 'first' }, b, c]));
    const { show } = setup();
    show('first');
    const failed = await screen.findByRole('button', { name: 'Failed 1' });
    expect(screen.getAllByRole('listitem')[1]).toHaveTextContent('#2');
    fireEvent.click(failed);
    expect(failed).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('listitem')).toHaveTextContent('second');
    fireEvent.click(screen.getByRole('button', { name: 'Running 1' }));
    expect(screen.getByRole('listitem')).toHaveTextContent('first');
    expect(get).toHaveBeenCalledOnce();
    show('finished');
    await waitFor(() =>
      expect(screen.getAllByRole('listitem')).toHaveLength(3)
    );
    expect(screen.getByRole('button', { name: 'All 3' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('#2');
  });

  it('coalesces rapid revisions and reads the final state without guessing a percentage', async () => {
    const initial = deferred();
    get
      .mockReturnValueOnce(initial.promise)
      .mockResolvedValueOnce(reply([done]));
    const { show } = setup();
    show('r1');
    show('r2');
    show('r3');
    expect(get).toHaveBeenCalledOnce();
    await act(async () => initial.resolve(reply([live])));
    expect(await screen.findByText('Succeeded')).toBeVisible();
    expect(screen.getByText('3s')).toBeVisible();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText(/%/)).toBeNull();
    expect(get).toHaveBeenCalledTimes(2);
    get.mockResolvedValueOnce(reply([{ ...done, status: 'interrupted' }]));
    show('r3', false, NodeStatus.Failed);
    expect(await screen.findByText('Interrupted')).toBeVisible();
  });

  it('shows distinct outcomes, repeated names and truncation as text without creating links or HTML', async () => {
    const unsafe = '<a href="https://example.org">run</a>';
    get.mockResolvedValueOnce(
      reply(
        [
          { ...done, message: unsafe, status: 'failed' },
          { ...done, sequence: 2, status: 'skipped' },
          { ...done, name: '<img src=x>', sequence: 3, status: 'canceled' },
        ],
        { truncated: true }
      )
    );
    const { show } = setup();
    show('v1');
    expect(await screen.findByText('Some phases were omitted.')).toBeVisible();
    expect(screen.getByText(unsafe)).toBeVisible();
    expect(screen.getByText('<img src=x>')).toBeVisible();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getAllByText('Patch')).toHaveLength(2);
    expect(screen.getByText('Failed')).toBeVisible();
    expect(screen.getByText('Skipped')).toBeVisible();
    expect(screen.getByText('Canceled')).toBeVisible();
  });

  it('reads only the requested attempt, with the parent route for child runs', async () => {
    const latest = reply([], { attempt: 2, latestAttempt: 2 });
    get
      .mockResolvedValueOnce(latest)
      .mockResolvedValueOnce(reply([done], { latestAttempt: 2 }))
      .mockResolvedValueOnce(latest);
    const { show } = setup();
    show('v2', true);
    expect(
      await screen.findByText('No phases reported for this attempt.')
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Previous attempt' }));
    expect(await screen.findByText('Attempt 1 of 2')).toBeVisible();
    expect(screen.getByText('Succeeded')).toBeVisible();
    expect(get).toHaveBeenLastCalledWith(
      '/dag-runs/{name}/{dagRunId}/sub-dag-runs/{subDAGRunId}/steps/{stepName}/log',
      {
        params: {
          path: {
            name: 'demo',
            dagRunId: 'r1',
            subDAGRunId: 'child',
            stepName: 'install',
          },
          query: { remoteNode: 'edge', progress: true, progressAttempt: 1 },
        },
      }
    );
    fireEvent.click(screen.getByRole('button', { name: 'Latest attempt' }));
    expect(await screen.findByText('Attempt 2 of 2')).toBeVisible();
    expect(screen.queryByText('Succeeded')).toBeNull();
  });

  it('clears a stale snapshot through a retry and respects the oldest retained attempt', async () => {
    const pending = deferred();
    get
      .mockResolvedValueOnce(reply([live]))
      .mockReturnValueOnce(pending.promise);
    const { show } = setup();
    show('v1');
    expect(await screen.findByText('65%')).toBeVisible();
    show('v2', false, NodeStatus.Running, 1);
    expect(screen.queryByText('65%')).toBeNull();
    await act(async () =>
      pending.resolve(
        reply([], {
          attempt: 15,
          latestAttempt: 15,
          earliestAttempt: 6,
        })
      )
    );
    expect(
      await screen.findByText('Earlier attempts were trimmed.')
    ).toBeVisible();
    get.mockResolvedValueOnce(
      reply([done], { attempt: 14, latestAttempt: 23, earliestAttempt: 14 })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Previous attempt' }));
    expect(await screen.findByText('Attempt 14 of 23')).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Previous attempt' })
    ).toBeDisabled();
  });

  it('drops stale results on run changes and does not display authorization errors verbatim', async () => {
    const late = deferred();
    get
      .mockReturnValueOnce(late.promise)
      .mockResolvedValueOnce({ error: { message: 'private' } });
    const { show } = setup();
    show('v1');
    show('v1', true);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load progress.'
    );
    await act(async () => late.resolve(reply([live])));
    expect(screen.queryByText('65%')).toBeNull();
    expect(screen.queryByText('private')).toBeNull();
    get.mockResolvedValueOnce(reply([done]));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Succeeded')).toBeVisible();
  });
});
