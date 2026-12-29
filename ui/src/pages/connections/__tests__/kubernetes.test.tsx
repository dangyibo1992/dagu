// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { chooseOption } from '@/test/chooseOption';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import { describe, expect, it, vi } from 'vitest';
import { ConnectionProviderName, ConnectionStatus } from '@/api/v1/schema';
import userEvent from '@/test/userEvent';
import { KubernetesConnection } from '../KubernetesConnection';
import type { Connection } from '../shared';

const request = vi.hoisted(() => {
  vi.stubGlobal('getConfig', () => ({ apiURL: 'http://localhost/api/v1' }));
  return vi.fn<(request: Request) => Promise<Response>>();
});

vi.mock('@/lib/requestTimeout', () => ({ fetchWithTimeout: request }));
vi.mock('@/contexts/ProjectContext', () => ({
  useRequestProject: () => 'cloud',
}));
vi.mock('@/contexts/AuthContext', () => ({ useIsAdmin: () => true }));
vi.mock('../shared', () => ({
  LOCAL_NODE: 'local',
  connectionsPath: () => '/connections',
  useConnectionAccess: () => ({ canManage: true }),
}));

const secret = {
  providerType: 'dagu-managed',
  status: 'active',
  hasValue: true,
};
const preview = () => screen.getByRole('button', { name: 'Preview cluster' });
const reference = () =>
  screen.getByRole('combobox', {
    name: 'Kubeconfig secret reference',
  }) as HTMLInputElement;
const suggestions = () =>
  Array.from(reference().list!.options, (item) => item.value);

function mount(connection?: Connection) {
  request.mockReset();
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <MemoryRouter>
        <KubernetesConnection
          workspace="global"
          existingNames={['taken']}
          connection={connection}
          saved={vi.fn()}
        />
      </MemoryRouter>
    </SWRConfig>
  );
  return userEvent.setup();
}

describe('Kubernetes connection secret references', () => {
  it('describes invalid or taken names and leaves other methods independent of secrets', async () => {
    const user = mount();
    const name = screen.getByLabelText('Name');
    await user.type(name, 'Cloud');
    expect(name).toBeInvalid();
    expect(name).toHaveAccessibleDescription(/lowercase/);
    await user.clear(name);
    await user.type(name, 'taken');
    expect(name).toHaveAccessibleDescription(/already exists/);
    await chooseOption(
      screen.getByLabelText('Authentication'),
      'In-cluster ServiceAccount'
    );
    expect(preview()).toBeEnabled();
    expect(request).not.toHaveBeenCalled();
  });

  it('restores the saved namespace when returning to the original authentication method', async () => {
    const user = mount({
      name: 'cluster',
      workspace: 'global',
      provider: ConnectionProviderName.kubernetes,
      app: '',
      services: [],
      scopes: [],
      boundHosts: [],
      allowTokenExport: false,
      status: ConnectionStatus.connected,
      grantedScopes: [],
      refreshTokenConfigured: false,
      createdAt: '',
      updatedAt: '',
      kubernetes: {
        id: 'test',
        mode: 'kubeconfig',
        defaultNamespace: 'saved',
        allowedNamespaces: ['saved', 'ops'],
        server: 'https://saved.example',
        disabled: false,
        context: 'original',
        contexts: ['original'],
      },
    });
    request
      .mockResolvedValueOnce(Response.json({ secrets: [], total: 0 }))
      .mockResolvedValueOnce(
        Response.json({
          mode: 'kubeconfig',
          defaultNamespace: 'temporary',
          contexts: ['other'],
          context: 'other',
          server: 'https://other.example',
        })
      );
    const namespace = screen.getByRole('combobox', { name: 'Namespace' });
    await chooseOption(namespace, 'ops');
    expect(namespace).toHaveTextContent('ops');
    expect(screen.getByLabelText('Default namespace')).toHaveValue('saved');
    const auth = screen.getByLabelText('Authentication');
    await chooseOption(auth, 'Reference a Dagu secret');
    await user.type(reference(), 'clusters/other');
    await user.click(preview());
    expect(await screen.findByDisplayValue('temporary')).toBeVisible();
    await chooseOption(auth, 'Import kubeconfig');
    expect(screen.getByLabelText('Default namespace')).toHaveValue('saved');
    expect(screen.getByText('https://saved.example')).toBeVisible();
    expect(screen.queryByText('https://other.example')).toBeNull();
  });

  it('finds references past 500 in the same scope and skips disabled, empty and external secrets', async () => {
    const user = mount();
    expect(request).not.toHaveBeenCalled();
    const secrets = [
      { ...secret, ref: 'clusters/qa' },
      { ...secret, ref: 'clusters/external', providerType: 'vault' },
      { ...secret, ref: 'clusters/empty', hasValue: false },
      ...Array.from({ length: 497 }, (_, i) => ({
        ...secret,
        ref: 'old/' + i,
        status: 'disabled',
      })),
    ];
    request
      .mockResolvedValueOnce(Response.json({ secrets, total: 501 }))
      .mockResolvedValueOnce(
        Response.json({
          secrets: [{ ...secret, ref: 'clusters/prod' }],
          total: 501,
        })
      );
    await chooseOption(
      screen.getByLabelText('Authentication'),
      'Reference a Dagu secret'
    );
    await screen.findByRole('button', { name: 'Load more' });
    expect(suggestions()).toEqual(['clusters/qa']);
    expect(reference()).toHaveAccessibleDescription(/complete kubeconfig/);
    await user.type(reference(), 'prod');
    await waitFor(() => expect(suggestions()).toEqual(['clusters/prod']));
    expect(
      request.mock.calls.map(([req]) => {
        const url = new URL(req.url);
        expect(url.pathname).toBe('/api/v1/secrets');
        expect(Object.fromEntries(url.searchParams)).toMatchObject({
          limit: '500',
          workspace: 'global',
          remoteNode: 'local',
          project: 'cloud',
        });
        return url.searchParams.get('offset');
      })
    ).toEqual(['0', '500']);
  });

  it('preserves manual entry on lookup failure and clears stale previews after edits', async () => {
    const user = mount();
    request
      .mockResolvedValueOnce(Response.json({}, { status: 503 }))
      .mockResolvedValueOnce(
        Response.json({
          mode: 'kubeconfig',
          defaultNamespace: 'ops',
          contexts: ['prod'],
          context: 'prod',
          server: 'https://cluster.example',
        })
      );
    await user.type(screen.getByLabelText('Name'), 'cluster');
    await chooseOption(
      screen.getByLabelText('Authentication'),
      'Reference a Dagu secret'
    );
    expect(await screen.findByText(/Suggestions unavailable/)).toBeVisible();
    fireEvent.change(reference(), { target: { value: 'apiVersion: v1' } });
    expect(reference()).toBeInvalid();
    expect(preview()).toBeDisabled();
    fireEvent.change(reference(), { target: { value: ' clusters/prod ' } });
    await user.click(preview());
    expect(await screen.findByText('https://cluster.example')).toBeVisible();
    const req = request.mock.calls[1]![0];
    expect(req.method).toBe('POST');
    expect(await req.json()).toEqual({
      mode: 'kubeconfig',
      secretRef: 'clusters/prod',
    });
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    await user.clear(reference());
    expect(screen.queryByText('https://cluster.example')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(preview()).toBeDisabled();
  });
});
