// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen } from '@testing-library/react';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppBarContext } from '@/contexts/AppBarContext';
import userEvent from '@/test/userEvent';
import ConnectionPage from '../ConnectionPage';

const post = vi.hoisted(() => vi.fn());

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { role: 'manager' } }),
}));
vi.mock('@/contexts/ConfigContext', () => ({
  useConfig: () => ({ authMode: 'builtin' }),
}));
vi.mock('@/hooks/api', () => ({
  useClient: () => ({ POST: post }),
  useQuery: (path: string) => {
    if (path === '/connections/{name}') {
      return {
        mutate: vi.fn(),
        data: {
          name: 'work',
          workspace: 'global',
          provider: 'google',
          grant: 'client_credentials',
          status: 'connected',
          services: [],
          grantedScopes: [],
        },
      };
    }
    if (path === '/connections/{name}/tools') {
      return {
        data: {
          servers: [
            {
              server: 'metrics',
              tools: [
                {
                  name: 'inspect',
                  description: 'Check CPU usage',
                  annotations: { readOnlyHint: true },
                },
                { name: 'restart' },
                { name: 'publish' },
                { name: 'update' },
                { name: 'delete' },
              ],
            },
          ],
        },
      };
    }
    return {};
  },
}));

function mount() {
  post.mockReset();
  render(
    <MemoryRouter>
      <AppBarContext.Provider
        value={{ setTitle: vi.fn(), selectedRemoteNode: 'local' } as never}
      >
        <ConnectionPage />
      </AppBarContext.Provider>
    </MemoryRouter>
  );
  return userEvent.setup();
}

describe('Connection details', () => {
  it('shows partial failures and clears old checks on reconnect', async () => {
    const user = mount();
    post
      .mockResolvedValueOnce({
        data: {
          services: [
            { service: 'calendar', ok: true },
            { service: 'drive', ok: false, error: 'Access denied' },
          ],
        },
      })
      .mockResolvedValueOnce({});
    await user.click(screen.getByRole('button', { name: 'Test' }));
    expect(screen.getByText('1 of 2 checks passed')).toBeVisible();
    expect(screen.getByText('Access denied')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Reconnect' }));
    expect(screen.queryByText('Test results')).toBeNull();
  });

  it('does not infer success from a response without checks', async () => {
    const user = mount();
    post.mockResolvedValueOnce({ data: { services: [] } });
    await user.click(screen.getByRole('button', { name: 'Test' }));
    expect(screen.getByText('No service checks returned')).toBeVisible();
    expect(screen.queryByText(/checks passed/)).toBeNull();
  });

  it('keeps an open tool visible while filtering and never calls it automatically', async () => {
    const user = mount();
    expect(screen.getAllByText('May change data')).toHaveLength(4);
    expect(screen.getByText('Read only')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'restart' }));
    const input = screen.getByRole('textbox', { name: 'Search tools' });
    await user.type(input, 'cpu');
    expect(screen.getByRole('button', { name: 'inspect' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Try it' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'delete' })).toBeNull();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'delete' })).toBeVisible();
    expect(post).not.toHaveBeenCalled();
  });
});
