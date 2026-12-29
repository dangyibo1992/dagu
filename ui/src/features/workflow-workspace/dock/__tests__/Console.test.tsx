// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
} from '@testing-library/react';
import { UserPreferencesProvider } from '@/contexts/UserPreference';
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
  beforeEach(() => {
    client.GET.mockReset();
    save.mockReset();
  });

  it('does not count zero-byte stderr, blank lines or empty failure messages as errors', async () => {
    const root = run([
      step,
      { ...step, step: { name: 'verify' }, error: ' \r\n' },
    ]);
    client.GET.mockImplementation(
      async (_url, { params: { query, path } }) => ({
        data:
          query.stream === 'stdout'
            ? { content: path.stepName, lineCount: 1 }
            : // Zero is omitted by the API for an empty file.
              path.stepName === 'build'
              ? { content: '' }
              : { content: '\r\n \n', lineCount: 3 },
      })
    );
    render(<RunConsole run={root} />, { wrapper: UserPreferencesProvider });
    expect(await screen.findByText('2 / 2')).toBeVisible();
    expect(screen.getByText('Full run')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Live' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Show latest lines' })
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Error' }));
    expect(screen.getByText('0 / 2')).toBeVisible();
    expect(screen.getByText('No matches')).toBeVisible();
  });

  it('keeps the same stage color across streams, error messages and filters', async () => {
    const root = run([
      { ...step, stderr: '', step: { name: 'prepare' } },
      { ...step, error: 'process failed' },
    ]);
    client.GET.mockImplementation(
      async (_url, { params: { path, query } }) => ({
        data: { content: path.stepName + ' ' + query.stream },
      })
    );
    render(<RunConsole run={root} />, { wrapper: UserPreferencesProvider });
    await screen.findByText('4 / 4');
    const build = screen.getAllByTitle('build')[0]!.className;
    expect(screen.getByTitle('prepare').className).not.toBe(build);
    expect(screen.getByTitle('prepare')).toHaveClass(
      'bg-current/8',
      'dark:bg-transparent',
      'text-[var(--series-1)]'
    );
    expect(screen.getByRole('region', { name: 'Console' })).toHaveClass(
      'bg-background'
    );
    expect(screen.getByTitle('build · stderr').className).toBe(build);
    expect(screen.getByText('build stderr')).toHaveClass('text-destructive');
    fireEvent.click(screen.getByRole('button', { name: 'Error' }));
    expect(screen.getByTitle('build').className).toBe(build);
    expect(screen.getByText('process failed')).toHaveClass('text-destructive');
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'stderr' },
    });
    await screen.findByText('1 / 4');
    expect(screen.getByTitle('build · stderr').className).toBe(build);
  });

  it('groups adjacent workflow events without treating a step named run as an event', async () => {
    const root = {
      ...run([{ ...step, step: { name: 'run' }, stderr: '' }]),
      log: 'scheduler.log',
    };
    client.GET.mockImplementation(async (_url, { params: { path } }) => ({
      data: path.stepName
        ? { content: 'step output', lineTimes: [4000] }
        : {
            content: 'begin\nwaiting\nready\nend',
            lineTimes: [1000, 2000, 3000, 5000],
          },
    }));
    render(<RunConsole run={root} />, { wrapper: UserPreferencesProvider });
    await screen.findByText('5 / 5');
    const marks = () =>
      screen
        .getAllByRole('img', { name: 'Workflow event' })
        .map((el) => el.dataset.eventPart);
    expect(marks()).toEqual(['first', 'middle', 'last', 'single']);
    expect(screen.getByText('run')).toHaveClass('font-semibold');
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'waiting' },
    });
    await screen.findByText('1 / 5');
    expect(marks()).toEqual(['single']);
    const result = await session().refresh(root, signal);
    expect(formatConsoleLine(result.lines[0]!)).toContain('[run] begin');
  });

  it('preserves the child path on workflow-level errors', async () => {
    const root = run([
      {
        step: { name: 'parent' },
        subRuns: [{ dagRunId: 'child-id', dagName: 'child' }],
      },
    ]);
    client.GET.mockResolvedValue({
      data: {
        dagRunDetails: {
          ...run([]),
          dagRunId: 'child-id',
          error: 'child failed',
        },
      },
    });
    render(<RunConsole run={root} />, { wrapper: UserPreferencesProvider });
    expect(await screen.findByText('child failed')).toHaveClass(
      'text-destructive'
    );
    expect(
      screen.getByRole('img', { name: /parent .*child.*Workflow event/ })
    ).toHaveTextContent('parent / child');
    expect(screen.queryByText(/\/ run$/)).toBeNull();
  });

  it('advances over blank stderr pages and re-reads the correct partial line', async () => {
    const active = run(
      [{ ...step, stdout: '', status: NodeStatus.Running }],
      Status.Running
    );
    const reader = session();
    client.GET.mockResolvedValueOnce({
      data: { content: '\n ', lineCount: 2, hasMore: true },
    })
      .mockResolvedValueOnce({ data: { content: 'a\n', lineCount: 2 } })
      .mockResolvedValueOnce({ data: { content: 'b', lineCount: 1 } });
    expect(
      (await reader.refresh(active, signal)).lines.map((l) => l.text)
    ).toEqual(['a']);
    expect(
      (await reader.refresh(active, signal)).lines.map((l) => l.text)
    ).toEqual(['a', 'b']);
    expect(
      client.GET.mock.calls.map((call) => call[1].params.query.offset)
    ).toEqual([1, 3, 4]);
  });

  it('bounds retained text across streams without resetting physical file offsets', async () => {
    const active = run(
      [{ ...step, status: NodeStatus.Running }],
      Status.Running
    );
    const reader = new ConsoleSession(client as never, 'local', {
      rows: 10,
      chars: 8,
    });
    client.GET.mockResolvedValueOnce({
      data: { content: 'oldest\nnew', lineTimes: [1, 3] },
    })
      .mockResolvedValueOnce({ data: { content: 'err', lineTimes: [2] } })
      .mockResolvedValueOnce({ data: { content: 'new!', lineTimes: [3] } })
      .mockResolvedValueOnce({ data: { content: 'err', lineTimes: [2] } });
    const result = await reader.refresh(active, signal);
    expect(result.trimmed).toBe(true);
    expect(result.lines.map((l) => l.text)).toEqual(['err', 'new']);
    expect(
      (await reader.refresh(active, signal)).lines.map((l) => l.text)
    ).toEqual(['err', 'new!']);
    expect(
      client.GET.mock.calls.map((call) => call[1].params.query.offset)
    ).toEqual([1, 1, 2, 1]);
  });

  it('offers wrapping with the shared log preference and a distinct stage label', async () => {
    const text = 'segment/'.repeat(200);
    client.GET.mockResolvedValue({ data: { content: text } });
    render(
      <UserPreferencesProvider>
        <RunConsole run={run([{ ...step, stderr: '' }])} />
      </UserPreferencesProvider>
    );
    const message = await screen.findByText(text);
    expect(screen.getByTitle('build')).toHaveClass('font-semibold');
    const wrap = screen.getByRole('button', { name: 'Wrap lines' });
    expect(message).toHaveClass('whitespace-pre-wrap');
    fireEvent.click(wrap);
    expect(wrap).toHaveAttribute('aria-pressed', 'false');
    expect(message).toHaveClass('whitespace-pre');
    fireEvent.click(wrap);
  });

  it('moves the message below its source on narrow viewports and measures wrapping', async () => {
    client.GET.mockResolvedValue({ data: { content: 'long output\nnext' } });
    const heights = vi
      .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.dataset.lineIndex === '0' ? 110 : 44;
      });
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private callback: () => void) {}
        observe(element: HTMLElement) {
          Object.defineProperties(element, {
            clientWidth: { value: 320 },
            clientHeight: { value: 190 },
          });
          this.callback();
        }
        disconnect() {}
      }
    );
    try {
      render(<RunConsole run={run([{ ...step, stderr: '' }])} />, {
        wrapper: UserPreferencesProvider,
      });
      const line = await screen.findByText('long output');
      expect(line).toHaveClass('col-span-2');
      expect(line.parentElement?.parentElement).toHaveStyle({
        height: '154px',
      });
    } finally {
      heights.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('aborts background polling and refreshes after the document becomes visible', async () => {
    const visibility = vi
      .spyOn(document, 'hidden', 'get')
      .mockReturnValue(false);
    try {
      const active = run(
        [{ ...step, stderr: '', status: NodeStatus.Running }],
        Status.Running
      );
      client.GET.mockResolvedValueOnce({
        data: { content: 'first' },
      }).mockResolvedValueOnce({ data: { content: 'last' } });
      render(<RunConsole run={active} />, { wrapper: UserPreferencesProvider });
      expect(await screen.findByText('first')).toBeVisible();
      expect(screen.getByRole('button', { name: 'Live' })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      visibility.mockReturnValue(true);
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(client.GET.mock.calls[0]?.[1].signal.aborted).toBe(true);
      expect(client.GET).toHaveBeenCalledTimes(1);
      visibility.mockReturnValue(false);
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(await screen.findByText('last')).toBeVisible();
    } finally {
      visibility.mockRestore();
    }
  });

  it('re-reads all pages for truncated downloads and refuses incomplete exports', async () => {
    const root = run([{ ...step, stderr: '' }]);
    const all = Array.from({ length: 20_001 }, (_, i) => 'line-' + i);
    client.GET.mockImplementation(
      async (
        _url,
        {
          params: {
            query: { offset, limit },
          },
        }
      ) => ({
        data: {
          content: all.slice(offset - 1, offset - 1 + limit).join('\n'),
          hasMore: offset - 1 + limit < all.length,
        },
      })
    );
    render(<RunConsole run={root} />, { wrapper: UserPreferencesProvider });
    expect(await screen.findByText(/Only recent lines/)).toBeVisible();
    expect(screen.queryByText('line-0')).toBeNull();
    const button = screen.getByRole('button', { name: 'Download full log' });
    client.GET.mockRejectedValueOnce(new Error());
    fireEvent.click(button);
    expect(await screen.findByText('Download failed')).toBeVisible();
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const full = await save.mock.calls[0]?.[0].text();
    expect(full).toContain('[build] line-0\n');
    expect(full).toContain('[build] line-20000\n');
    expect(full.split('\n')).toHaveLength(20_002);
  });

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
    expect(lines[2]?.stage).toBe('scan');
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
    render(<RunConsole run={run([step])} />, {
      wrapper: UserPreferencesProvider,
    });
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
