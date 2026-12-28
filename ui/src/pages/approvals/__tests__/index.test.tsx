// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import * as React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { components, Status } from '@/api/v1/schema';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useProjectQuery } from '@/contexts/ProjectContext';
import { useClient } from '@/hooks/api';
import { useDAGRunsListSSE } from '@/hooks/useDAGRunsListSSE';
import { usePageVisible } from '@/hooks/usePageVisible';
import { formatAbsoluteTime } from '@/lib/dagRunTiming';
import { WorkspaceKind, type WorkspaceSelection } from '@/lib/workspace';
import ApprovalsPage from '../index';

vi.mock('@/contexts/ProjectContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/contexts/ProjectContext')>()),
  useProjectQuery: vi.fn(),
}));

vi.mock('@/hooks/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/api')>()),
  useClient: vi.fn(),
}));

vi.mock('@/hooks/useDAGRunsListSSE', () => ({
  useDAGRunsListSSE: vi.fn(),
}));

vi.mock('@/hooks/usePageVisible', () => ({
  usePageVisible: vi.fn(),
}));

type WaitingRun = components['schemas']['DAGRunSummary'];

const getMock = vi.fn();
let projectValue: string | undefined = 'proj-1';
let visibleValue = true;

const sseState: {
  isConnected: boolean;
  data: { dagRuns: WaitingRun[] } | undefined;
} = { isConnected: false, data: undefined };

function makeRun(
  overrides: Partial<WaitingRun> & { name: string; dagRunId: string }
): WaitingRun {
  return {
    status: Status.Waiting,
    statusLabel: 'waiting',
    startedAt: '2024-05-01T09:00:00Z',
    finishedAt: '2024-05-01T10:00:00Z',
    ...overrides,
  } as WaitingRun;
}

type Page = { dagRuns: WaitingRun[]; nextCursor?: string };

/** Queues the pages that consecutive /dag-runs calls return. */
function mockPages(pages: Page[]) {
  let call = 0;
  getMock.mockImplementation(() => {
    const page = pages[Math.min(call, pages.length - 1)];
    call += 1;
    return Promise.resolve({ data: page, error: undefined });
  });
}

function queryOf(callIndex: number): Record<string, unknown> | undefined {
  const options = getMock.mock.calls[callIndex]?.[1] as
    | { params?: { query?: Record<string, unknown> } }
    | undefined;
  return options?.params?.query;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const DEFAULT_WORKSPACE_SELECTION: WorkspaceSelection = {
  kind: WorkspaceKind.all,
};

function pageTree(options?: {
  remoteNode?: string;
  workspaceSelection?: WorkspaceSelection;
}): React.ReactElement {
  return (
    <MemoryRouter initialEntries={['/approvals']}>
      <AppBarContext.Provider
        value={{
          title: '',
          setTitle: () => undefined,
          remoteNodes: ['local', 'node-2'],
          setRemoteNodes: () => undefined,
          selectedRemoteNode: options?.remoteNode ?? 'local',
          selectRemoteNode: () => undefined,
          workspaces: [],
          workspaceSelection:
            options?.workspaceSelection ?? DEFAULT_WORKSPACE_SELECTION,
          selectWorkspace: () => undefined,
        }}
      >
        <ApprovalsPage />
      </AppBarContext.Provider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  getMock.mockReset();
  projectValue = 'proj-1';
  visibleValue = true;
  sseState.isConnected = false;
  sseState.data = undefined;
  vi.mocked(useClient).mockReturnValue({
    GET: getMock,
  } as unknown as ReturnType<typeof useClient>);
  vi.mocked(useDAGRunsListSSE).mockReset();
  vi.mocked(useDAGRunsListSSE).mockImplementation(
    () => sseState as unknown as ReturnType<typeof useDAGRunsListSSE>
  );
  vi.mocked(useProjectQuery).mockImplementation(() => ({
    project: projectValue,
  }));
  vi.mocked(usePageVisible).mockReset();
  vi.mocked(usePageVisible).mockImplementation(() => visibleValue);
});

describe('approvals page', () => {
  it('displays the review scope and excludes conflicting project rows', async () => {
    mockPages([
      {
        dagRuns: [
          makeRun({ name: 'example', dagRunId: 'run-a', project: 'proj-1' }),
          makeRun({ name: 'example', dagRunId: 'run-b', project: 'proj-2' }),
        ],
      },
    ]);
    render(pageTree({ remoteNode: 'node-2' }));
    const scope = screen.getByTestId('approval-scope');
    expect(scope).toHaveTextContent('proj-1');
    expect(scope).toHaveTextContent('node-2');
    expect(await screen.findByTestId('approval-open')).toHaveAttribute(
      'href',
      expect.stringContaining('run=run-a')
    );
    expect(screen.queryByText('run-b')).toBeNull();
  });

  it('filters by elapsed wait, keeping unknown and future times separate', async () => {
    const now = Date.now();
    const at = (hours: number) =>
      new Date(now - hours * 3_600_000).toISOString();
    const waiting = (dagRunId: string, finishedAt: string) =>
      makeRun({ name: 'release', dagRunId, startedAt: at(48), finishedAt });
    mockPages([
      {
        dagRuns: [
          waiting('just-now', at(0)),
          waiting('one-hour', at(1)),
          waiting('one-day', at(24)),
          waiting('future', at(-1)),
          waiting('missing', ''),
        ],
      },
    ]);
    render(pageTree());
    expect(await screen.findByTestId('approval-wait-all')).toHaveTextContent(
      '5'
    );
    expect(screen.getByTestId('approval-wait-recent')).toHaveTextContent('1');
    expect(screen.getByTestId('approval-wait-hour')).toHaveTextContent('1');
    expect(screen.getByTestId('approval-wait-day')).toHaveTextContent('1');
    expect(screen.getByTestId('approval-wait-unknown')).toHaveTextContent('2');
    fireEvent.click(screen.getByTestId('approval-wait-day'));
    expect(screen.getByTestId('approval-open')).toHaveAttribute(
      'href',
      expect.stringContaining('run=one-day')
    );
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'one-hour' },
    });
    expect(screen.getByText('No matches')).toBeVisible();
    fireEvent.click(
      screen.getByRole('button', { name: 'Reset waiting filters' })
    );
    expect(screen.getByRole('textbox')).toHaveValue('');
    expect(screen.getAllByTestId('approval-open')).toHaveLength(5);
    expect(getMock).toHaveBeenCalledOnce();
  });

  it('opens only a unique text match on Enter and keeps the scope in log links', async () => {
    mockPages([
      {
        dagRuns: [
          makeRun({ name: 'release', dagRunId: 'one' }),
          makeRun({ name: 'release', dagRunId: 'two' }),
        ],
      },
    ]);
    render(pageTree({ remoteNode: 'node-2' }));
    const search = await screen.findByRole('textbox');
    const log = screen.getByRole('link', { name: 'View logs for two' });
    const query = new URL((log as HTMLAnchorElement).href).searchParams;
    expect(Object.fromEntries(query)).toMatchObject({
      remoteNode: 'node-2',
      workspace: 'all',
      project: 'proj-1',
      run: 'two',
      dock: 'log',
    });
    const open = vi.fn();
    screen
      .getAllByTestId('approval-open')
      .forEach((link) => link.addEventListener('click', open));
    fireEvent.change(search, { target: { value: 'release' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    fireEvent.change(search, { target: { value: 'two' } });
    fireEvent.keyDown(search, { key: 'Enter', isComposing: true });
    expect(open).not.toHaveBeenCalled();
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(open).toHaveBeenCalledOnce();
    expect(open.mock.calls[0]?.[0].target).toBe(
      screen.getByTestId('approval-open')
    );
  });

  it('searches only loaded names and run IDs, including pages added while filtered', async () => {
    mockPages([
      {
        dagRuns: [
          makeRun({ name: 'Install', dagRunId: 'patch-01' }),
          makeRun({ name: 'Backup', dagRunId: 'patch-02' }),
        ],
        nextCursor: 'c1',
      },
      { dagRuns: [makeRun({ name: 'Backup', dagRunId: 'patch-03' })] },
    ]);
    render(pageTree());
    const filter = await screen.findByRole('textbox', {
      name: 'Filter loaded runs by workflow or run ID',
    });
    fireEvent.change(filter, { target: { value: '  INStall ' } });
    expect(screen.getByRole('link', { name: 'Install' })).toBeVisible();
    expect(screen.queryByText('patch-02')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('1/2');
    fireEvent.change(filter, { target: { value: 'PATCH-03' } });
    expect(screen.getByText('No matches')).toBeVisible();
    expect(getMock).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('patch-03')).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('1/3');
    expect(screen.queryByText('patch-02')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute(
      'href',
      expect.stringContaining('run=patch-03')
    );
    fireEvent.keyDown(filter, { key: 'Escape', isComposing: true });
    expect(filter).toHaveValue('PATCH-03');
    fireEvent.keyDown(filter, { key: 'Escape' });
    expect(filter).toHaveValue('');
    expect(filter).toHaveFocus();
    expect(screen.getAllByRole('link', { name: 'Open' })).toHaveLength(3);
    expect(getMock).toHaveBeenCalledTimes(2);
  });

  it('clears the filter on request and when the project changes', async () => {
    mockPages([
      { dagRuns: [makeRun({ name: 'private', dagRunId: 'alpha' })] },
      { dagRuns: [makeRun({ name: 'next', dagRunId: 'beta' })] },
    ]);
    const view = render(pageTree());
    const filter = await screen.findByRole('textbox');
    fireEvent.change(filter, { target: { value: 'miss' } });
    fireEvent.click(screen.getByRole('button', { name: 'Clear search (Esc)' }));
    expect(filter).toHaveFocus();
    expect(filter).toHaveValue('');
    fireEvent.change(filter, { target: { value: 'private' } });
    projectValue = 'proj-2';
    view.rerender(pageTree());
    expect(await screen.findByRole('link', { name: 'next' })).toBeVisible();
    expect(screen.getByRole('textbox')).toHaveValue('');
    expect(screen.queryByText('alpha')).not.toBeInTheDocument();
  });

  it('loads one bounded page, sorts oldest wait first, and loads more on demand', async () => {
    mockPages([
      {
        dagRuns: [
          makeRun({
            name: 'etl',
            dagRunId: 'run-new',
            finishedAt: '2024-05-01T11:00:00Z',
          }),
        ],
        nextCursor: 'c1',
      },
      {
        dagRuns: [
          makeRun({
            name: 'etl',
            dagRunId: 'run-old',
            finishedAt: '2024-05-01T10:00:00Z',
          }),
        ],
      },
    ]);

    render(pageTree());

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'etl' })).toBeInTheDocument();
    });
    expect(getMock).toHaveBeenCalledTimes(1);
    expect(queryOf(0)).toMatchObject({
      status: [Status.Waiting],
      fromDate: 1,
      limit: 50,
      remoteNode: 'local',
      workspace: 'all',
      project: 'proj-1',
    });
    expect(useDAGRunsListSSE).toHaveBeenCalledWith(
      expect.objectContaining({ status: [Status.Waiting], fromDate: 1 }),
      true,
      'local'
    );
    expect(queryOf(0)?.cursor).toBeUndefined();
    expect(
      screen.getByText('Loaded waiting runs: 1, oldest wait first')
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'More waiting runs may exist; load more to extend this list.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    await waitFor(() => {
      expect(getMock).toHaveBeenCalledTimes(2);
    });
    expect(queryOf(1)).toMatchObject({
      status: [Status.Waiting],
      fromDate: 1,
      limit: 50,
      cursor: 'c1',
    });
    await waitFor(() => {
      expect(screen.getAllByRole('link', { name: 'etl' })).toHaveLength(2);
    });
    const links = screen.getAllByRole('link', { name: 'etl' });
    expect(links[0]).toHaveAttribute(
      'href',
      expect.stringContaining('run=run-old')
    );
    expect(links[1]).toHaveAttribute(
      'href',
      expect.stringContaining('run=run-new')
    );
    expect(
      screen.getByText('Loaded waiting runs: 2, oldest wait first')
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Load more' })
    ).not.toBeInTheDocument();
    expect(getMock).toHaveBeenCalledTimes(2);
  });

  it('uses a valid finish time for waiting time and sorts unknown waits last', async () => {
    const validEarly = makeRun({
      name: 'etl',
      dagRunId: 'run-early',
      startedAt: '2024-05-01T08:00:00Z',
      finishedAt: '2024-05-01T10:00:00Z',
      queuedAt: '2024-05-01T00:30:00Z',
    });
    const validLate = makeRun({
      name: 'etl',
      dagRunId: 'run-late',
      startedAt: '2024-05-01T09:00:00Z',
      finishedAt: '2024-05-01T11:00:00Z',
      queuedAt: '2024-05-01T00:20:00Z',
    });
    const unknownDash = makeRun({
      name: 'etl',
      dagRunId: 'unknown-a',
      startedAt: '2024-05-01T07:00:00Z',
      finishedAt: '-',
      queuedAt: '2024-05-01T00:10:00Z',
    });
    const unknownZero = makeRun({
      name: 'etl',
      dagRunId: 'unknown-b',
      startedAt: '2024-05-01T06:00:00Z',
      finishedAt: '0001-01-01T00:00:00Z',
      queuedAt: '2024-05-01T00:05:00Z',
    });
    const unknownReversed = makeRun({
      name: 'etl',
      dagRunId: 'unknown-c',
      startedAt: '2024-05-01T12:00:00Z',
      finishedAt: '2024-05-01T11:30:00Z',
      queuedAt: '2024-05-01T00:01:00Z',
    });
    mockPages([
      {
        dagRuns: [
          unknownReversed,
          validLate,
          unknownZero,
          validEarly,
          unknownDash,
        ],
      },
    ]);

    render(pageTree());

    await waitFor(() => {
      expect(screen.getAllByRole('link', { name: 'etl' })).toHaveLength(5);
    });
    const links = screen.getAllByRole('link', { name: 'etl' });
    expect(links[0]).toHaveAttribute(
      'href',
      expect.stringContaining('run=run-early')
    );
    expect(links[1]).toHaveAttribute(
      'href',
      expect.stringContaining('run=run-late')
    );
    expect(links[2]).toHaveAttribute(
      'href',
      expect.stringContaining('run=unknown-a')
    );
    expect(links[3]).toHaveAttribute(
      'href',
      expect.stringContaining('run=unknown-b')
    );
    expect(links[4]).toHaveAttribute(
      'href',
      expect.stringContaining('run=unknown-c')
    );

    expect(
      screen.getByTitle(formatAbsoluteTime(validEarly.finishedAt) ?? '')
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        formatAbsoluteTime(validEarly.finishedAt, { seconds: false }) ?? ''
      )
    ).toHaveAttribute('datetime', validEarly.finishedAt);
    expect(
      screen.getByTitle(formatAbsoluteTime(validLate.finishedAt) ?? '')
    ).toBeInTheDocument();
    expect(
      screen.queryByTitle(formatAbsoluteTime('2024-05-01T00:10:00Z') ?? '')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTitle(formatAbsoluteTime('2024-05-01T07:00:00Z') ?? '')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTitle(formatAbsoluteTime(unknownReversed.finishedAt) ?? '')
    ).not.toBeInTheDocument();
    expect(screen.getAllByText('Start time unknown')).toHaveLength(3);
    expect(screen.queryByText(/Waiting since/i)).not.toBeInTheDocument();
  });

  it('marks every entry as needing verification and links to the run approval detail', async () => {
    mockPages([
      {
        dagRuns: [makeRun({ name: 'etl', dagRunId: 'run-a' })],
      },
    ]);

    render(pageTree());

    await waitFor(() => {
      expect(screen.getByText('To verify')).toBeInTheDocument();
    });
    expect(screen.getByText('Verify in run')).toBeInTheDocument();
    expect(screen.getByText('Waiting time')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /approve|reject/i })
    ).not.toBeInTheDocument();
    const open = screen.getByRole('link', { name: 'Open' });
    expect(open).toHaveAccessibleDescription('Verify in run');
    expect(open).toHaveAttribute('href', expect.stringContaining('/dags/etl?'));
    const href = open.getAttribute('href') ?? '';
    expect(href).toContain('run=run-a');
    expect(href).toContain('dock=actions');
    expect(href).toContain('remoteNode=local');
    expect(href).toContain('project=proj-1');
  });

  it('shows an authorization error when the scope is not readable and recovers on retry', async () => {
    getMock.mockResolvedValue({
      data: undefined,
      error: { message: 'forbidden', status: 403 },
    });

    render(pageTree());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('forbidden');
    expect(getMock).toHaveBeenCalledTimes(1);

    mockPages([{ dagRuns: [] }]);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(getMock).toHaveBeenCalledTimes(2);
    });
    expect(
      screen.getByText('No waiting runs in this scope.')
    ).toBeInTheDocument();
  });

  it('shows the empty state when nothing waits', async () => {
    mockPages([{ dagRuns: [] }]);

    render(pageTree());

    expect(
      await screen.findByText('No waiting runs in this scope.')
    ).toBeInTheDocument();
    expect(screen.queryByText('To verify')).not.toBeInTheDocument();
  });

  it('clears rows and pagination immediately when the project changes', async () => {
    const scopeB = deferred<{
      data: Page;
      error: undefined;
    }>();
    const runOld = makeRun({ name: 'etl', dagRunId: 'run-old' });
    getMock.mockImplementation(
      (
        _path: string,
        options: { params: { query: Record<string, unknown> } }
      ) => {
        const query = options.params.query;
        if (query.project === 'proj-2') {
          return scopeB.promise;
        }
        if (query.cursor === 'c1') {
          return Promise.resolve({
            data: { dagRuns: [runOld] },
            error: undefined,
          });
        }
        return Promise.resolve({
          data: {
            dagRuns: [makeRun({ name: 'etl', dagRunId: 'run-a' })],
            nextCursor: 'c1',
          },
          error: undefined,
        });
      }
    );

    const view = render(pageTree());
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'etl' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => {
      expect(screen.getAllByRole('link', { name: 'etl' })).toHaveLength(2);
    });
    expect(getMock).toHaveBeenCalledTimes(2);
    expect(
      screen.queryByRole('button', { name: 'Load more' })
    ).not.toBeInTheDocument();

    projectValue = 'proj-2';
    view.rerender(pageTree());

    expect(screen.queryByRole('link', { name: 'etl' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Load more' })
    ).not.toBeInTheDocument();
    expect(screen.getByText('Loading...')).toBeInTheDocument();
    expect(getMock).toHaveBeenCalledTimes(3);
    expect(queryOf(2)).toMatchObject({
      project: 'proj-2',
      limit: 50,
      status: [Status.Waiting],
      fromDate: 1,
    });
    expect(queryOf(2)?.cursor).toBeUndefined();

    await act(async () => {
      scopeB.resolve({
        data: { dagRuns: [makeRun({ name: 'etl', dagRunId: 'run-b' })] },
        error: undefined,
      });
      await scopeB.promise;
    });
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'etl' })).toHaveAttribute(
        'href',
        expect.stringContaining('run=run-b')
      );
    });
    expect(screen.queryByText('run-old')).not.toBeInTheDocument();
  });

  it('ignores stale responses from a previous scope', async () => {
    const scopeA = deferred<{ data: Page; error: undefined }>();
    const scopeB = deferred<{ data: Page; error: undefined }>();
    getMock.mockImplementation(
      (
        _path: string,
        options: { params: { query: Record<string, unknown> } }
      ) =>
        options.params.query.project === 'proj-1'
          ? scopeA.promise
          : scopeB.promise
    );

    const view = render(pageTree());
    await waitFor(() => {
      expect(getMock).toHaveBeenCalledTimes(1);
    });

    projectValue = 'proj-2';
    view.rerender(pageTree());
    await waitFor(() => {
      expect(getMock).toHaveBeenCalledTimes(2);
    });

    await act(async () => {
      scopeB.resolve({
        data: { dagRuns: [makeRun({ name: 'etl', dagRunId: 'run-b' })] },
        error: undefined,
      });
      await scopeB.promise;
    });
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'etl' })).toHaveAttribute(
        'href',
        expect.stringContaining('run=run-b')
      );
    });

    await act(async () => {
      scopeA.resolve({
        data: { dagRuns: [makeRun({ name: 'etl', dagRunId: 'run-a' })] },
        error: undefined,
      });
      await scopeA.promise;
    });
    expect(screen.getByRole('link', { name: 'etl' })).toHaveAttribute(
      'href',
      expect.stringContaining('run=run-b')
    );
    expect(screen.queryByText('run-a')).not.toBeInTheDocument();
  });

  it('scopes by remote node and workspace when they change', async () => {
    const nextScope = deferred<{ data: Page; error: undefined }>();
    getMock.mockImplementation(
      (
        _path: string,
        options: { params: { query: Record<string, unknown> } }
      ) =>
        options.params.query.remoteNode === 'node-2'
          ? nextScope.promise
          : Promise.resolve({
              data: {
                dagRuns: [makeRun({ name: 'etl', dagRunId: 'run-local' })],
              },
              error: undefined,
            })
    );

    const view = render(pageTree());
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'etl' })).toBeInTheDocument();
    });

    view.rerender(
      pageTree({
        remoteNode: 'node-2',
        workspaceSelection: {
          kind: WorkspaceKind.workspace,
          workspace: 'analytics',
        },
      })
    );
    expect(screen.queryByRole('link', { name: 'etl' })).not.toBeInTheDocument();
    expect(getMock).toHaveBeenCalledTimes(2);
    expect(queryOf(1)).toMatchObject({
      remoteNode: 'node-2',
      workspace: 'analytics',
      project: 'proj-1',
      limit: 50,
    });

    await act(async () => {
      nextScope.resolve({
        data: {
          dagRuns: [makeRun({ name: 'etl', dagRunId: 'run-remote' })],
        },
        error: undefined,
      });
      await nextScope.promise;
    });
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'etl' })).toHaveAttribute(
        'href',
        expect.stringContaining('run=run-remote')
      );
    });
    const href =
      screen.getByRole('link', { name: 'etl' }).getAttribute('href') ?? '';
    expect(href).toContain('remoteNode=node-2');
    expect(href).toContain('project=proj-1');
    expect(href).toContain('workspace=analytics');
  });

  it('keeps the loaded rows when loading the next page fails and retries it', async () => {
    let cursorCalls = 0;
    getMock.mockImplementation(
      (
        _path: string,
        options: { params: { query: Record<string, unknown> } }
      ) => {
        if (options.params.query.cursor === 'c1') {
          cursorCalls += 1;
          if (cursorCalls === 1) {
            return Promise.resolve({
              data: undefined,
              error: { message: 'older page forbidden', status: 403 },
            });
          }
          return Promise.resolve({
            data: {
              dagRuns: [makeRun({ name: 'etl', dagRunId: 'run-old' })],
            },
            error: undefined,
          });
        }
        return Promise.resolve({
          data: {
            dagRuns: [makeRun({ name: 'etl', dagRunId: 'run-new' })],
            nextCursor: 'c1',
          },
          error: undefined,
        });
      }
    );

    render(pageTree());
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'etl' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'older page forbidden'
    );
    expect(screen.getAllByRole('link', { name: 'etl' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Load more' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => {
      expect(screen.getAllByRole('link', { name: 'etl' })).toHaveLength(2);
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('refetches only the head page when the live run stream invalidates the list', async () => {
    vi.useFakeTimers();
    try {
      const runNew = makeRun({
        name: 'etl',
        dagRunId: 'run-new',
        finishedAt: '2024-05-01T11:00:00Z',
      });
      const runOld = makeRun({
        name: 'etl',
        dagRunId: 'run-old',
        finishedAt: '2024-05-01T10:00:00Z',
      });
      mockPages([{ dagRuns: [runNew], nextCursor: 'c1' }]);

      const view = render(pageTree());
      await vi.waitFor(() => {
        expect(screen.getByRole('link', { name: 'etl' })).toBeInTheDocument();
      });
      expect(getMock).toHaveBeenCalledTimes(1);

      mockPages([{ dagRuns: [runOld] }]);
      fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
      await vi.waitFor(() => {
        expect(screen.getAllByRole('link', { name: 'etl' })).toHaveLength(2);
      });
      expect(getMock).toHaveBeenCalledTimes(2);
      expect(queryOf(1)?.cursor).toBe('c1');

      mockPages([{ dagRuns: [runNew] }]);
      sseState.isConnected = true;
      sseState.data = { dagRuns: [] };
      view.rerender(pageTree());
      await act(async () => {
        vi.advanceTimersByTime(300);
      });

      await vi.waitFor(() => {
        expect(getMock).toHaveBeenCalledTimes(3);
      });
      expect(queryOf(2)?.cursor).toBeUndefined();
      expect(queryOf(2)?.limit).toBe(50);
      await vi.waitFor(() => {
        expect(screen.getAllByRole('link', { name: 'etl' })).toHaveLength(1);
      });
      expect(screen.getByRole('link', { name: 'etl' })).toHaveAttribute(
        'href',
        expect.stringContaining('run=run-new')
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('polls only the head page while visible and stops when the tab is hidden', async () => {
    vi.useFakeTimers();
    try {
      const run = makeRun({ name: 'etl', dagRunId: 'run-a' });
      mockPages([{ dagRuns: [run], nextCursor: 'c1' }]);

      const view = render(pageTree());
      await vi.waitFor(() => {
        expect(screen.getByRole('link', { name: 'etl' })).toBeInTheDocument();
      });
      expect(getMock).toHaveBeenCalledTimes(1);

      mockPages([{ dagRuns: [run] }]);
      await act(async () => {
        vi.advanceTimersByTime(5000);
      });
      await vi.waitFor(() => {
        expect(getMock).toHaveBeenCalledTimes(2);
      });
      expect(queryOf(1)?.cursor).toBeUndefined();
      expect(queryOf(1)?.limit).toBe(50);
      await vi.waitFor(() => {
        expect(
          screen.queryByRole('button', { name: 'Load more' })
        ).not.toBeInTheDocument();
      });

      visibleValue = false;
      view.rerender(pageTree());
      await act(async () => {
        vi.advanceTimersByTime(10000);
      });
      expect(getMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
