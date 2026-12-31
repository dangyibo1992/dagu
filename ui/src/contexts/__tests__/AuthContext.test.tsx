// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { waitFor } from '@testing-library/react';
import { renderHook } from '@/test/renderHook';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectState, UserRole } from '@/api/v1/schema';
import {
  AuthProvider,
  TOKEN_KEY,
  useAuth,
  useCanAccessGitSync,
  useCanExecute,
  useCanExecuteForWorkspace,
  useCanManageAPIKeys,
  useCanManageViews,
  useCanManageWebhooks,
  useCanTestNodes,
  useCanViewAuditLogs,
  useCanWrite,
  useCanWriteCalendars,
  useCanWriteForWorkspace,
  useCanWriteGitSync,
  useCanWriteWorkspaceSettings,
  useWorkspaceWriteCheck,
} from '../AuthContext';
import { RemoteNodeProvider } from '../RemoteNodeContext';
import { type Config, ConfigContext } from '../ConfigContext';
import { ProjectContext, type ProjectContextValue } from '../ProjectContext';

function renderExecuteChecks(runDags: boolean) {
  const config = {
    apiURL: '/api/v1',
    authMode: 'builtin',
    setupRequired: false,
    permissions: { writeDags: true, runDags },
  } as unknown as Config;
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <ConfigContext.Provider value={config}>
      <AuthProvider>{children}</AuthProvider>
    </ConfigContext.Provider>
  );
  return renderHook(
    () => ({
      user: useAuth().user,
      canExecute: useCanExecute(),
      canExecuteForWorkspace: useCanExecuteForWorkspace(''),
    }),
    { wrapper }
  );
}

describe('execute permission hooks', () => {
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  // The server refuses runs when the run_dags permission is off, whatever
  // the user's role, so execute controls must follow it in builtin auth too.
  it.each([
    { runDags: true, expected: true },
    { runDags: false, expected: false },
  ])(
    'returns $expected for an operator when runDags is $runDags',
    async ({ runDags, expected }) => {
      localStorage.setItem(TOKEN_KEY, 'token');
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify({
              user: { id: 'user-1', username: 'op', role: UserRole.operator },
            }),
            { status: 200 }
          )
        )
      );

      const { result } = renderExecuteChecks(runDags);

      await waitFor(() => expect(result.current.user).not.toBeNull());
      expect(result.current.canExecute).toBe(expected);
      expect(result.current.canExecuteForWorkspace).toBe(expected);
    }
  );
});

// Nodes and webhooks are kept per project, so the server checks the role in
// the project, which a grant may raise above the server-wide one.
describe('write permission hooks', () => {
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  // The server refuses DAG and Wiki changes when the write_dags permission
  // is off, whatever the user's role, so write controls must follow it in
  // builtin auth too. Workspace settings take the role alone.
  it.each([
    { writeDags: true, expected: true },
    { writeDags: false, expected: false },
  ])(
    'returns $expected for a developer when writeDags is $writeDags',
    async ({ writeDags, expected }) => {
      localStorage.setItem(TOKEN_KEY, 'token');
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify({
              user: { id: 'user-1', username: 'dev', role: UserRole.developer },
            }),
            { status: 200 }
          )
        )
      );
      const config = {
        apiURL: '/api/v1',
        authMode: 'builtin',
        setupRequired: false,
        permissions: { writeDags, runDags: true },
      } as unknown as Config;
      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <ConfigContext.Provider value={config}>
          <AuthProvider>{children}</AuthProvider>
        </ConfigContext.Provider>
      );

      const { result } = renderHook(
        () => ({
          user: useAuth().user,
          canWrite: useCanWrite(),
          canWriteForWorkspace: useCanWriteForWorkspace(''),
          canWriteChecked: useWorkspaceWriteCheck()(''),
          canWriteGitSync: useCanWriteGitSync(),
          canWriteWorkspaceSettings: useCanWriteWorkspaceSettings(''),
        }),
        { wrapper }
      );

      await waitFor(() => expect(result.current.user).not.toBeNull());
      expect(result.current.canWrite).toBe(expected);
      expect(result.current.canWriteForWorkspace).toBe(expected);
      expect(result.current.canWriteChecked).toBe(expected);
      expect(result.current.canWriteGitSync).toBe(expected);
      expect(result.current.canWriteWorkspaceSettings).toBe(true);
    }
  );
});

describe('project-scoped permission hooks', () => {
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  /** Renders hooks for a user whose role in the selected project, projectName, is projectRole. */
  function renderInProject<T>(
    user: Record<string, unknown>,
    projectRole: UserRole,
    hooks: () => T,
    projectName = 'ops',
    permissions?: string[],
    remoteNode = 'local'
  ) {
    localStorage.setItem(
      TOKEN_KEY,
      permissions
        ? 'test.' +
            btoa(JSON.stringify({ ops_permissions: permissions })) +
            '.sig'
        : 'token'
    );
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ user }), { status: 200 })
        )
    );
    const config = {
      apiURL: '/api/v1',
      authMode: 'builtin',
      setupRequired: false,
      permissions: { writeDags: true, runDags: true },
    } as unknown as Config;
    const projects: ProjectContextValue = {
      enabled: true,
      projects: [
        {
          name: projectName,
          displayName: projectName,
          createdAt: '2026-01-01T00:00:00Z',
          state: ProjectState.active,
          role: projectRole,
        },
      ],
      loaded: true,
      error: null,
      project: projectName,
      selectProject: vi.fn(),
      refresh: vi.fn(),
    };
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ConfigContext.Provider value={config}>
        <ProjectContext.Provider value={projects}>
          <RemoteNodeProvider remoteNode={remoteNode}>
            <AuthProvider>{children}</AuthProvider>
          </RemoteNodeProvider>
        </ProjectContext.Provider>
      </ConfigContext.Provider>
    );
    return renderHook(() => ({ user: useAuth().user, ...hooks() }), {
      wrapper,
    });
  }

  it.each([
    [UserRole.viewer, UserRole.manager, 'local', true],
    [UserRole.admin, UserRole.viewer, 'local', true],
    [UserRole.manager, UserRole.viewer, 'local', false],
    [UserRole.developer, UserRole.developer, 'local', false],
    [UserRole.viewer, UserRole.manager, 'edge', false],
    [UserRole.admin, UserRole.manager, 'edge', true],
  ] as const)(
    'checks audit access for server %s and project %s on %s',
    async (role, projectRole, node, allowed) => {
      const { result } = renderInProject(
        { id: 'u', role },
        projectRole,
        () => ({ audit: useCanViewAuditLogs() }),
        'ops',
        undefined,
        node
      );
      await waitFor(() => expect(result.current.user).not.toBeNull());
      expect(result.current.audit).toBe(allowed);
    }
  );

  it.each([
    { all: true, projectRole: UserRole.viewer, write: true, run: true },
    { all: false, projectRole: UserRole.viewer, write: false, run: false },
    { all: false, projectRole: UserRole.operator, write: false, run: true },
    { all: false, projectRole: UserRole.manager, write: true, run: true },
  ])(
    'keeps custom actions within project grants (all=$all, role=$projectRole)',
    async ({ all, projectRole, write, run }) => {
      const { result } = renderInProject(
        {
          id: 'sso',
          role: UserRole.viewer,
          workspaceAccess: { all, grants: [] },
        },
        projectRole,
        () => ({
          write: useCanWrite(),
          run: useCanExecute(),
          edit: useCanWriteForWorkspace('jobs'),
          execute: useCanExecuteForWorkspace('jobs'),
          remove: useCanWriteForWorkspace('jobs', 'delete'),
          calendars: useCanWriteCalendars(),
          sync: useCanAccessGitSync(),
          syncWrite: useCanWriteGitSync(),
          keys: useCanManageAPIKeys(),
          audit: useCanViewAuditLogs(),
          webhooks: useCanManageWebhooks(),
          views: useCanManageViews(),
          settings: useCanWriteWorkspaceSettings('jobs'),
        }),
        'ops',
        ['edit', 'execute', 'calendars']
      );
      await waitFor(() => expect(result.current.user).not.toBeNull());
      expect(result.current).toMatchObject({
        write,
        run,
        edit: write,
        execute: run,
        remove: false,
        calendars: true,
        sync: false,
        syncWrite: false,
        keys: false,
        audit: false,
        webhooks: false,
        views: false,
        settings: false,
      });
    }
  );

  it('read the role in the selected project', async () => {
    const { result } = renderInProject(
      { id: 'user-1', username: 'v', role: UserRole.viewer },
      UserRole.developer,
      () => ({ webhooks: useCanManageWebhooks(), nodes: useCanTestNodes() })
    );

    await waitFor(() => expect(result.current.user).not.toBeNull());
    expect(result.current.webhooks).toBe(true);
    expect(result.current.nodes).toBe(true);
  });

  // After migration, a user once limited to workspaces has only grants:
  // the selected project's role decides git sync, as the server checks it.
  it.each([
    { projectRole: UserRole.developer, write: true },
    { projectRole: UserRole.viewer, write: false },
  ])(
    'let a $projectRole grant read git sync, and pull and push: $write',
    async ({ projectRole, write }) => {
      const { result } = renderInProject(
        {
          id: 'user-1',
          username: 'grantee',
          role: UserRole.viewer,
          workspaceAccess: { all: false, grants: [] },
        },
        projectRole,
        () => ({
          read: useCanAccessGitSync(),
          write: useCanWriteGitSync(),
        })
      );

      await waitFor(() => expect(result.current.user).not.toBeNull());
      expect(result.current.read).toBe(true);
      expect(result.current.write).toBe(write);
    }
  );

  // A manager of a project manages the API keys limited to the projects
  // they manage, as the server allows.
  it.each([
    { projectRole: UserRole.manager, manage: true },
    { projectRole: UserRole.developer, manage: false },
  ])(
    'let a $projectRole grant manage API keys: $manage',
    async ({ projectRole, manage }) => {
      const { result } = renderInProject(
        {
          id: 'user-1',
          username: 'grantee',
          role: UserRole.viewer,
          workspaceAccess: { all: false, grants: [] },
        },
        projectRole,
        () => ({ manage: useCanManageAPIKeys() })
      );

      await waitFor(() => expect(result.current.user).not.toBeNull());
      expect(result.current.manage).toBe(manage);
    }
  );

  // Saved views belong to the project, so its developers change them.
  it.each([
    { projectRole: UserRole.developer, manage: true },
    { projectRole: UserRole.operator, manage: false },
  ])(
    'let a $projectRole grant manage saved views: $manage',
    async ({ projectRole, manage }) => {
      const { result } = renderInProject(
        {
          id: 'user-1',
          username: 'grantee',
          role: UserRole.viewer,
          workspaceAccess: { all: false, grants: [] },
        },
        projectRole,
        () => ({ manage: useCanManageViews() })
      );

      await waitFor(() => expect(result.current.user).not.toBeNull());
      expect(result.current.manage).toBe(manage);
    }
  );

  // Migration keeps a view saved for a workspace in the default project,
  // where the workspace's developer has only the viewer grant it adds.
  it("let a workspace's developer manage its view in the default project", async () => {
    const { result } = renderInProject(
      {
        id: 'user-1',
        username: 'grantee',
        role: UserRole.viewer,
        workspaceAccess: {
          all: false,
          grants: [{ workspace: 'ops', role: UserRole.developer }],
        },
      },
      UserRole.viewer,
      () => ({
        scoped: useCanManageViews('ops'),
        unscoped: useCanManageViews(),
      }),
      'default'
    );

    await waitFor(() => expect(result.current.user).not.toBeNull());
    expect(result.current.scoped).toBe(true);
    expect(result.current.unscoped).toBe(false);
  });
});

describe('AuthProvider in a desktop session', () => {
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('loads the desktop user without a token and stores none', async () => {
    vi.stubGlobal('daguDesktop', {
      openEventSource: vi.fn(),
      openWebSocket: vi.fn(),
    });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          user: { id: 'user-1', username: 'alice', role: UserRole.admin },
        }),
        { status: 200, headers: { 'Dagu-Desktop-Generation': 'g1' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderExecuteChecks(true);

    await waitFor(() => expect(result.current.user?.username).toBe('alice'));
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/v1/auth/me');
    expect(new Headers(init.headers).has('Authorization')).toBe(false);
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });
});
