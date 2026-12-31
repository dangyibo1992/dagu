// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { loadStaticMessages, translateStatic } from '@/i18n/translateStatic';
import { chooseOption } from '@/test/chooseOption';
import userEvent from '@/test/userEvent';
import SystemStatus from '..';

vi.mock('@/hooks/api', () => ({ useQuery: () => ({}) }));
vi.mock('@/contexts/ConfigContext', () => ({
  useConfig: () => ({ version: 'test', paths: {} }),
}));
vi.mock('@/features/system-status/useResourceHistory', () => ({
  useResourceHistory: () => ({ data: { workerIds: ['archived', 'live'] } }),
}));
vi.mock('@/features/workers/hooks/useWorkersList', () => ({
  useWorkersList: () => ({ workers: [{ id: 'new' }, { id: 'live' }] }),
}));
vi.mock('@/features/system-status/components/SchedulerPauseControl', () => ({
  default: () => null,
}));
vi.mock('@/features/workers/components/WorkerInvites', () => ({
  inviteBaseline: () => [],
  default: () => null,
}));
vi.mock('@/features/workers/components/WorkerRemoval', () => ({
  WorkerActionsHost: () => null,
}));

it.each(['zh-CN', 'ja', 'de', 'fr'] as const)(
  'localizes the node picker and worker search in %s',
  async (locale) => {
    await loadStaticMessages(locale);
    for (const label of ['Monitoring node', 'Search...', 'No matches']) {
      expect(translateStatic(locale, label)).not.toBe(label);
    }
  }
);

it('offers live and historical nodes while retaining the selected worker and range', async () => {
  const user = userEvent.setup();
  const router = createMemoryRouter(
    [{ path: '/', element: <SystemStatus /> }],
    {
      initialEntries: ['/?section=resources&duration=5m&worker=offline'],
    }
  );
  render(<RouterProvider router={router} />);
  const trigger = screen.getByRole('combobox', { name: 'Monitoring node' });
  expect(trigger).toHaveTextContent('offline');
  trigger.focus();
  await user.keyboard('{ArrowDown}');
  expect(screen.getAllByRole('option').map((item) => item.textContent)).toEqual(
    ['local', 'archived', 'live', 'new', 'offline']
  );
  await user.keyboard('{Escape}');
  expect(trigger).toHaveFocus();
  expect(trigger).toHaveTextContent('offline');
  await chooseOption(trigger, 'new');
  expect(router.state.location.search).toBe(
    '?section=resources&duration=5m&worker=new'
  );
  await chooseOption(trigger, 'local');
  expect(router.state.location.search).toBe('?section=resources&duration=5m');
});
