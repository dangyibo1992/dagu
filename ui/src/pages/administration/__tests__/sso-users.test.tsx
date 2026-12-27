// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigContext, type Config } from '@/contexts/ConfigContext';
import userEvent from '@/test/userEvent';
import SSOUsers from '../sso-users';

const alice = { id: 'a-001', username: 'alice', disabled: false };
const bob = { id: 'b-002', username: 'bob', disabled: true };

function setup() {
  const request = vi.fn().mockResolvedValueOnce(Response.json([alice, bob]));
  vi.stubGlobal('fetch', request);
  render(
    <ConfigContext.Provider value={{ basePath: '/base' } as Config}>
      <SSOUsers />
    </ConfigContext.Provider>
  );
  return { user: userEvent.setup(), request };
}

afterEach(() => vi.unstubAllGlobals());

describe('SSO users', () => {
  it('filters locally and only changes a reviewed account on confirmation', async () => {
    const { request, user } = setup();
    await screen.findByText('alice');
    await user.type(screen.getByRole('searchbox'), 'b-002');
    expect(screen.queryByText('alice')).toBeNull();
    await user.clear(screen.getByRole('searchbox'));
    await user.click(screen.getByRole('button', { name: /^Active/ }));
    expect(screen.queryByText('bob')).toBeNull();
    const change = screen.getByRole('button', { name: /Disable.*alice/ });
    await user.click(change);
    expect(screen.getByRole('dialog')).toHaveTextContent('a-001');
    await user.keyboard('{Escape}');
    expect(request).toHaveBeenCalledTimes(1);
    await user.click(change);
    request.mockResolvedValueOnce(
      Response.json([{ ...alice, disabled: true }, bob])
    );
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Disable',
      })
    );
    expect(await screen.findByText('No matches')).toBeVisible();
    expect(request).toHaveBeenLastCalledWith(
      '/base/ops-settings/users',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ id: 'a-001', disabled: true }),
      })
    );
  });

  it('requires a fresh read after an uncertain write and never echoes the error body', async () => {
    const { request, user } = setup();
    await user.click(
      await screen.findByRole('button', { name: /Enable.*bob/ })
    );
    request.mockResolvedValueOnce(
      Response.json({ error: 'private detail' }, { status: 503 })
    );
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Enable' })
    );
    expect(await screen.findByRole('alert')).not.toHaveTextContent(
      'private detail'
    );
    expect(screen.queryByText('bob')).toBeNull();
    request.mockResolvedValueOnce(Response.json([{ ...bob, disabled: false }]));
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(
      await screen.findByRole('button', { name: /Disable.*bob/ })
    ).toBeEnabled();
    expect(request).toHaveBeenLastCalledWith(
      '/base/ops-settings/users',
      expect.objectContaining({ method: 'GET' })
    );
  });
});
