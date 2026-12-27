// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@/test/userEvent';
import { AppBarContext } from '@/contexts/AppBarContext';
import { SecretRefsSection } from '..';

const post = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/api', () => ({
  useClient: () => ({ POST: post }),
  useQuery: () => ({
    data: {
      secrets: [
        {
          id: 'db',
          ref: 'prod/db',
          providerType: 'dagu-managed',
          workspace: 'global',
          currentVersion: 5,
          status: 'active',
          hasValue: true,
        },
      ],
      total: 1,
    },
    isLoading: false,
    mutate: vi.fn(),
  }),
}));
vi.mock('@/contexts/AuthContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/contexts/AuthContext')>()),
  useCanManageSecrets: () => true,
}));

describe('Secret dialogs', () => {
  beforeEach(() => {
    post.mockReset();
    render(
      <AppBarContext.Provider
        value={
          {
            selectedRemoteNode: 'local',
            workspaceSelection: { kind: 'all' },
            workspaces: [],
          } as never
        }
      >
        <SecretRefsSection />
      </AppBarContext.Provider>
    );
  });

  it('shows the available provider and validates the ref before sending the value', async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Add secret ref' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('Dagu Managed')).toBeVisible();
    expect(dialog.getByText('Global')).toBeVisible();
    expect(dialog.queryByRole('link')).toBeNull();
    const ref = dialog.getByLabelText('Ref');
    fireEvent.change(ref, { target: { value: 'bad//ref' } });
    fireEvent.change(dialog.getByLabelText('Value'), {
      target: { value: '  test  ' },
    });
    const save = dialog.getByRole('button', { name: 'Save' });
    fireEvent.click(save);
    expect(dialog.getByRole('alert')).toHaveTextContent('lowercase');
    expect(post).not.toHaveBeenCalled();
    fireEvent.change(ref, { target: { value: ' ops/ci-key ' } });
    post.mockResolvedValueOnce({
      error: { message: 'sensitive detail' },
      response: { status: 409 },
    });
    fireEvent.click(save);
    expect(
      await dialog.findByText('This ref already exists in the selected scope.')
    ).toBeVisible();
    expect(post).toHaveBeenCalledWith('/secrets', {
      params: { query: { remoteNode: 'local' } },
      body: {
        workspace: 'global',
        ref: 'ops/ci-key',
        providerType: 'dagu-managed',
        value: '  test  ',
      },
    });
    expect(screen.queryByText('sensitive detail')).toBeNull();
  });

  it('identifies the rotation target and keeps transport errors private', async () => {
    const user = userEvent.setup();
    await user.click(
      screen.getByRole('button', { name: /Actions for prod\/db/ })
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Rotate' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('prod/db')).toBeVisible();
    expect(dialog.getByText('v5')).toBeVisible();
    expect(dialog.getByLabelText('Value')).toHaveAttribute('type', 'password');
    fireEvent.change(dialog.getByLabelText('Value'), {
      target: { value: 'new-test-value' },
    });
    post.mockRejectedValueOnce(new Error('request held new-test-value'));
    fireEvent.click(dialog.getByRole('button', { name: 'Rotate' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent(
      'Failed to rotate secret'
    );
    expect(document.body.textContent).not.toContain('new-test-value');
    expect(post).toHaveBeenCalledWith('/secrets/{secretId}/versions', {
      params: { path: { secretId: 'db' }, query: { remoteNode: 'local' } },
      body: { value: 'new-test-value' },
    });
  });
});
