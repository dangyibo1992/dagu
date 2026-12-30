// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { chooseOption } from '@/test/chooseOption';
import { fireEvent, render, screen, within } from '@testing-library/react';
import * as React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DAGRunActivityQueueBlockedReason,
  RestartPolicy,
  ServiceDAGState,
  Status,
  type components,
} from '@/api/v1/schema';
import { AppBarContext } from '@/contexts/AppBarContext';
import { ConfigContext, type Config } from '@/contexts/ConfigContext';
import { PeekContext } from '@/features/peek/PeekContext';
import { WorkspaceKind } from '@/lib/workspace';
import {
  type DAGRunActivityState,
  useDAGRunActivity,
} from '../../features/activity/hooks/useDAGRunActivity';
import {
  type GettingStarted,
  useGettingStarted,
} from '../../features/activity/hooks/useGettingStarted';
import type { DAGRunActivity } from '../../features/activity/lib/activityModel';
import { useQuery } from '../../hooks/api';
import { useSchedulerPause } from '../../hooks/useSchedulerPause';
import { useCanAccessSystemStatus } from '@/contexts/AuthContext';
import DashboardPage from '../index';

vi.mock('../../features/activity/hooks/useDAGRunActivity', () => ({
  useDAGRunActivity: vi.fn(),
}));

const serviceDAGs = vi.hoisted(() => ({
  current: [] as components['schemas']['ServiceDAG'][],
  error: null as unknown,
}));

vi.mock('@/features/service-dags/hooks/useServiceDAGs', () => ({
  useServiceDAGs: () => ({
    serviceDAGs: serviceDAGs.current,
    error: serviceDAGs.error,
  }),
}));

vi.mock('../../features/activity/hooks/useGettingStarted', () => ({
  useGettingStarted: vi.fn(),
}));

vi.mock('../../features/dags/components/common', async () => ({
  CreateDAGButton: (
    await import('../../features/dags/components/common/CreateDAGButton')
  ).default,
}));

vi.mock('@/features/dag-runs/components/common', () => ({
  DAGRunActions: () => <button type="button">Retry</button>,
}));

vi.mock('../../features/system-status/components/PathsCard', () => ({
  default: () => null,
}));

vi.mock('../../hooks/api', () => ({
  useClient: () => ({ POST: vi.fn() }),
  useQuery: vi.fn(),
}));

vi.mock('../../hooks/useSchedulerPause', () => ({
  useSchedulerPause: vi.fn(),
}));

vi.mock('@/contexts/AuthContext', () => ({
  useCanAccessSystemStatus: vi.fn(),
  useCanWrite: () => true,
}));

const useActivityMock = vi.mocked(useDAGRunActivity);
const useSchedulerPauseMock = vi.mocked(useSchedulerPause);

function mockGettingStarted(state: GettingStarted) {
  vi.mocked(useGettingStarted).mockReturnValue(state);
}

const checklist: GettingStarted = {
  status: 'visible',
  steps: [
    { id: 'run', done: false },
    { id: 'create', done: false },
  ],
  dismiss: vi.fn(),
};

function mockScheduler(schedulerRunning: boolean | undefined) {
  useSchedulerPauseMock.mockReturnValue({
    schedulerRunning,
  } as ReturnType<typeof useSchedulerPause>);
}
const useQueryMock = vi.mocked(
  useQuery as unknown as (path: string, init: unknown) => unknown
);

const NOW = Math.floor(Date.now() / 1000);
const FROM = NOW - 24 * 3600;

function makeConfig(overrides: Partial<Config> = {}): Config {
  return {
    apiURL: '/api/v1',
    basePath: '/',
    title: 'Dagu',
    navbarColor: '',
    tz: 'UTC',
    tzOffsetInSec: 0,
    version: 'test',
    maxDashboardPageLimit: 100,
    remoteNodes: 'local,remote-a',
    initialWorkspaces: [],
    authMode: 'none',
    setupRequired: false,
    oidcEnabled: false,
    oidcButtonLabel: '',
    proxyEnabled: false,
    proxyButtonLabel: '',
    terminalEnabled: false,
    gitSyncEnabled: false,
    updateAvailable: false,
    latestVersion: '',
    upgradeCommand: '',
    installMethod: 'binary',
    restartRequired: false,
    restartCommand: '',
    restartStopsRuns: false,
    restartCanKeepRuns: false,
    webUpgradeAvailable: false,
    permissions: {
      writeDags: true,
      runDags: true,
    },
    license: {
      valid: true,
      plan: 'community',
      expiry: '',
      features: [],
      gracePeriod: false,
      community: true,
      source: 'test',
      warningCode: '',
    },
    paths: {
      dagsDir: '',
      logDir: '',
      suspendFlagsDir: '',
      adminLogsDir: '',
      baseConfig: '',
      dagRunsDir: '',
      queueDir: '',
      procDir: '',
      serviceRegistryDir: '',
      configFileUsed: '',
      gitSyncDir: '',
      auditLogsDir: '',
    },
    ...overrides,
  };
}

function pageTree(config: Partial<Config> = {}, workspace?: string) {
  return (
    <MemoryRouter initialEntries={['/']}>
      <ConfigContext.Provider value={makeConfig(config)}>
        <AppBarContext.Provider
          value={{
            title: '',
            setTitle: () => undefined,
            remoteNodes: ['local'],
            setRemoteNodes: () => undefined,
            selectedRemoteNode: 'local',
            selectRemoteNode: () => undefined,
            workspaces: [],
            workspaceSelection: workspace
              ? { kind: WorkspaceKind.workspace, workspace }
              : { kind: WorkspaceKind.all },
            selectWorkspace: () => undefined,
          }}
        >
          <DashboardPage />
        </AppBarContext.Provider>
      </ConfigContext.Provider>
    </MemoryRouter>
  );
}

function renderPage(config: Partial<Config> = {}) {
  return render(pageTree(config));
}

function makeActivity(overrides: Partial<DAGRunActivity> = {}): DAGRunActivity {
  return {
    from: FROM,
    to: NOW + 600,
    runs: [],
    attention: [],
    active: [],
    upcoming: [],
    queues: [],
    ...overrides,
  };
}

function mockActivity(state: Partial<DAGRunActivityState>) {
  useActivityMock.mockReturnValue({
    runs: state.activity?.runs ?? [],
    isLoading: false,
    unavailable: false,
    refresh: vi.fn().mockResolvedValue(undefined),
    hasMore: false,
    loadMore: vi.fn().mockResolvedValue(undefined),
    isLoadingMore: false,
    loadMoreError: null,
    paused: false,
    resume: vi.fn(),
    ...state,
  });
}

function mockDAGList(names: string[]) {
  useQueryMock.mockImplementation((path, init) =>
    path === '/dags' && init
      ? {
          data: {
            dags: names.map((name) => ({ dag: { name } })),
            pagination: { totalRecords: names.length },
          },
        }
      : { data: undefined }
  );
}

const billingFailure = {
  name: 'billing',
  dagRunId: 'billing-9',
  status: Status.Failed,
  startedAt: NOW - 600,
  failedStep: 'reconcile',
  error: 'exit status 3',
};

const reportRuns = [1, 2, 3].map((index) => ({
  name: 'report',
  dagRunId: `report-${index}`,
  status: Status.Success,
  startedAt: NOW - 60 * index,
}));

// A run still going from before the window, which only the in-progress
// list carries.
const backfillRun = {
  name: 'backfill',
  dagRunId: 'backfill-1',
  status: Status.Running,
  startedAt: FROM - 3600,
};

const busyActivity = makeActivity({
  runs: [...reportRuns, billingFailure],
  attention: [billingFailure],
  active: [{ name: 'approve', dagRunId: 'a-1', status: Status.Waiting }],
  upcoming: [{ name: 'nightly', fileName: 'nightly', nextRun: NOW + 3600 }],
});

describe('DashboardPage', () => {
  beforeEach(() => {
    mockDAGList([]);
    mockGettingStarted({ status: 'hidden' });
    mockScheduler(true);
    vi.mocked(useCanAccessSystemStatus).mockReturnValue(true);
  });

  afterEach(() => {
    vi.clearAllMocks();
    serviceDAGs.current = [];
    serviceDAGs.error = null;
  });

  it('shows what needs attention with the failing step', () => {
    mockActivity({ activity: busyActivity });

    renderPage();

    const attention = screen.getByRole('region', { name: /Needs attention/ });
    const items = within(attention).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('billing');
    expect(items[0]).toHaveTextContent('reconcile: exit status 3');
    expect(items[1]).toHaveTextContent('approve');
    expect(items[1]).toHaveTextContent('Waiting for input');
    expect(
      within(items[1]!).getByRole('link', { name: /Review/ })
    ).toHaveAttribute(
      'href',
      '/dags/approve?remoteNode=local&run=a-1&dock=actions'
    );
  });

  // The todo reads top down: the failure that finished most recently first,
  // then the wait that has held out longest, whatever order the model listed
  // them in.
  it('orders the todo by urgency', () => {
    const olderFailure = {
      name: 'ingest',
      dagRunId: 'ingest-2',
      status: Status.Failed,
      startedAt: NOW - 7200,
      finishedAt: NOW - 7000,
      failedStep: 'load',
      error: 'exit status 1',
    };
    mockActivity({
      activity: makeActivity({
        runs: [...reportRuns, billingFailure, olderFailure],
        attention: [olderFailure, { ...billingFailure, finishedAt: NOW - 300 }],
        active: [
          {
            name: 'sign',
            dagRunId: 's-1',
            status: Status.Waiting,
            startedAt: NOW - 3600,
          },
          {
            name: 'approve',
            dagRunId: 'a-1',
            status: Status.Waiting,
            startedAt: NOW - 120,
          },
        ],
      }),
    });

    renderPage();

    const attention = screen.getByRole('region', { name: /Needs attention/ });
    const items = within(attention).getAllByRole('listitem');
    expect(
      items.map((item) => within(item).getAllByRole('link')[0]!.textContent)
    ).toEqual(['billing', 'ingest', 'sign', 'approve']);
    // The failure shows when it finished, not when it started.
    expect(within(items[0]!).getByText('5m')).toBeVisible();
  });

  // A slow run sorts by how long it has held out: the oldest start first,
  // whatever order the model listed the runs in.
  it('orders slow runs by how long they have held out', () => {
    // Running status text animates and reads the reduced-motion preference.
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    );
    const usual = ['backfill', 'export'].flatMap((name) =>
      [1, 2, 3].map((index) => ({
        name,
        dagRunId: `${name}-${index}`,
        status: Status.Success,
        startedAt: NOW - 2000 - index * 120,
        finishedAt: NOW - 1940 - index * 120,
      }))
    );
    mockActivity({
      activity: makeActivity({
        runs: usual,
        active: [
          {
            name: 'export',
            dagRunId: 'export-run',
            status: Status.Running,
            startedAt: NOW - 300,
          },
          {
            name: 'backfill',
            dagRunId: 'backfill-run',
            status: Status.Running,
            startedAt: NOW - 1000,
          },
        ],
      }),
    });

    renderPage();

    const attention = screen.getByRole('region', { name: /Needs attention/ });
    const items = within(attention).getAllByRole('listitem');
    expect(
      items.map((item) => within(item).getAllByRole('link')[0]!.textContent)
    ).toEqual(['backfill', 'export']);
  });

  // A failure sorts by when it finished and a wait by when it paused for
  // input — never by when the run started — and entries without those times
  // stay last, saying when they started instead of a wait they did not
  // measure.
  it('sorts the todo by real times and keeps missing times last', () => {
    const failedLast = {
      name: 'archiver',
      dagRunId: 'archiver-1',
      status: Status.Failed,
      startedAt: NOW - 900,
      failedStep: 'load',
      error: 'exit status 1',
    };
    const failedSkewed = {
      name: 'trimmer',
      dagRunId: 'trimmer-1',
      status: Status.Failed,
      startedAt: NOW - 500,
      finishedAt: NOW - 900,
      failedStep: 'load',
      error: 'exit status 2',
    };
    mockActivity({
      activity: makeActivity({
        attention: [
          failedLast,
          failedSkewed,
          {
            name: 'export',
            dagRunId: 'export-1',
            status: Status.Failed,
            startedAt: NOW - 900,
            finishedAt: NOW - 600,
          },
          {
            name: 'load',
            dagRunId: 'load-1',
            status: Status.Failed,
            startedAt: NOW - 3600,
            finishedAt: NOW - 120,
          },
        ],
        active: [
          // Paused most recently, so it comes after the run that paused
          // long ago — by run start alone it would come first.
          {
            name: 'approve',
            dagRunId: 'a-1',
            status: Status.Waiting,
            startedAt: NOW - 600,
            finishedAt: NOW - 100,
          },
          {
            name: 'sign',
            dagRunId: 's-1',
            status: Status.Waiting,
            startedAt: NOW - 3600,
            finishedAt: NOW - 2400,
          },
          {
            name: 'review',
            dagRunId: 'r-1',
            status: Status.Waiting,
            startedAt: NOW - 3600,
          },
        ],
      }),
    });

    renderPage();

    const attention = screen.getByRole('region', { name: /Needs attention/ });
    const items = within(attention).getAllByRole('listitem');
    expect(
      items.map((item) => within(item).getAllByRole('link')[0]!.textContent)
    ).toEqual([
      'load',
      'export',
      'archiver',
      'trimmer',
      'sign',
      'approve',
      'review',
    ]);
    // The run with no pause time tells when it started instead.
    expect(within(items[6]!).getByText('Started')).toBeVisible();
    for (const item of items.slice(0, 6)) {
      expect(within(item).queryByText('Started')).not.toBeInTheDocument();
    }
  });

  // The Overview mounts a peek host above the dashboard. Review opens the
  // full page, where a waiting run can be acted on.
  it('shows the runs and workflows of the panels in the peek', () => {
    mockActivity({ activity: busyActivity });
    const peek = { open: vi.fn(), isOpen: false };

    render(pageTree(), {
      wrapper: ({ children }) => (
        <PeekContext.Provider value={peek}>{children}</PeekContext.Provider>
      ),
    });

    const attention = screen.getByRole('region', { name: /Needs attention/ });
    fireEvent.click(within(attention).getByRole('link', { name: 'billing' }));
    expect(peek.open).toHaveBeenCalledWith({
      dag: 'billing',
      run: 'billing-9',
    });
    fireEvent.click(within(attention).getByRole('link', { name: /Review/ }));
    expect(peek.open).not.toHaveBeenCalledWith({ dag: 'approve', run: 'a-1' });
    fireEvent.click(screen.getByRole('link', { name: 'nightly' }));
    expect(peek.open).toHaveBeenCalledWith({ dag: 'nightly' });
  });

  it('uses the same running icon in the counts and the active list', () => {
    const run = { ...backfillRun, startedAt: NOW - 60 };
    mockActivity({ activity: makeActivity({ runs: [run], active: [run] }) });
    renderPage();

    const counts = within(screen.getByTestId('activity-counts'));
    const running = counts.getByRole('link', { name: /^1\s*running$/ });
    expect(running.querySelector('svg')).toHaveClass('animate-spin');
    const badge = screen
      .getByRole('status', { name: 'Running' })
      .closest('[data-slot="badge"]');
    expect(badge?.querySelector('svg')).toHaveClass('animate-spin');
  });

  it('counts the runs and links each status to the window’s runs', () => {
    mockActivity({ activity: busyActivity });

    renderPage();

    const failed = screen.getByRole('link', { name: /^1\s*failed$/ });
    const url = new URL(failed.getAttribute('href')!, 'http://localhost');
    expect(url.pathname).toBe('/dag-runs');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      status: String(Status.Failed),
      dateMode: 'custom',
      fromDate: String(FROM),
      toDate: String(NOW + 600),
    });
    expect(screen.getByRole('link', { name: /^4\s*runs$/ })).toBeVisible();
  });

  // Scheduled runs are not in the window, so their stat jumps to the list
  // below instead of the runs of the window.
  it('counts the upcoming runs in the stats row', () => {
    mockActivity({ activity: busyActivity });

    renderPage();

    expect(
      new URL(
        screen
          .getByRole('link', { name: /^1\s*upcoming$/ })
          .getAttribute('href')!,
        'http://localhost'
      ).hash
    ).toBe('#up-next');
  });

  // The router scrolls to a hash only inside a data router, so the stat
  // brings the panel into view itself.
  it('jumps to the up-next panel from the upcoming stat', () => {
    mockActivity({ activity: busyActivity });
    const scrollIntoView = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;

    try {
      renderPage();
      fireEvent.click(screen.getByRole('link', { name: /^1\s*upcoming$/ }));
      expect(scrollIntoView).toHaveBeenCalled();
      expect(document.getElementById('up-next')).toBeVisible();
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  // A picked day has no "next" runs, so the stat belongs to the live view
  // only.
  it('drops the upcoming stat when a day is picked', () => {
    mockActivity({ activity: busyActivity });

    renderPage();
    expect(screen.getByRole('link', { name: /^1\s*upcoming$/ })).toBeVisible();
    fireEvent.change(screen.getByLabelText('Date'), {
      target: { value: new Date(NOW * 1000).toISOString().slice(0, 10) },
    });

    expect(
      screen.queryByRole('link', { name: /upcoming/ })
    ).not.toBeInTheDocument();
  });

  // With older runs left to load, the counts cover only the loaded ones.
  it('labels the counts as the latest runs and loads older ones', () => {
    const loadMore = vi.fn().mockResolvedValue(undefined);
    mockActivity({ activity: busyActivity, hasMore: true, loadMore });

    renderPage();

    expect(
      screen.getByRole('link', { name: /^4\s*latest runs$/ })
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(loadMore).toHaveBeenCalled();
  });

  it('returns to live from loaded older runs', () => {
    const resume = vi.fn();
    mockActivity({ activity: busyActivity, paused: true, resume });

    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Back to live' }));

    expect(resume).toHaveBeenCalled();
  });

  it('warns when a stopped scheduler holds back scheduled runs', () => {
    mockScheduler(false);
    mockActivity({ activity: busyActivity });

    renderPage();

    const attention = screen.getByRole('region', { name: /Needs attention/ });
    expect(
      within(attention).getByText(/The scheduler is not running/)
    ).toBeVisible();
    expect(
      within(attention).getByRole('link', { name: /System Status/ })
    ).toHaveAttribute('href', '/system-status');
  });

  // Nothing has run yet precisely because the scheduler is down, so the
  // warning must not give way to the empty state.
  // Seconds of a run hours away only make the line flicker and grow.
  it('counts down to a far-off run to the minute', () => {
    mockActivity({
      activity: makeActivity({
        runs: reportRuns,
        upcoming: [
          {
            name: 'nightly',
            fileName: 'nightly',
            nextRun: NOW + 6 * 3600 + 53 * 60 + 30,
          },
        ],
      }),
    });

    renderPage();

    const item = screen.getByRole('link', { name: 'nightly' }).closest('li');
    expect(item).toHaveTextContent(/6h 5\dm$/);
  });

  it('warns about a stopped scheduler before any run exists', () => {
    mockScheduler(false);
    mockActivity({
      activity: makeActivity({
        upcoming: [
          { name: 'nightly', fileName: 'nightly', nextRun: NOW + 3600 },
        ],
      }),
    });

    renderPage();

    const attention = screen.getByRole('region', { name: /Needs attention/ });
    expect(
      within(attention).getByText(/The scheduler is not running/)
    ).toBeVisible();
    expect(screen.getByText('No runs in the last 24 hours')).toBeVisible();
    expect(screen.getByRole('link', { name: 'nightly' })).toBeVisible();
  });

  // A status region mounted before the warning appears is what makes a
  // screen reader announce it.
  it('announces the stopped-scheduler warning when it appears', () => {
    mockActivity({ activity: busyActivity });
    const { rerender } = renderPage();
    const regions = screen.getAllByRole('status');

    mockScheduler(false);
    rerender(pageTree());

    expect(
      regions.some((region) =>
        /The scheduler is not running/.test(region.textContent ?? '')
      )
    ).toBe(true);
  });

  it('says why the runs of a queue cannot start', () => {
    mockActivity({
      activity: makeActivity({
        runs: reportRuns,
        queues: [
          {
            name: 'gpu',
            running: 0,
            maxConcurrency: 2,
            queued: 3,
            nextQueuedAt: NOW - 600,
            blockedReason: DAGRunActivityQueueBlockedReason.noMatchingWorker,
          },
        ],
      }),
    });

    renderPage();

    const attention = screen.getByRole('region', { name: /Needs attention/ });
    expect(
      within(attention).getByText(
        'Queued runs in gpu cannot start: no healthy worker matches their selector.'
      )
    ).toBeVisible();
    expect(
      within(attention).getByRole('link', { name: /Open/ })
    ).toHaveAttribute('href', '/queues/gpu');
    expect(screen.getByRole('list', { name: 'Queues' })).toHaveTextContent(
      'no matching worker'
    );
  });

  // Nothing may have run yet because the disk is full, so the warning must
  // not give way to the empty state.
  it('warns of a nearly full data disk', () => {
    mockActivity({ activity: makeActivity({ diskUsedPercent: 93 }) });

    renderPage();

    const attention = screen.getByRole('region', { name: /Needs attention/ });
    expect(
      within(attention).getByText(
        'The data disk is 93% full. Runs fail once it fills up.'
      )
    ).toBeVisible();
    expect(
      within(attention).getByRole('link', { name: /System Status/ })
    ).toHaveAttribute('href', '/system-status');
  });

  // A fixed window shows only lanes, so what the live panels list must not
  // keep it out of its empty state.
  it('says a picked day has no runs despite live-only data', () => {
    mockDAGList(['report']);
    mockActivity({
      activity: makeActivity({
        upcoming: [
          { name: 'nightly', fileName: 'nightly', nextRun: NOW + 3600 },
        ],
        queues: [{ name: 'default', running: 0, queued: 2 }],
        diskUsedPercent: 93,
      }),
    });

    renderPage();
    fireEvent.change(screen.getByLabelText('Date'), {
      target: { value: '2026-03-01' },
    });

    expect(
      screen.getByRole('heading', { name: 'No runs in this range' })
    ).toBeVisible();
  });

  it('links to System Status only for those who may open it', () => {
    vi.mocked(useCanAccessSystemStatus).mockReturnValue(false);
    mockScheduler(false);
    mockActivity({ activity: busyActivity });

    renderPage();

    const attention = screen.getByRole('region', { name: /Needs attention/ });
    expect(
      within(attention).getByText(/The scheduler is not running/)
    ).toBeVisible();
    expect(
      within(attention).queryByRole('link', { name: /System Status/ })
    ).not.toBeInTheDocument();
  });

  it('summarizes each queue instead of listing its queued runs', () => {
    // Running status text animates and reads the reduced-motion preference.
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    );
    mockActivity({
      activity: makeActivity({
        runs: reportRuns,
        active: [
          {
            name: 'etl',
            dagRunId: 'etl-1',
            status: Status.Queued,
            queue: 'default',
          },
          {
            name: 'train',
            dagRunId: 'train-1',
            status: Status.Running,
            startedAt: NOW - 60,
          },
        ],
        queues: [
          {
            name: 'default',
            running: 1,
            maxConcurrency: 1,
            queued: 20,
            nextQueuedAt: NOW - 600,
          },
        ],
      }),
    });

    renderPage();

    const queues = screen.getByRole('list', { name: 'Queues' });
    expect(queues).toHaveTextContent('1 of 1 running');
    expect(queues).toHaveTextContent('20 queued');
    expect(queues).toHaveTextContent(/next waiting 10m/);
    expect(
      within(queues).getByRole('link', { name: 'default' })
    ).toHaveAttribute('href', '/queues/default');
    expect(screen.getByRole('link', { name: 'train' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'etl' })).not.toBeInTheDocument();
  });

  it('locates active runs by ID or queue without hiding independent queues', async () => {
    const active = [
      { name: 'sync', dagRunId: 'unknown', status: Status.Queued },
      {
        name: 'sync',
        dagRunId: 'first',
        status: Status.Queued,
        startedAt: NOW - 360,
        queue: 'slow group',
      },
      {
        name: 'verify',
        dagRunId: 'second',
        status: Status.Queued,
        startedAt: NOW - 30,
      },
    ];
    mockActivity({
      activity: makeActivity({
        runs: reportRuns,
        active,
        queues: [
          {
            name: 'gpu',
            running: 0,
            queued: 1,
            maxConcurrency: 2,
            nextQueuedAt: NOW - 600,
          },
        ],
      }),
    });
    renderPage();
    const panel = within(screen.getByTestId('activity-in-progress'));
    const rows = () => panel.getAllByTestId('live-run-row');
    expect(rows()[0]).toHaveTextContent('first');
    expect(rows()[2]).toHaveTextContent('Queue time unknown');
    await chooseOption(panel.getByTestId('live-run-order'), 'Newest first');
    expect(rows()[0]).toHaveTextContent('second');
    expect(rows()[2]).toHaveTextContent('unknown');
    const search = panel.getByTestId('live-run-search');
    fireEvent.change(search, { target: { value: 'SLOW group' } });
    expect(rows()).toHaveLength(1);
    expect(panel.getByRole('link', { name: 'slow group' })).toHaveAttribute(
      'href',
      '/queues/slow%20group'
    );
    fireEvent.change(search, { target: { value: 'FIRST' } });
    expect(rows()[0]).toHaveTextContent('first');
    fireEvent.change(search, { target: { value: 'missing' } });
    expect(panel.queryByTestId('live-run-row')).toBeNull();
    expect(panel.getByText('Long queue wait')).toBeVisible();
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(rows()).toHaveLength(3);
    expect(active[0]!.dagRunId).toBe('unknown');
  });

  it('relates status counts to loaded runs only, excluding upcoming starts', () => {
    mockActivity({ activity: busyActivity, hasMore: true });
    renderPage();
    const metrics = within(screen.getByTestId('activity-counts'));
    expect(metrics.getByRole('link', { name: /^1\s*failed$/ })).toHaveAttribute(
      'title',
      '25% of loaded runs'
    );
    expect(
      metrics.getByRole('link', { name: /^1\s*upcoming$/ })
    ).not.toHaveAttribute('title');
  });

  it('marks a running count that is a lower bound', () => {
    mockActivity({
      activity: makeActivity({
        runs: reportRuns,
        queues: [
          {
            name: 'default',
            running: 200,
            runningCapped: true,
            maxConcurrency: 500,
            queued: 0,
          },
        ],
      }),
    });

    renderPage();

    const queues = screen.getByRole('list', { name: 'Queues' });
    expect(queues).toHaveTextContent('200+ of 500 running');
  });

  // A shared queue is named after neither workflow in it.
  it('keeps a shared queue holding a filtered workflow', () => {
    mockActivity({
      activity: makeActivity({
        runs: reportRuns,
        active: [
          {
            name: 'etl',
            dagRunId: 'etl-1',
            status: Status.Queued,
            queue: 'default',
          },
        ],
        queues: [
          { name: 'default', running: 1, maxConcurrency: 1, queued: 3 },
          { name: 'report', running: 1, maxConcurrency: 1, queued: 0 },
        ],
      }),
    });

    renderPage();
    fireEvent.change(screen.getByLabelText('Filter workflows'), {
      target: { value: 'etl' },
    });

    const queues = screen.getByRole('list', { name: 'Queues' });
    expect(within(queues).getByRole('link', { name: 'default' })).toBeVisible();
    expect(
      within(queues).queryByRole('link', { name: 'report' })
    ).not.toBeInTheDocument();
  });

  // The lists leave out the runs of service DAGs, so a crashing one must not
  // leave the page saying that all is clear.
  it('lists a service DAG that keeps failing', () => {
    serviceDAGs.current = [
      {
        fileName: 'worker',
        name: 'worker',
        restartPolicy: RestartPolicy.always,
        restartWaitSec: 5,
        queue: 'worker',
        state: ServiceDAGState.failing,
        suspended: false,
        consecutiveFailures: 3,
        latestRun: {
          dagRunId: 'w-3',
          status: Status.Failed,
          error: 'serve: exit status 3',
        },
      },
    ];
    mockActivity({ activity: makeActivity({ runs: reportRuns }) });

    renderPage();

    expect(screen.queryByText(/All clear/)).toBeNull();
    const attention = screen.getByRole('region', { name: /Needs attention/ });
    const item = within(attention).getByRole('listitem');
    expect(item).toHaveTextContent('worker');
    expect(item).toHaveTextContent('3 failures in a row: serve: exit status 3');
  });

  // The panel leaves out the runs of service DAGs, so it must not say that
  // nothing runs while one does.
  it('says when only service DAGs are running', () => {
    serviceDAGs.current = [
      {
        fileName: 'worker',
        name: 'worker',
        restartPolicy: RestartPolicy.always,
        restartWaitSec: 5,
        queue: 'worker',
        state: ServiceDAGState.running,
        suspended: false,
        consecutiveFailures: 0,
        latestRun: { dagRunId: 'w-1', status: Status.Running },
      },
    ];
    mockActivity({ activity: makeActivity({ runs: reportRuns }) });

    renderPage();

    expect(screen.queryByText('Nothing is running.')).toBeNull();
    expect(screen.getByText('Only service DAGs are running.')).toBeVisible();
  });

  it('says all is clear when nothing needs attention', () => {
    mockActivity({ activity: makeActivity({ runs: reportRuns }) });

    renderPage();

    expect(screen.getByText(/All clear/)).toBeVisible();
  });

  it('filters only attention runs and keeps system alerts and timeline visible', () => {
    mockActivity({ activity: busyActivity });
    mockScheduler(false);
    renderPage();
    const attention = within(
      screen.getByRole('region', { name: /Needs attention/ })
    );
    const waiting = attention.getByRole('button', { name: 'Waiting 1' });
    fireEvent.click(waiting);
    expect(waiting).toHaveAttribute('aria-pressed', 'true');
    expect(attention.getByText(/The scheduler is not running/)).toBeVisible();
    expect(attention.getByRole('link', { name: 'approve' })).toBeVisible();
    expect(attention.queryByText('billing')).toBeNull();
    expect(
      screen.getByRole('list', { name: 'Runs by workflow' })
    ).toHaveTextContent('billing');
    fireEvent.click(attention.getByRole('button', { name: 'All 2' }));
    expect(attention.getByText('billing')).toBeVisible();
  });

  it('finds an alert by failed step or run ID and keeps system alerts pinned', () => {
    mockActivity({ activity: busyActivity });
    mockScheduler(false);
    renderPage();
    const panel = within(screen.getByTestId('activity-attention'));
    const search = panel.getByRole('searchbox', {
      name: 'Run ID or failed step',
    });
    fireEvent.change(search, { target: { value: ' RECONCILE ' } });
    expect(panel.getByText('billing-9')).toBeVisible();
    expect(panel.queryByText('approve')).toBeNull();
    fireEvent.change(search, { target: { value: 'a-1' } });
    expect(panel.getByText('approve')).toBeVisible();
    expect(panel.queryByText('billing')).toBeNull();
    fireEvent.change(search, { target: { value: 'missing' } });
    expect(panel.getByText('No matching runs loaded')).toBeVisible();
    expect(panel.getByText(/The scheduler is not running/)).toBeVisible();
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(search).toHaveValue('');
    expect(panel.getAllByRole('listitem')).toHaveLength(3);
  });

  it('opens the failed step log and review in their original runs', () => {
    mockActivity({ activity: busyActivity });
    render(pageTree({}, 'operations'));
    const panel = within(screen.getByTestId('activity-attention'));
    const log = panel.getByRole('link', { name: 'Step log' });
    const review = panel.getByRole('link', { name: /Review/ });
    const url = new URL(log.getAttribute('href')!, 'http://localhost');
    expect(url.pathname).toBe('/dags/billing');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      remoteNode: 'local',
      workspace: 'operations',
      run: 'billing-9',
      step: 'reconcile',
      dock: 'log',
    });
    expect(review.getAttribute('href')).toContain('run=a-1&dock=actions');
  });

  it('sorts attention by the event time, with missing times always last', async () => {
    mockActivity({
      activity: makeActivity({
        attention: [{ ...billingFailure, finishedAt: NOW - 30 }],
        active: [
          ...busyActivity.active,
          {
            name: 'check',
            dagRunId: 'check-2',
            status: Status.Waiting,
            finishedAt: NOW - 60,
          },
        ],
      }),
    });
    renderPage();
    const panel = within(screen.getByTestId('activity-attention'));
    const order = panel.getByRole('combobox', {
      name: 'Sort runs needing attention',
    });
    const names = () =>
      panel
        .getAllByRole('listitem')
        .map((item) => within(item).getAllByRole('link')[0]!.textContent);
    await chooseOption(order, 'Oldest first');
    expect(names()).toEqual(['check', 'billing', 'approve']);
    await chooseOption(order, 'Newest first');
    expect(names()).toEqual(['billing', 'check', 'approve']);
  });

  it('clears a workflow search on Escape or click and restores the status legend', () => {
    mockActivity({ activity: busyActivity });
    renderPage();
    const search = screen.getByLabelText('Filter workflows');
    const legend = screen.getByRole('group', { name: 'Run status legend' });
    expect(legend).toHaveTextContent('Failed');
    fireEvent.change(search, { target: { value: 'rep' } });
    expect(legend).not.toHaveTextContent('Failed');
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(search).toHaveValue('');
    expect(legend).toHaveTextContent('Failed');
    fireEvent.change(search, { target: { value: 'billing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Clear search (Esc)' }));
    expect(search).toHaveValue('');
    expect(search).toHaveFocus();
  });

  it('filters workflows by name', () => {
    mockActivity({ activity: busyActivity });

    renderPage();
    fireEvent.change(screen.getByLabelText('Filter workflows'), {
      target: { value: 'rep' },
    });

    const lanes = within(
      screen.getByRole('list', { name: 'Runs by workflow' })
    );
    expect(lanes.getAllByRole('listitem')).toHaveLength(1);
    expect(lanes.getByText('report')).toBeVisible();
  });

  it('shows a run still going from before the window', () => {
    mockActivity({ activity: makeActivity({ active: [backfillRun] }) });

    renderPage();

    const lanes = within(
      screen.getByRole('list', { name: 'Runs by workflow' })
    );
    expect(lanes.getByText('backfill')).toBeVisible();
  });

  it('filters to a run still going from before the window', () => {
    mockActivity({
      activity: { ...busyActivity, active: [backfillRun] },
    });

    renderPage();
    fireEvent.change(screen.getByLabelText('Filter workflows'), {
      target: { value: 'back' },
    });

    const lanes = within(
      screen.getByRole('list', { name: 'Runs by workflow' })
    );
    expect(lanes.getAllByRole('listitem')).toHaveLength(1);
    expect(lanes.getByText('backfill')).toBeVisible();
  });

  // A picked day is that calendar day in the server's time zone, whatever the
  // browser's. A server behind UTC catches a browser that converts the day
  // instead of reading it in the server's zone.
  it('shows a picked day in the server time zone, crossed by a run still going', () => {
    const offset = -5 * 3600;
    const dayFrom = Date.UTC(2026, 2, 1) / 1000 - offset;
    const dayTo = dayFrom + 24 * 3600 - 1;
    mockDAGList(['backfill']);
    mockActivity({
      activity: makeActivity({
        from: dayFrom,
        to: dayTo,
        active: [{ ...backfillRun, startedAt: dayFrom - 3600 }],
      }),
    });

    renderPage({ tzOffsetInSec: offset });
    fireEvent.change(screen.getByLabelText('Date'), {
      target: { value: '2026-03-01' },
    });

    expect(useActivityMock.mock.lastCall?.[0]).toEqual({
      kind: 'fixed',
      from: dayFrom,
      to: dayTo,
    });
    const lanes = within(
      screen.getByRole('list', { name: 'Runs by workflow' })
    );
    expect(lanes.getByText('backfill')).toBeVisible();
  });

  it('invites creating the first workflow when no workflows exist', () => {
    mockActivity({ activity: makeActivity() });

    renderPage();

    expect(screen.getByText('Create your first workflow')).toBeVisible();
    // All workspaces, the default selection, still allows creating one.
    expect(
      screen.getByRole('button', { name: 'Create new DAG' })
    ).toBeVisible();
  });

  it('points at the Workflows page when workflows exist but nothing ran', () => {
    mockDAGList(['etl', 'backup']);
    mockActivity({ activity: makeActivity() });

    renderPage();

    expect(screen.getByText('No runs in the last 24 hours')).toBeVisible();
    expect(screen.getByText(/Start a workflow from the/)).toBeVisible();
    expect(
      screen.queryByText('Create your first workflow')
    ).not.toBeInTheDocument();
  });

  // The page leaves out the runs of service DAGs, so it must not say that
  // nothing ran while the service DAGs cannot be read.
  it('keeps the page when the service DAGs cannot be read', () => {
    serviceDAGs.error = { code: 'internal_error', message: 'store is down' };
    mockDAGList(['etl', 'backup']);
    mockActivity({ activity: makeActivity() });

    renderPage();

    expect(screen.getByRole('alert')).toHaveTextContent('store is down');
    expect(
      screen.queryByText(/Start a workflow from the/)
    ).not.toBeInTheDocument();
  });

  it('suggests the example workflows when only seeded examples exist', () => {
    mockDAGList(['example-01-basic-sequential']);
    mockActivity({ activity: makeActivity() });

    renderPage();

    expect(screen.getByText(/Run one of the example workflows/)).toBeVisible();
  });

  it('shows the checklist instead of the empty panels', () => {
    mockGettingStarted(checklist);
    mockActivity({ activity: makeActivity() });

    renderPage();

    expect(
      screen.getByRole('region', { name: 'Getting started' })
    ).toBeVisible();
    expect(screen.getByText('No runs in the last 24 hours')).toBeVisible();
    expect(
      screen.queryByText('Create your first workflow')
    ).not.toBeInTheDocument();
  });

  // A checklist that came in after the runs would push them down, and
  // panels that it then replaces would flash on a new install.
  it('shows the runs only once the checklist is in', () => {
    mockGettingStarted({ status: 'pending' });
    mockDAGList(['example-01-basic-sequential']);
    mockActivity({ activity: makeActivity() });

    renderPage();

    expect(screen.getByRole('status', { name: 'Loading...' })).toBeVisible();
    expect(
      screen.queryByText('No runs in the last 24 hours')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Run one of the example workflows/)
    ).not.toBeInTheDocument();
  });

  it('puts the checklist above the lanes', () => {
    mockGettingStarted(checklist);
    mockActivity({ activity: busyActivity });

    renderPage();

    const lanes = screen.getByRole('list', { name: 'Runs by workflow' });
    expect(
      screen
        .getByRole('region', { name: 'Getting started' })
        .compareDocumentPosition(lanes) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  // Narrow screens stack the panels in DOM order, so the first screen reads
  // from the todo down to the history, with the services last.
  it('orders the first screen from the todo down to the timeline', () => {
    serviceDAGs.current = [
      {
        fileName: 'worker',
        name: 'worker',
        restartPolicy: RestartPolicy.always,
        restartWaitSec: 5,
        queue: 'worker',
        state: ServiceDAGState.running,
        suspended: false,
        consecutiveFailures: 0,
        latestRun: { dagRunId: 'w-1', status: Status.Running },
      },
    ];
    mockActivity({ activity: busyActivity });

    renderPage();

    const counts = screen.getByRole('link', { name: /^4\s*runs$/ });
    const attention = screen.getByRole('region', { name: /Needs attention/ });
    const upNext = screen.getByRole('heading', { name: 'Up next' });
    const inProgress = screen.getByRole('heading', { name: /In progress/ });
    const timeline = screen.getByRole('heading', { name: 'Runs over time' });
    const services = screen.getByRole('region', { name: 'Service DAGs' });
    expect(
      counts.compareDocumentPosition(attention) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      attention.compareDocumentPosition(upNext) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      upNext.compareDocumentPosition(inProgress) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      inProgress.compareDocumentPosition(timeline) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      timeline.compareDocumentPosition(services) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('explains when the node cannot serve activity', () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    mockActivity({ unavailable: true, refresh });

    renderPage();

    expect(
      screen.getByText('Activity is not available from this node')
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refresh).toHaveBeenCalled();
  });
});
