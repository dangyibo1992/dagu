// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { chooseOption } from '@/test/chooseOption';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  QueueType,
  RestartPolicy,
  ServiceDAGState,
  type components,
} from '@/api/v1/schema';
import { AppBarContext } from '@/contexts/AppBarContext';
import { UserPreferencesProvider } from '@/contexts/UserPreference';
import { I18nProvider } from '@/i18n/I18nProvider';
import { loadStaticMessages, translateStatic } from '@/i18n/translateStatic';
import Queues from '..';

function queue(name: string): components['schemas']['Queue'] {
  return {
    name,
    type: QueueType.dag_based,
    maxConcurrency: 1,
    runningCount: 1,
    queuedCount: 0,
    running: [],
  };
}

const worker: components['schemas']['ServiceDAG'] = {
  fileName: 'worker',
  name: 'worker',
  restartPolicy: RestartPolicy.always,
  restartWaitSec: 5,
  queue: 'worker',
  state: ServiceDAGState.restarting,
  suspended: false,
  consecutiveFailures: 0,
};

const board = vi.hoisted(() => ({
  paused: false,
  queues: [] as components['schemas']['Queue'][],
}));
vi.mock('@/hooks/useSchedulerPause', () => ({
  useSchedulerPause: () => ({ paused: board.paused }),
}));
vi.mock('@/hooks/api', () => ({
  useQuery: () => ({
    data: {
      queues: board.queues,
      summary: {
        totalQueues: 1,
        totalRunning: 0,
        totalQueued: 0,
        totalCapacity: 1,
        utilizationPercentage: 0,
      },
    },
    error: null,
    isLoading: false,
    mutate: vi.fn(),
  }),
}));

vi.mock('@/hooks/useQueuesListSSE', () => ({
  useQueuesListSSE: () => ({}),
}));

vi.mock('@/hooks/useSSECacheSync', () => ({
  sseFallbackOptions: () => ({}),
  useSSECacheSync: vi.fn(),
}));

// The page reloads its filters whenever the search state changes identity.
const searchState = vi.hoisted(() => ({
  readState: () => undefined,
  writeState: () => {},
}));

vi.mock('@/contexts/SearchStateContext', () => ({
  useSearchState: () => searchState,
}));

const serviceDAGs = vi.hoisted(() => ({ current: [] as unknown[] }));

vi.mock('@/features/service-dags/hooks/useServiceDAGs', () => ({
  useServiceDAGs: () => ({ serviceDAGs: serviceDAGs.current, error: null }),
}));

function renderPage(): void {
  render(
    <UserPreferencesProvider>
      <I18nProvider>
        <MemoryRouter>
          <AppBarContext.Provider
            value={{ selectedRemoteNode: 'local', setTitle: vi.fn() } as never}
          >
            <Queues />
          </AppBarContext.Provider>
        </MemoryRouter>
      </I18nProvider>
    </UserPreferencesProvider>
  );
}

describe('Queues', () => {
  beforeEach(() => {
    board.queues = [queue('batch')];
    board.paused = false;
    serviceDAGs.current = [];
  });

  it('counts full queues by shared capacity without treating hidden runs as visible', () => {
    board.queues = [
      {
        ...queue('shared'),
        type: QueueType.global,
        runningCount: 0,
        hiddenRunningCount: 1,
        hiddenQueuedCount: 3,
      },
      { ...queue('unlimited'), maxConcurrency: undefined },
      {
        ...queue('build'),
        maxConcurrency: 2,
        queuedCount: 500,
        queuedCountCapped: true,
      },
    ];
    renderPage();
    expect(screen.getByTestId('queue-activity-full')).toHaveTextContent('1');
    expect(screen.getByTestId('queue-activity-running')).toHaveTextContent('2');
    expect(screen.getByTestId('queue-activity-queued')).toHaveTextContent('1');
    fireEvent.click(screen.getByRole('button', { name: 'At capacity' }));
    expect(screen.getByRole('link')).toHaveTextContent('shared');
    expect(screen.getByRole('link')).toHaveTextContent('At capacity');
    expect(screen.getByRole('link')).toHaveTextContent(
      'Runs in other projects: 4'
    );
    fireEvent.click(screen.getByRole('button', { name: 'With queued runs' }));
    expect(screen.getByRole('link')).toHaveTextContent('build');
    expect(screen.getByRole('link')).toHaveTextContent('500+');
    expect(screen.getByRole('link')).toHaveTextContent('Free slots1');
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'unlimited' },
    });
    expect(screen.getByTestId('queue-activity-full')).toHaveTextContent('0');
    expect(screen.getByText('No matching queues')).toBeVisible();
  });

  it('sorts by backlog and shared utilization, keeping unknown limits last', async () => {
    board.queues = [
      { ...queue('zulu'), maxConcurrency: 2, hiddenRunningCount: 1 },
      { ...queue('alpha'), maxConcurrency: undefined },
      { ...queue('beta'), maxConcurrency: 3, queuedCount: 5 },
    ];
    renderPage();
    const names = () =>
      screen
        .getAllByRole('link')
        .map((card) => card.querySelector('h3')?.textContent);
    expect(names()).toEqual(['alpha', 'beta', 'zulu']);
    expect(screen.getByText('Capacity unknown')).toBeVisible();
    const order = screen.getByRole('combobox', { name: 'Sort queues' });
    await chooseOption(order, 'Most queued first');
    expect(names()).toEqual(['beta', 'alpha', 'zulu']);
    await chooseOption(order, 'Highest utilization first');
    expect(names()).toEqual(['zulu', 'beta', 'alpha']);
    expect(board.queues[0]?.name).toBe('zulu');
  });

  it('keeps the last available slot distinct from a full queue', () => {
    board.queues = [
      { ...queue('batch'), runningCount: 999, maxConcurrency: 1000 },
    ];
    renderPage();
    expect(screen.getByRole('link')).toHaveTextContent('999/1000 in use · 99%');
    expect(screen.getByTestId('queue-activity-full')).toHaveTextContent('0');
    expect(screen.getByRole('link')).toHaveTextContent('Free slots1');
  });

  it('shows scheduler pause without presenting per-queue actions', () => {
    board.paused = true;
    renderPage();
    expect(screen.getByText(/Scheduling is paused/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
  });

  it('combines activity and search without adding idle service queues back', () => {
    serviceDAGs.current = [worker];
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Running' }));
    expect(screen.getByText('1 of 2 queues')).toBeVisible();
    const search = screen.getByRole('textbox', { name: 'Search queues...' });
    fireEvent.change(search, { target: { value: 'worker' } });
    expect(screen.getByText('No matching queues')).toBeVisible();
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(screen.getByRole('link', { name: /batch/ })).toBeVisible();
    expect(screen.queryByRole('link', { name: /worker/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'With queued runs' }));
    expect(screen.getByText('No matching queues')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Clear all filters' }));
    expect(screen.getByText('2 queues')).toBeVisible();
  });

  it.each([
    ['zh-CN', '无法启动'],
    ['fr', 'Démarrage impossible'],
    ['ja', '開始できません'],
    ['de', 'Start nicht möglich'],
  ] as const)(
    'localizes the queue reason and count in %s',
    async (locale, label) => {
      await loadStaticMessages(locale);
      expect(translateStatic(locale, 'Cannot start')).toBe(label);
      for (const key of [
        'At capacity',
        'Free slots',
        'Most queued first',
        'Highest utilization first',
      ]) {
        expect(translateStatic(locale, key)).not.toBe(key);
      }
      const loaded = translateStatic(locale, '{count} loaded', { count: 17 });
      expect(loaded).toContain('17');
      expect(loaded).not.toContain('loaded');
    }
  );

  // The queue of a service DAG between two runs is drawn by the page, so the
  // search must filter it as it filters the queues of the server.
  it('leaves the queues of service DAGs out of a search that misses them', () => {
    serviceDAGs.current = [worker];
    renderPage();
    expect(screen.getByRole('link', { name: /worker/ })).toBeVisible();

    fireEvent.change(screen.getByPlaceholderText('Search queues...'), {
      target: { value: 'batch' },
    });

    expect(screen.getByRole('link', { name: /batch/ })).toBeVisible();
    expect(screen.queryByRole('link', { name: /worker/ })).toBeNull();
  });

  // A remote node of an older version lists service DAGs without their queue.
  it('shows the queues of a server that does not report service DAG queues', () => {
    const older: Partial<typeof worker> = { ...worker };
    delete older.queue;
    serviceDAGs.current = [older];

    renderPage();
    fireEvent.change(screen.getByPlaceholderText('Search queues...'), {
      target: { value: 'b' },
    });

    expect(screen.getByRole('link', { name: /batch/ })).toBeVisible();
    expect(screen.queryByRole('link', { name: /worker/ })).toBeNull();
  });

  // The page draws the queue of a service DAG between two runs, which the
  // server does not list, so the count includes it.
  it('counts the queues of service DAGs that it draws', () => {
    serviceDAGs.current = [worker];

    renderPage();
    expect(screen.getByText('2 queues')).toBeVisible();

    fireEvent.change(screen.getByPlaceholderText('Search queues...'), {
      target: { value: 'batch' },
    });
    expect(screen.getByText('1 of 2 queues')).toBeVisible();
  });
});
