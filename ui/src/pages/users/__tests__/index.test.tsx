// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@/test/userEvent';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ProjectState,
  UserAuthProvider,
  UserRole,
  type components,
} from '@/api/v1/schema';
import { AppBarContext } from '@/contexts/AppBarContext';
import { ConfigContext, type Config } from '@/contexts/ConfigContext';
import { ProjectContext } from '@/contexts/ProjectContext';
import UsersPage from '..';
import { UserFormModal } from '../UserFormModal';

const admin = vi.hoisted(() => vi.fn(() => true));
vi.mock('@/contexts/AuthContext', () => ({
  TOKEN_KEY: 'daguToken',
  useAuth: () => ({ user: { id: 'admin' } }),
  useIsAdmin: admin,
}));

type User = components['schemas']['User'];
type UsersListResponse = components['schemas']['UsersListResponse'];

function makeConfig(): Config {
  return {
    apiURL: '/api/v1',
    basePath: '/',
    title: 'Dagu',
    navbarColor: '',
    tz: 'UTC',
    tzOffsetInSec: 0,
    version: 'test',
    maxDashboardPageLimit: 100,
    remoteNodes: 'local',
    initialWorkspaces: [],
    authMode: 'builtin',
    setupRequired: false,
    oidcEnabled: true,
    oidcButtonLabel: 'Login with SSO',
    proxyEnabled: true,
    proxyButtonLabel: 'Continue with SSO',
    terminalEnabled: false,
    gitSyncEnabled: false,
    updateAvailable: false,
    latestVersion: '',
    upgradeCommand: '',
    installMethod: 'binary',
    restartRequired: false,
    restartCommand: '',
    restartStopsRuns: false,
    restartCanKeepRuns: false,
    webUpgradeAvailable: false,
    permissions: { writeDags: true, runDags: true },
    paths: {
      dagsDir: '',
      logDir: '',
      suspendFlagsDir: '',
      adminLogsDir: '',
      baseConfig: '',
      dagRunsDir: '',
      queueDir: '',
      procDir: '',
      serviceRegistryDir: '',
      configFileUsed: '',
      gitSyncDir: '',
      auditLogsDir: '',
    },
  };
}

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'oidc-user',
    username: 'oidc-user@example.com',
    role: UserRole.viewer,
    workspaceAccess: {
      all: false,
      grants: [{ workspace: 'payments', role: UserRole.operator }],
    },
    authProvider: UserAuthProvider.oidc,
    isDisabled: false,
    createdAt: '2026-07-20T00:00:00Z',
    updatedAt: '2026-07-20T00:00:00Z',
    ...overrides,
  };
}

const appBarValue = {
  title: '',
  setTitle: () => undefined,
  remoteNodes: ['local'],
  setRemoteNodes: () => undefined,
  selectedRemoteNode: 'local',
  selectRemoteNode: () => undefined,
  workspaces: [{ id: 'payments', name: 'payments' }],
};

function renderPage(
  response: components['schemas']['UsersListResponse'],
  { projectsOn = false }: { projectsOn?: boolean } = {}
) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => response,
  });
  vi.stubGlobal('fetch', fetchMock);

  render(
    <MemoryRouter>
      <ConfigContext.Provider value={makeConfig()}>
        <AppBarContext.Provider value={appBarValue}>
          <ProjectContext.Provider
            value={{
              enabled: projectsOn,
              projects: [],
              loaded: true,
              error: null,
              project: projectsOn ? 'default' : '',
              selectProject: () => undefined,
              refresh: () => undefined,
            }}
          >
            <UsersPage />
          </ProjectContext.Provider>
        </AppBarContext.Provider>
      </ConfigContext.Provider>
    </MemoryRouter>
  );

  return fetchMock;
}

describe('UsersPage', () => {
  beforeEach(() => {
    localStorage.setItem('daguToken', 'test-token');
    localStorage.setItem('dagu_auth_token', 'test-token');
  });

  afterEach(() => {
    admin.mockReturnValue(true);
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('marks OIDC users as managed when the selected node enables access sync', async () => {
    renderPage({
      users: [
        makeUser(),
        makeUser({
          id: 'local-user',
          username: 'local-user',
          authProvider: UserAuthProvider.builtin,
        }),
      ],
      oidcWorkspaceAccessSyncEnabled: true,
      managedRoleProviders: [UserAuthProvider.oidc],
      managedWorkspaceAccessProviders: [UserAuthProvider.oidc],
    });

    expect(await screen.findByText('Managed by SSO')).toBeVisible();
    expect(screen.getByText('Local')).toBeVisible();
  });

  it('has no manual Feishu account mapping', async () => {
    const user = userEvent.setup();
    renderPage({
      users: [makeUser({ id: 'uid7' })],
      managedRoleProviders: [],
      managedWorkspaceAccessProviders: [],
    });
    await user.click(await screen.findByTestId('user-actions-uid7'));
    expect(
      screen.queryByRole('menuitem', { name: 'Feishu approvals' })
    ).not.toBeInTheDocument();
  });

  it('marks only the OIDC role as managed for role-only sync', async () => {
    renderPage({
      users: [makeUser()],
      oidcWorkspaceAccessSyncEnabled: false,
      managedRoleProviders: [UserAuthProvider.oidc],
      managedWorkspaceAccessProviders: [],
    });

    expect(await screen.findByText('Role managed by SSO')).toBeVisible();
    expect(screen.queryByText('Managed by SSO')).not.toBeInTheDocument();
  });

  it('treats an empty managed-provider list as unmanaged', async () => {
    renderPage({
      users: [makeUser()],
      managedRoleProviders: [],
      managedWorkspaceAccessProviders: [],
    });

    expect(await screen.findByText('SSO')).toBeVisible();
    expect(screen.queryByText('Managed by SSO')).not.toBeInTheDocument();
  });

  it('supports older nodes that only report the OIDC sync flag', async () => {
    renderPage({
      users: [makeUser()],
      oidcWorkspaceAccessSyncEnabled: true,
    } as UsersListResponse);

    expect(await screen.findByText('Managed by SSO')).toBeVisible();
  });

  it('does not offer local password reset for OIDC users', async () => {
    const user = userEvent.setup();
    renderPage({
      users: [makeUser()],
      oidcWorkspaceAccessSyncEnabled: true,
      managedRoleProviders: [UserAuthProvider.oidc],
      managedWorkspaceAccessProviders: [UserAuthProvider.oidc],
    });

    await user.click(
      await screen.findByRole('button', {
        name: 'Actions for oidc-user@example.com',
      })
    );

    expect(
      screen.queryByRole('menuitem', { name: 'Reset password' })
    ).not.toBeInTheDocument();
  });

  it('marks proxy authorization as managed and hides password reset', async () => {
    const user = userEvent.setup();
    renderPage({
      users: [
        makeUser({
          id: 'proxy-user',
          username: 'proxy-user',
          authProvider: UserAuthProvider.proxy,
        }),
      ],
      managedRoleProviders: [UserAuthProvider.proxy],
      managedWorkspaceAccessProviders: [UserAuthProvider.proxy],
    });

    expect(await screen.findByText('Managed by Proxy')).toBeVisible();
    await user.click(
      screen.getByRole('button', { name: 'Actions for proxy-user' })
    );
    expect(
      screen.queryByRole('menuitem', { name: 'Reset password' })
    ).not.toBeInTheDocument();
  });

  // While projects are on, a user limited to no workspace has roles in
  // single projects only, though the API reports the role viewer.
  it('shows the role of a user with project roles only', async () => {
    const projectOnly = {
      authProvider: UserAuthProvider.builtin,
      workspaceAccess: { all: false, grants: [] },
      projectGrants: [{ project: 'weather', role: UserRole.manager }],
    };
    renderPage(
      {
        users: [
          makeUser({ id: 'mgr1', username: 'mgr1', ...projectOnly }),
          makeUser({
            id: 'ops',
            username: 'ops',
            role: UserRole.operator,
            authProvider: UserAuthProvider.builtin,
            workspaceAccess: { all: true, grants: [] },
          }),
        ],
        managedRoleProviders: [],
        managedWorkspaceAccessProviders: [],
      },
      { projectsOn: true }
    );

    expect(await screen.findByText('Project roles only')).toBeVisible();
    expect(screen.getByText('operator')).toBeVisible();
    expect(screen.queryByText('viewer')).not.toBeInTheDocument();
  });

  function renderAccounts() {
    return renderPage({
      users: [
        makeUser({
          id: 'admin',
          username: 'admin',
          authProvider: UserAuthProvider.builtin,
        }),
        makeUser({ id: 'ops', username: 'ops', isDisabled: true }),
      ],
      managedRoleProviders: [],
      managedWorkspaceAccessProviders: [],
    });
  }

  it('combines status and username filters without reading the server again', async () => {
    const user = userEvent.setup();
    const fetchMock = renderAccounts();
    await screen.findByText('admin');
    await user.click(screen.getByTestId('user-filter-disabled'));
    expect(screen.queryByText('admin')).toBeNull();
    await user.type(screen.getByRole('searchbox'), 'OPS');
    expect(screen.getByText('ops')).toBeVisible();
    await user.click(screen.getByTestId('user-filter-active'));
    expect(screen.getByText('No users found')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByText('admin')).toBeVisible();
    expect(screen.getByText('ops')).toBeVisible();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('explains why the signed-in account cannot be disabled or deleted', async () => {
    const user = userEvent.setup();
    renderAccounts();
    await user.click(await screen.findByTestId('user-actions-admin'));
    expect(
      screen.getByText('You cannot disable or delete your own account.')
    ).toBeVisible();
    expect(screen.queryByRole('menuitem', { name: 'Disable' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
  });

  it('changes status only after confirming the target account', async () => {
    const user = userEvent.setup();
    const fetchMock = renderAccounts();
    const open = async () => {
      await user.click(await screen.findByTestId('user-actions-ops'));
      await user.click(screen.getByRole('menuitem', { name: 'Enable' }));
      expect(
        await screen.findByText('ops will be able to sign in again.')
      ).toBeVisible();
    };
    await open();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(fetchMock).toHaveBeenCalledOnce();
    await open();
    await user.click(screen.getByRole('button', { name: 'Enable' }));
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/v1/users/ops?remoteNode=local',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ isDisabled: false }),
      })
    );
  });

  it('clears reset fields after failure and never displays a server echo', async () => {
    const user = userEvent.setup();
    const fetchMock = renderAccounts();
    await user.click(await screen.findByTestId('user-actions-admin'));
    await user.click(screen.getByRole('menuitem', { name: 'Reset password' }));
    const password = screen.getByLabelText('New Password');
    const confirm = screen.getByLabelText('Confirm Password');
    const submit = screen.getByRole('button', { name: 'Reset password' });
    expect(password).toHaveAttribute('type', 'password');
    expect(confirm).toHaveAttribute('type', 'password');
    const secret = 'test-only-value';
    await user.type(password, secret);
    expect(submit).toBeDisabled();
    await user.type(confirm, secret);
    expect(submit).toBeEnabled();
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ message: secret }),
    });
    await user.click(submit);
    expect(await screen.findByRole('alert')).not.toHaveTextContent(secret);
    expect(password).toHaveValue('');
    expect(confirm).toHaveValue('');
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/v1/users/admin/reset-password?remoteNode=local',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer test-token',
        }),
      })
    );
    await user.type(password, secret);
    await user.type(confirm, secret);
    await user.click(submit);
    expect(
      await screen.findByText('Password reset successfully!')
    ).toBeVisible();
    expect(screen.queryByLabelText('New Password')).toBeNull();
  });

  it('offers password reset for local users', async () => {
    const user = userEvent.setup();
    renderPage({
      users: [
        makeUser({
          id: 'local-user',
          username: 'local-user',
          authProvider: UserAuthProvider.builtin,
        }),
      ],
      managedRoleProviders: [],
      managedWorkspaceAccessProviders: [],
    });

    await user.click(
      await screen.findByRole('button', { name: 'Actions for local-user' })
    );

    expect(
      screen.getByRole('menuitem', { name: 'Reset password' })
    ).toBeVisible();
  });

  it('hides local provisioning for non-administrators', async () => {
    admin.mockReturnValue(false);
    renderPage({
      managedRoleProviders: [],
      managedWorkspaceAccessProviders: [],
      users: [makeUser({ username: 'example' })],
    });
    await screen.findByText('example');
    expect(screen.queryByRole('button', { name: 'Add user' })).toBeNull();
  });

  it('checks password confirmation and creates a local viewer by default', async () => {
    const user = userEvent.setup();
    const fetchMock = renderPage({
      managedRoleProviders: [],
      managedWorkspaceAccessProviders: [],
      users: [],
    });
    await screen.findByText('No users found');
    await user.click(screen.getByRole('button', { name: 'Add user' }));
    await user.type(screen.getByLabelText('Username'), 'linda');
    await user.type(screen.getByLabelText('Password'), 'password123');
    const confirm = screen.getByLabelText('Confirm Password');
    await user.type(confirm, 'password12');
    await user.click(screen.getByRole('button', { name: 'Create user' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Passwords do not match'
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await user.type(confirm, '3');
    await user.click(screen.getByRole('button', { name: 'Create user' }));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/users?remoteNode=local',
      expect.objectContaining({ method: 'POST' })
    );
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({
      username: 'linda',
      password: 'password123',
      role: 'viewer',
      workspaceAccess: { all: true, grants: [] },
    });
    expect(screen.queryByLabelText('Password')).toBeNull();
  });

  it('uses the role ID for a custom role and never sends an elevated base role', async () => {
    const user = userEvent.setup();
    const fetchMock = renderPage(
      {
        managedRoleProviders: [],
        managedWorkspaceAccessProviders: [],
        users: [],
        customRoles: [
          { id: 'custom-ops', name: 'Operations', permissions: ['view'] },
        ],
      },
      { projectsOn: true }
    );
    await screen.findByText('No users found');
    await user.click(screen.getByRole('button', { name: 'Add user' }));
    await user.type(screen.getByLabelText('Username'), 'lee');
    await user.type(screen.getByLabelText('Password'), 'password123');
    await user.type(screen.getByLabelText('Confirm Password'), 'password123');
    await user.click(screen.getByRole('combobox', { name: 'Custom role' }));
    await user.click(await screen.findByRole('option', { name: 'Operations' }));
    await user.click(screen.getByRole('button', { name: 'Create user' }));
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toMatchObject({
      role: 'viewer',
      customRoleId: 'custom-ops',
      projectGrants: [],
    });
  });

  it('offers creation alongside local account actions', async () => {
    const user = userEvent.setup();
    renderPage({
      users: [
        makeUser({
          id: 'local-user',
          username: 'local-user',
          authProvider: UserAuthProvider.builtin,
        }),
      ],
      managedRoleProviders: [],
      managedWorkspaceAccessProviders: [],
    });

    expect(
      await screen.findByRole('button', { name: 'Add user' })
    ).toBeVisible();
    await user.click(
      await screen.findByRole('button', { name: 'Actions for local-user' })
    );
    for (const name of ['Edit', 'Disable', 'Delete']) {
      expect(screen.getByRole('menuitem', { name })).toBeVisible();
    }
  });

  it('keeps the last local admin available even to an SSO admin', async () => {
    const user = userEvent.setup();
    renderPage({
      users: [
        makeUser({
          id: 'rescue',
          username: 'rescue',
          authProvider: UserAuthProvider.builtin,
          role: UserRole.admin,
          workspaceAccess: { all: true, grants: [] },
        }),
        makeUser({ id: 'admin', role: UserRole.admin }),
      ],
      managedRoleProviders: [UserAuthProvider.oidc],
      managedWorkspaceAccessProviders: [UserAuthProvider.oidc],
    });
    await user.click(await screen.findByTestId('user-actions-rescue'));
    expect(screen.queryByRole('menuitem', { name: 'Disable' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
    expect(
      screen.getByRole('menuitem', { name: 'Reset password' })
    ).toBeVisible();
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(await screen.findByRole('dialog')).toBeVisible();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('does not overwrite unchanged access on a rename', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(
      <ConfigContext.Provider value={makeConfig()}>
        <AppBarContext.Provider value={appBarValue}>
          <UserFormModal
            open
            user={makeUser({
              authProvider: UserAuthProvider.builtin,
              workspaceAccess: { all: true, grants: [] },
            })}
            onClose={() => undefined}
            onSuccess={() => undefined}
          />
        </AppBarContext.Provider>
      </ConfigContext.Provider>
    );

    expect(screen.getByRole('combobox', { name: 'Role' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(request.body as string)).toEqual({
      username: 'oidc-user@example.com',
    });
  });

  it('clears managed user state when a node refresh fails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          users: [makeUser()],
          oidcWorkspaceAccessSyncEnabled: true,
          managedRoleProviders: [UserAuthProvider.oidc],
          managedWorkspaceAccessProviders: [UserAuthProvider.oidc],
        }),
      })
      .mockResolvedValueOnce({ ok: false });
    vi.stubGlobal('fetch', fetchMock);

    const view = render(
      <MemoryRouter>
        <ConfigContext.Provider value={makeConfig()}>
          <AppBarContext.Provider value={appBarValue}>
            <UsersPage />
          </AppBarContext.Provider>
        </ConfigContext.Provider>
      </MemoryRouter>
    );

    expect(await screen.findByText('Managed by SSO')).toBeVisible();

    view.rerender(
      <MemoryRouter>
        <ConfigContext.Provider value={makeConfig()}>
          <AppBarContext.Provider
            value={{ ...appBarValue, selectedRemoteNode: 'remote-a' }}
          >
            <UsersPage />
          </AppBarContext.Provider>
        </ConfigContext.Provider>
      </MemoryRouter>
    );

    expect(await screen.findByText('Failed to fetch users')).toBeVisible();
    expect(screen.queryByText('oidc-user@example.com')).not.toBeInTheDocument();
    expect(screen.queryByText('Managed by SSO')).not.toBeInTheDocument();
  });

  it('keeps identity fields editable while omitting managed access from PATCH', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    const onSuccess = vi.fn();
    const user = userEvent.setup();

    render(
      <ConfigContext.Provider value={makeConfig()}>
        <AppBarContext.Provider value={appBarValue}>
          <UserFormModal
            open
            user={makeUser({
              workspaceAccess: {
                all: false,
                grants: [
                  { workspace: 'future-workspace', role: UserRole.developer },
                ],
              },
            })}
            managedRoleProviders={[UserAuthProvider.oidc]}
            managedWorkspaceAccessProviders={[UserAuthProvider.oidc]}
            onClose={() => undefined}
            onSuccess={onSuccess}
          />
        </AppBarContext.Provider>
      </ConfigContext.Provider>
    );

    expect(screen.getByLabelText('Role managed by SSO')).toHaveTextContent(
      'viewer'
    );
    expect(screen.getByText('future-workspace')).toBeVisible();
    expect(screen.getByText('Workspace not currently available')).toBeVisible();

    const username = screen.getByLabelText('Username');
    await user.clear(username);
    await user.type(username, 'renamed@example.com');
    await user.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(request.method).toBe('PATCH');
    expect(JSON.parse(request.body as string)).toEqual({
      username: 'renamed@example.com',
    });
    expect(onSuccess).toHaveBeenCalledOnce();
  });

  it('keeps workspace access editable when only the OIDC role is managed', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    const onSuccess = vi.fn();
    const user = userEvent.setup();

    render(
      <ConfigContext.Provider value={makeConfig()}>
        <AppBarContext.Provider value={appBarValue}>
          <UserFormModal
            open
            user={makeUser()}
            managedRoleProviders={[UserAuthProvider.oidc]}
            managedWorkspaceAccessProviders={[]}
            onClose={() => undefined}
            onSuccess={onSuccess}
          />
        </AppBarContext.Provider>
      </ConfigContext.Provider>
    );

    expect(screen.getByLabelText('Role managed by SSO')).toHaveTextContent(
      'viewer'
    );
    expect(screen.getByText('Role managed by SSO')).toBeVisible();
    expect(screen.getByText('payments')).toBeVisible();

    const username = screen.getByLabelText('Username');
    await user.clear(username);
    await user.type(username, 'renamed@example.com');
    await user.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(request.body as string)).toEqual({
      username: 'renamed@example.com',
    });
    expect(onSuccess).toHaveBeenCalledOnce();
  });

  // While projects are on, a user may have roles in single projects only.
  it('assigns a role in one project and no server-wide role', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    const project = (name: string, displayName: string) => ({
      name,
      displayName,
      createdAt: '2026-01-01T00:00:00Z',
      state: ProjectState.active,
      role: UserRole.admin,
    });

    render(
      <ConfigContext.Provider value={makeConfig()}>
        <AppBarContext.Provider value={appBarValue}>
          <ProjectContext.Provider
            value={{
              enabled: true,
              projects: [
                project('payments', 'Payments'),
                project('infra', 'Infrastructure'),
              ],
              loaded: true,
              error: null,
              project: 'payments',
              selectProject: () => undefined,
              refresh: () => undefined,
            }}
          >
            <UserFormModal
              open
              user={makeUser({
                username: 'alice',
                workspaceAccess: { all: true, grants: [] },
              })}
              onClose={() => undefined}
              onSuccess={() => undefined}
            />
          </ProjectContext.Provider>
        </AppBarContext.Provider>
      </ConfigContext.Provider>
    );

    await user.click(
      screen.getByRole('combobox', { name: 'Server-wide role' })
    );
    await user.click(
      screen.getByRole('option', { name: 'None, project roles only' })
    );
    await user.click(screen.getByRole('button', { name: 'Update' }));
    expect(
      screen.getByText(
        'Choose a server-wide role or a role in at least one project.'
      )
    ).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole('checkbox', { name: 'Payments' }));
    await user.click(
      screen.getByRole('combobox', { name: 'Payments Project roles' })
    );
    await user.click(screen.getByRole('option', { name: 'Developer' }));
    await user.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(request.body as string)).toEqual({
      username: 'alice',
      role: UserRole.viewer,
      workspaceAccess: { all: false, grants: [] },
      projectGrants: [{ project: 'payments', role: UserRole.developer }],
    });
  });

  // An edit leaves out the access it did not change, so a revocation made
  // since the form opened stays, and so do the workspace grants it hides.
  it('keeps the access of a user it edits', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(
      <ConfigContext.Provider value={makeConfig()}>
        <AppBarContext.Provider value={appBarValue}>
          <ProjectContext.Provider
            value={{
              enabled: true,
              projects: [],
              loaded: true,
              error: null,
              project: 'payments',
              selectProject: () => undefined,
              refresh: () => undefined,
            }}
          >
            <UserFormModal
              open
              user={makeUser({
                authProvider: UserAuthProvider.builtin,
                projectGrants: [
                  { project: 'payments', role: UserRole.operator },
                ],
              })}
              onClose={() => undefined}
              onSuccess={() => undefined}
            />
          </ProjectContext.Provider>
        </AppBarContext.Provider>
      </ConfigContext.Provider>
    );

    await user.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(request.body as string)).toEqual({
      username: 'oidc-user@example.com',
    });
  });

  // A user limited to workspaces has no role the editor shows, but an edit
  // that leaves access alone is still saved.
  it('saves a rename of a user limited to workspaces', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(
      <ConfigContext.Provider value={makeConfig()}>
        <AppBarContext.Provider value={appBarValue}>
          <ProjectContext.Provider
            value={{
              enabled: true,
              projects: [],
              loaded: true,
              error: null,
              project: 'payments',
              selectProject: () => undefined,
              refresh: () => undefined,
            }}
          >
            <UserFormModal
              open
              user={makeUser({ authProvider: UserAuthProvider.builtin })}
              onClose={() => undefined}
              onSuccess={() => undefined}
            />
          </ProjectContext.Provider>
        </AppBarContext.Provider>
      </ConfigContext.Provider>
    );

    await user.type(screen.getByLabelText('Username'), '2');
    await user.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(request.body as string)).toEqual({
      username: 'oidc-user@example.com2',
    });
  });

  // A role set by SSO stays, but local access may still drop it server-wide.
  it('lets an SSO role apply to granted projects only', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(
      <ConfigContext.Provider value={makeConfig()}>
        <AppBarContext.Provider value={appBarValue}>
          <ProjectContext.Provider
            value={{
              enabled: true,
              projects: [],
              loaded: true,
              error: null,
              project: 'payments',
              selectProject: () => undefined,
              refresh: () => undefined,
            }}
          >
            <UserFormModal
              open
              user={makeUser({
                workspaceAccess: { all: true, grants: [] },
                projectGrants: [
                  { project: 'payments', role: UserRole.operator },
                ],
              })}
              managedRoleProviders={[UserAuthProvider.oidc]}
              managedWorkspaceAccessProviders={[]}
              onClose={() => undefined}
              onSuccess={() => undefined}
            />
          </ProjectContext.Provider>
        </AppBarContext.Provider>
      </ConfigContext.Provider>
    );

    await user.click(
      screen.getByRole('combobox', { name: 'Server-wide role' })
    );
    expect(
      screen.getAllByRole('option').map((option) => option.textContent)
    ).toEqual(['None, project roles only', 'Viewer']);
    await user.click(
      screen.getByRole('option', { name: 'None, project roles only' })
    );
    await user.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const body = JSON.parse(request.body as string);
    expect(body).not.toHaveProperty('role');
    expect(body.workspaceAccess).toEqual({ all: false, grants: [] });
  });

  it('renders proxy authorization as read-only when managed', () => {
    render(
      <ConfigContext.Provider value={makeConfig()}>
        <AppBarContext.Provider value={appBarValue}>
          <UserFormModal
            open
            user={makeUser({
              authProvider: UserAuthProvider.proxy,
              username: 'proxy-user',
            })}
            managedRoleProviders={[UserAuthProvider.proxy]}
            managedWorkspaceAccessProviders={[UserAuthProvider.proxy]}
            onClose={() => undefined}
            onSuccess={() => undefined}
          />
        </AppBarContext.Provider>
      </ConfigContext.Provider>
    );

    expect(screen.getByLabelText('Role managed by Proxy')).toBeVisible();
    expect(screen.getByText('Managed by Proxy')).toBeVisible();
  });
});
