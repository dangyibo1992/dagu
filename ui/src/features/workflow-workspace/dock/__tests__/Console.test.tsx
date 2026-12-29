// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { NodeStatus, Status } from '@/api/v1/schema';
import type { ApiDAGRunDetails as Run } from '../../contracts';
import { ConsoleSession, formatConsoleLine } from '../consoleSession';
import { RunConsole } from '../RunConsole';
const { client, save } = vi.hoisted(() => ({
  client: { GET: vi.fn() },
  save: vi.fn(),
}));
vi.mock('@/hooks/api', () => ({ useClient: () => client }));
vi.mock('@/lib/download', () => ({ downloadBlob: save }));
vi.mock('@/contexts/RemoteNodeContext', () => ({
  useRemoteNode: () => 'local',
}));
vi.mock('../../step/StepLogPane', () => ({
  LogPageLink: () => null,
  runLogPageURL: () => '/',
}));
const signal = new AbortController().signal;
const session = () => new ConsoleSession(client as never, 'local');
const run = (nodes: unknown[], status = Status.Success) =>
  ({ dagRunId: 'root', name: 'deploy', status, nodes }) as Run;
const step = {
  step: { name: 'build' },
  stdout: 'out',
  stderr: 'err',
  startedAt: '2026-12-29T00:00:00Z',
  status: NodeStatus.Success,
};
describe('Console', () => {
  it('merges parallel streams and paged child logs, including the last partial line', async () => {
    const root = run([
      step,
      { step: { name: 'scan' }, nodeRuns: { total: 1 } },
    ]);
    client.GET.mockImplementation(async (url, { params: { path, query } }) => {
      expect(query.remoteNode).toBe('local');
      if (url.endsWith('/node-runs'))
        return {
          data: {
            items: [
              { node: 'host-a', runs: [{ step: 'scan', dagRunId: 'sub' }] },
            ],
            pagination: { totalPages: 1 },
          },
        };
      if (url.endsWith('{subDAGRunId}'))
        return {
          data: {
            dagRunDetails: {
              ...run([{ ...step, stderr: 'out' }]),
              dagRunId: 'sub',
            },
          },
        };
      if (path.subDAGRunId === 'sub')
        return { data: { content: 'child', lineTimes: [3000] } };
      if (query.stream === 'stderr')
        return { data: { content: 'warning', lineTimes: [2000] } };
      return {
        data:
          query.offset === 1
            ? { content: 'start', lineTimes: [1000], hasMore: true }
            : { content: 'finish', lineTimes: [4000] },
      };
    });
    const { lines, unavailable } = await session().refresh(root, signal);
    expect(unavailable).toEqual([]);
    expect(lines.map((x) => x.text)).toEqual([
      'start',
      'warning',
      'child',
      'finish',
    ]);
    expect(lines[1]?.error).toBe(true);
    expect(formatConsoleLine(lines[2]!)).toContain(
      '[scan / host-a / build] child'
    );
  });
  it('follows a growing line without duplicating it and reads the final write', async () => {
    const s = session();
    const active = run(
      [{ ...step, stderr: '', status: NodeStatus.Running }],
      Status.Running
    );
    client.GET.mockResolvedValueOnce({
      data: { content: 'a\nb' },
    }).mockResolvedValueOnce({ data: { content: 'bc\nd' } });
    await s.refresh(active, signal);
    const result = await s.refresh(run([{ ...step, stderr: '' }]), signal);
    expect(result.lines.map((l) => l.text)).toEqual(['a', 'bc', 'd']);
    expect(result.lines.every((l) => l.estimated)).toBe(true);
  });
  it('keeps readable output and identifies missing sources', async () => {
    client.GET.mockResolvedValueOnce({
      data: { content: 'kept' },
    }).mockRejectedValueOnce(Error());
    const result = await session().refresh(run([step]), signal);
    expect(result.lines[0]?.text).toBe('kept');
    expect(result.unavailable).toEqual(['build · stderr']);
  });
  it('searches the full history and downloads the unfiltered output', async () => {
    client.GET.mockImplementation(async (_url, { params: { query } }) => ({
      data: {
        content:
          query.stream === 'stderr'
            ? 'failed'
            : Array.from({ length: 1200 }, (_, i) => 'row-' + i).join('\n'),
      },
    }));
    render(<RunConsole run={run([step])} />);
    expect(await screen.findByText('row-0')).toBeVisible();
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'row-1199' },
    });
    expect(await screen.findByText('row-1199')).toBeVisible();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Error' }));
    expect(await screen.findByText('failed')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Download full log' }));
    expect(save.mock.calls[0]?.[0].size).toBeGreaterThan(12000);
  });
});
