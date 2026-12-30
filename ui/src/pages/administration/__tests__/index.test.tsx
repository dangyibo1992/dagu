// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen, within } from '@testing-library/react';
import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppBarContext } from '@/contexts/AppBarContext';
import { ConfigContext, type Config } from '@/contexts/ConfigContext';
import {
  ProjectProvider,
  type ProjectContextValue,
} from '@/contexts/ProjectContext';
import userEvent from '@/test/userEvent';
import OperationsPage from '../operations';
import AdministrationPage from '..';

const config = {
  authMode: 'builtin',
  terminalEnabled: true,
} as Config;

function renderPage(
  configOverride: Partial<Config> = {},
  projectsEnabled = false,
  selectedRemoteNode = 'local'
) {
  const setTitle = vi.fn();
  const projects = {
    enabled: projectsEnabled,
    projects: [],
    loaded: true,
    error: null,
    project: projectsEnabled ? 'default' : '',
    selectProject: vi.fn(),
    refresh: vi.fn(),
  } satisfies ProjectContextValue;

  render(
    <MemoryRouter>
      <ConfigContext.Provider value={{ ...config, ...configOverride }}>
        <AppBarContext.Provider
          value={{ setTitle, selectedRemoteNode } as never}
        >
          <ProjectProvider value={projects}>
            <AdministrationPage />
          </ProjectProvider>
        </AppBarContext.Provider>
      </ConfigContext.Provider>
    </MemoryRouter>
  );

  return { setTitle };
}

describe('AdministrationPage', () => {
  it('checks drafts on other tabs before leaving operations', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({ revision: 1, items: [], users: [], audit: [] })
        )
    );
    try {
      render(
        <MemoryRouter initialEntries={['/administration/operations']}>
          <ConfigContext.Provider value={{ ...config, basePath: '' }}>
            <AppBarContext.Provider
              value={
                { setTitle: vi.fn(), selectedRemoteNode: 'local' } as never
              }
            >
              <Routes>
                <Route
                  path="/administration/operations"
                  element={<OperationsPage />}
                />
                <Route path="/users" element={<div>Accounts page</div>} />
              </Routes>
            </AppBarContext.Provider>
          </ConfigContext.Provider>
        </MemoryRouter>
      );
      await screen.findByText('Revision 1');
      await user.type(screen.getByLabelText('Client ID'), 'draft');
      await user.click(screen.getByRole('tab', { name: 'Git revision pin' }));
      await user.click(screen.getByRole('link', { name: 'Users' }));
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      await user.click(
        screen.getByRole('tab', { name: 'Single sign-on (OIDC)' })
      );
      expect(screen.getByLabelText('Client ID')).toHaveValue('draft');
      await user.click(screen.getByRole('button', { name: 'Discard changes' }));
      await user.click(screen.getByRole('link', { name: 'Users' }));
      expect(await screen.findByText('Accounts page')).toBeVisible();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('renders administration links by section', () => {
    const { setTitle } = renderPage();

    expect(
      screen.getByRole('heading', { name: /administration/i })
    ).toBeVisible();
    expect(
      screen.getByRole('link', { name: /^identity and integrations.*SSO/i })
    ).toHaveAttribute('href', '/administration/operations');
    expect(
      screen.getByRole('link', { name: /^role management/i })
    ).toHaveAttribute('href', '/administration/roles');
    expect(screen.getByRole('link', { name: /^users/i })).toHaveAttribute(
      'href',
      '/users'
    );
    expect(screen.getByRole('link', { name: /api keys/i })).toHaveAttribute(
      'href',
      '/api-keys'
    );
    expect(screen.getByRole('link', { name: /remote nodes/i })).toHaveAttribute(
      'href',
      '/settings#remote-nodes'
    );
    expect(screen.getByText('Manage accounts and roles.')).toBeVisible();
    expect(
      screen.getByText('Issue access tokens for automation.')
    ).toBeVisible();
    expect(
      screen.getByText('Configure distributed execution targets.')
    ).toBeVisible();
    expect(screen.getByText('Open a server-side shell.')).toBeVisible();
    expect(screen.queryByRole('link', { name: /Plan & features/i })).toBeNull();
    expect(setTitle).toHaveBeenCalledWith('Administration');
  });

  it('searches visible sections and clears the filter', async () => {
    renderPage();
    const user = userEvent.setup();
    const input = screen.getByRole('searchbox');
    await user.type(input, 'Users');
    expect(screen.getByRole('link', { name: /^Users/ })).toHaveAttribute(
      'href',
      '/users'
    );
    expect(screen.queryByRole('link', { name: /^SSO users/ })).toBeNull();
    await user.type(input, 'xyz');
    expect(screen.getByRole('status')).toHaveTextContent('No matches');
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('link', { name: /^Users/ })).toBeVisible();
  });

  it('hides local operations on remote nodes', () => {
    renderPage({}, false, 'remote');
    expect(
      screen.queryByRole('link', { name: /^identity and integrations/i })
    ).toBeNull();
    expect(screen.queryByRole('link', { name: /^SSO users/ })).toBeNull();
  });

  it('hides operations without builtin authentication', () => {
    renderPage({ authMode: 'none' });
    expect(
      screen.queryByRole('link', { name: /^identity and integrations/i })
    ).toBeNull();
    expect(screen.queryByRole('link', { name: /^SSO users/ })).toBeNull();
  });

  it('links the projects page only while projects are on', () => {
    renderPage({}, true);
    expect(screen.getByRole('link', { name: /^projects/i })).toHaveAttribute(
      'href',
      '/projects'
    );
  });

  it('leaves the projects page out while projects are off', () => {
    renderPage();
    expect(screen.queryByRole('link', { name: /^projects/i })).toBeNull();
  });
});
