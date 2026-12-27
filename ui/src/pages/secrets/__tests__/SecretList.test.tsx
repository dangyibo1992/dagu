// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppBarContext } from '@/contexts/AppBarContext';
import { SecretRefsSection } from '..';

const { canManage, post, mutate, list } = vi.hoisted(() => ({
  canManage: vi.fn(),
  post: vi.fn(),
  mutate: vi.fn(),
  list: vi.fn(),
}));

vi.mock('@/hooks/api', () => ({
  useClient: () => ({ POST: post }),
  useQuery: list,
}));

vi.mock('@/contexts/AuthContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/contexts/AuthContext')>()),
  useCanManageSecrets: canManage,
}));

function show() {
  return render(
    <AppBarContext.Provider
      value={
        {
          selectedRemoteNode: 'dev',
          workspaceSelection: { kind: 'all' },
          workspaces: [],
        } as never
      }
    >
      <SecretRefsSection />
    </AppBarContext.Provider>
  );
}

describe('secret ref list', () => {
  beforeEach(() => {
    canManage.mockReturnValue(true);
    list.mockReturnValue({
      data: {
        secrets: [
          {
            id: '1',
            ref: 'prod/token',
            providerType: 'dagu-managed',
            status: 'active',
            currentVersion: 2,
            lastResolvedAt: '2026-12-03T04:23:11Z',
          },
          {
            id: '2',
            ref: 'backup/api',
            providerType: 'vault',
            status: 'disabled',
            currentVersion: 0,
            providerRef: 'DO_NOT_DISPLAY',
            providerConnectionId: 'DO_NOT_DISPLAY',
          },
          {
            id: '3',
            ref: 'runtime-profiles/private',
            providerType: 'dagu-managed',
            status: 'active',
          },
        ],
      },
      mutate,
    });
  });

  it('restricts counts and search to visible refs and providers', () => {
    const { container } = show();
    expect(screen.getByRole('button', { name: 'All 2' })).toBeVisible();
    expect(container).not.toHaveTextContent(/DO_NOT_DISPLAY|runtime-profiles/);
    expect(container.querySelector('time')).toHaveAttribute(
      'datetime',
      '2026-12-03T04:23:11Z'
    );
    const search = screen.getByRole('textbox', {
      name: 'Search by ref or provider',
    });
    fireEvent.change(search, { target: { value: 'DO_NOT_DISPLAY' } });
    expect(screen.getByText('No matching secret refs.')).toBeVisible();
    fireEvent.change(search, { target: { value: ' VAULT ' } });
    expect(screen.getByText('backup/api')).toBeVisible();
    expect(screen.queryByText('prod/token')).not.toBeInTheDocument();
    fireEvent.keyDown(search, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Disabled 1' }));
    expect(screen.queryByText('prod/token')).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'Prod' } });
    fireEvent.click(screen.getByRole('button', { name: 'Clear all filters' }));
    expect(screen.getByText('prod/token')).toBeVisible();
    expect(screen.getByText('backup/api')).toBeVisible();
  });

  it('hides the list, counts and filters without permission, including cached data', () => {
    canManage.mockReturnValue(false);
    show();
    expect(
      screen.getByRole('button', { name: 'Add secret ref' })
    ).toBeDisabled();
    expect(screen.queryByText('prod/token')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('group', { name: 'Status' })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByText('2 loaded')).not.toBeInTheDocument();
  });

  it('offers a retry without echoing a load error', () => {
    list.mockReturnValue({ error: { message: 'DO_NOT_DISPLAY' }, mutate });
    show();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Failed to load secret refs');
    expect(alert).not.toHaveTextContent('DO_NOT_DISPLAY');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mutate).toHaveBeenCalled();
  });

  it('defaults to cancel when a secret is selected for deletion', async () => {
    const user = userEvent.setup();
    show();
    await user.click(
      screen.getByRole('button', { name: 'Actions for prod/token' })
    );
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('prod/token');
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('prod/token')).toBeVisible();
  });

  it('routes actions to the selected node without exposing error bodies', async () => {
    const user = userEvent.setup();
    post.mockResolvedValue({ error: { message: 'DO_NOT_DISPLAY' } });
    show();
    await user.click(
      screen.getByRole('button', { name: 'Actions for backup/api' })
    );
    expect(
      screen.queryByRole('menuitem', { name: 'Rotate' })
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Enable' }));
    expect(post).toHaveBeenCalledWith('/secrets/{secretId}/enable', {
      params: { path: { secretId: '2' }, query: { remoteNode: 'dev' } },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Failed to enable secret'
    );
    expect(screen.queryByText('DO_NOT_DISPLAY')).not.toBeInTheDocument();
  });
});
