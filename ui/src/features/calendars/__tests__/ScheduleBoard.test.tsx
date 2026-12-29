// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { chooseOption } from '@/test/chooseOption';
import userEvent from '@/test/userEvent';
import { ScheduleBoard } from '../ScheduleBoard';

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({}) }));
vi.mock('@/contexts/ConfigContext', () => ({
  useConfig: () => ({ tz: 'UTC' }),
}));
vi.mock('@/hooks/api', () => {
  const client = {};
  return {
    useClient: () => client,
    useQuery: () => ({ data: { calendars: [{ name: 'Team holidays' }] } }),
  };
});
vi.mock('../schedule', async (original) => ({
  ...(await original<typeof import('../schedule')>()),
  dayLabels: async () => new Map(),
  loadSchedule: async (_client: unknown, _scope: unknown, from: number) => ({
    events: [
      { name: 'release', state: 'planned', tags: ['ops'] },
      { name: 'report', state: 'missed', tags: ['data'] },
    ].map((entry) => ({
      ...entry,
      at: from,
      file: entry.name,
    })),
  }),
}));

it('clears schedule filters and holiday markers through the empty options', async () => {
  render(
    <MemoryRouter initialEntries={['/schedule?view=agenda']}>
      <ScheduleBoard />
    </MemoryRouter>
  );
  const pick = (name: string, option: string) =>
    chooseOption(screen.getByRole('combobox', { name }), option);
  expect(await screen.findByText('release')).toBeVisible();
  const only = screen.getByRole('checkbox', { name: 'Exceptions only' });
  await userEvent.click(only);
  expect(screen.queryByText('release')).toBeNull();
  await pick('All statuses', 'Planned');
  expect(only).not.toBeChecked();
  expect(screen.getByText('release')).toBeVisible();
  expect(screen.queryByText('report')).toBeNull();
  await pick('All statuses', 'All statuses');
  await pick('All tags', 'data');
  expect(screen.queryByText('release')).toBeNull();
  expect(screen.getByText('report')).toBeVisible();
  await pick('All tags', 'All tags');
  expect(screen.getByText('release')).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Manage calendars' })).toBeNull();
  expect(screen.getAllByText('Holiday markers')).toHaveLength(1);
  await pick('Holiday markers', 'Team holidays');
  const marker = screen.getByRole('combobox', { name: 'Holiday markers' });
  expect(marker).toHaveTextContent('Holidays · Team holidays');
  await pick('Holiday markers', 'Off');
  expect(marker).toHaveTextContent('Holiday markers');
});
