// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@/test/userEvent';
import WebhooksPage from '..';

const scope = vi.hoisted(() => ({ allowed: true, project: 'infra' }));
vi.mock('@/contexts/AuthContext', () => ({
  useCanManageWebhooks: () => scope.allowed,
}));
vi.mock('@/contexts/ConfigContext', () => ({
  useConfig: () => ({ apiURL: '/api/v1' }),
}));
vi.mock('@/contexts/ProjectContext', () => ({
  useRequestProject: () => scope.project,
}));
vi.mock('@/lib/authHeaders', () => ({ getSessionHeaders: () => ({}) }));

const hook = {
  id: 'deploy-id',
  dagName: 'deploy',
  enabled: true,
  tokenPrefix: 'secret12',
  profileSelection: { allowedProfiles: ['staging', 'production'] },
  authMode: 'token_and_hmac',
  hmac: { enforcementMode: 'observe' },
  public: { url: 'https://example.invalid/secret-url' },
  createdAt: '2026-02-15T00:00:00Z',
};
const hooks = [
  hook,
  {
    ...hook,
    id: 'test-id',
    dagName: 'test',
    enabled: false,
    profileSelection: { allowedProfiles: [] },
    lastUsedAt: '2026-02-16T00:00:00Z',
  },
];
const fetchMock = vi.fn();
const page = () => (
  <MemoryRouter>
    <WebhooksPage />
  </MemoryRouter>
);
beforeEach(() => {
  scope.project = 'infra';
  scope.allowed = true;
  fetchMock
    .mockReset()
    .mockImplementation(() =>
      Promise.resolve(Response.json({ webhooks: hooks }))
    );
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('Webhooks', () => {
  it('does not read for a denied user', () => {
    scope.allowed = false;
    render(page());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('discards the confirmation and list on project change', async () => {
    const view = render(page());
    fireEvent.click((await screen.findAllByRole('switch'))[0]!);
    expect(screen.getByRole('dialog')).toHaveTextContent('deploy');
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    scope.project = 'digital';
    fetchMock.mockResolvedValueOnce(Response.json({ webhooks: [] }));
    view.rerender(page());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('deploy')).toBeNull();
    expect(await screen.findByText('No webhooks yet')).toBeVisible();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/webhooks?remoteNode=local&project=infra',
      '/api/v1/webhooks?remoteNode=local&project=digital',
    ]);
  });

  it('searches the target workflow and profiles, combines status and resets without refetching', async () => {
    render(page());
    const input = await screen.findByRole('searchbox');
    expect(screen.getByRole('link', { name: 'deploy' })).toHaveAttribute(
      'href',
      '/dags/deploy?panel=webhook'
    );
    expect(document.body.innerHTML).not.toContain('secret-url');
    fireEvent.change(input, { target: { value: ' PROD ' } });
    expect(screen.getByText('deploy')).toBeVisible();
    expect(screen.queryByText('test')).toBeNull();
    fireEvent.click(screen.getByTestId('webhook-filter-disabled'));
    expect(screen.getByText('No matching webhooks')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(input).toHaveFocus();
    expect(screen.getAllByRole('switch')).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps server details out of the error state and supports retry', async () => {
    fetchMock.mockRejectedValueOnce(
      new Error('https://example.invalid/private-token')
    );
    render(page());
    const alert = await screen.findByRole('alert');
    expect(alert).not.toHaveTextContent('private-token');
    expect(screen.queryByText('No webhooks yet')).toBeNull();
    fireEvent.click(within(alert).getByRole('button'));
    expect(await screen.findByText('deploy')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('requires confirmation to disable a webhook and blocks stale writes on a failed request', async () => {
    const user = userEvent.setup();
    render(page());
    const toggle = await screen.findByRole('switch', {
      name: 'Enable webhook for deploy',
    });
    await user.click(toggle);
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await user.click(toggle);
    fetchMock.mockResolvedValueOnce(
      Response.json(
        { message: 'https://example.invalid/hidden-token' },
        { status: 503 }
      )
    );
    await user.click(screen.getByRole('button', { name: 'Disable' }));
    expect(await screen.findByRole('alert')).not.toHaveTextContent(
      'hidden-token'
    );
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/dags/deploy/webhook/toggle?remoteNode=local&project=infra',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ enabled: false }),
      })
    );
    expect(toggle).toBeDisabled();
  });

  it('shows no raw tokens or public URLs even for a malformed token prefix', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({
        webhooks: [{ ...hook, tokenPrefix: 'dagu_wh_plaintext_secret' }],
      })
    );
    render(page());
    expect(await screen.findByText('deploy')).toBeVisible();
    expect(document.body.innerHTML).not.toContain('plaintext_secret');
    expect(document.body.innerHTML).not.toContain('secret-url');
  });

  it('reveals a regenerated token only on request and forgets it on close', async () => {
    const user = userEvent.setup();
    render(page());
    await user.click(
      await screen.findByRole('button', { name: 'Webhook actions for deploy' })
    );
    await user.click(
      await screen.findByRole('menuitem', { name: 'Regenerate token' })
    );
    fetchMock.mockResolvedValueOnce(
      Response.json({ token: 'one-time-secret' })
    );
    await user.click(screen.getByRole('button', { name: 'Regenerate' }));
    const show = await screen.findByRole('button', {
      name: 'Show webhook token',
    });
    expect(document.body.innerHTML).not.toContain('one-time-secret');
    await user.click(show);
    expect(screen.getByText('one-time-secret')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(document.body.innerHTML).not.toContain('one-time-secret');
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      '/api/v1/dags/deploy/webhook/regenerate?remoteNode=local&project=infra'
    );
  });
});
