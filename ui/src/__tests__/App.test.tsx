// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { act, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Config } from '@/contexts/ConfigContext';
import { AppBarContext } from '@/contexts/AppBarContext';
import { ProjectState, UserRole } from '@/api/v1/schema';
import { ProjectSelector } from '@/components/project/ProjectSelector';
import { useProjects } from '@/contexts/ProjectContext';
import App from '../App';
import { useWorkflowOverlay } from '@/features/peek/WorkflowOverlay';
import userEvent from '@/test/userEvent';
import { useLocation } from 'react-router-dom';
import { preloadStaticCatalogs } from '@/test/catalogs';
import { TOKEN_KEY } from '@/lib/authSession';

preloadStaticCatalogs();

const {
  clientMock,
  clientGetMock,
  overviewImportError,
  pageRenders,
  useQueryMock,
} = vi.hoisted(() => {
  const clientGetMock = vi.fn();
  return {
    clientGetMock,
    overviewImportError: { current: false },
    // The renders of the workflow list, and the runs of its title effect.
    pageRenders: { dags: 0, titles: 0 },
    useQueryMock: vi.fn(),
    clientMock: {
      GET: clientGetMock,
      POST: vi.fn(),
      DELETE: vi.fn(),
    },
  };
});

vi.hoisted(() => {
  vi.stubGlobal('getConfig', () => ({
    apiURL: '/api/v1',
    basePath: '/',
    version: 'test',
  }));
});

vi.mock('@/hooks/api', () => ({
  useClient: () => clientMock,
  useQuery: useQueryMock,
}));

vi.mock('../layouts/Layout', () => ({
  default: ({ children }: { children: React.ReactNode }) => {
    const { selectRemoteNode } = React.useContext(AppBarContext);
    const overlay = useWorkflowOverlay();
    const { enabled: projectsEnabled } = useProjects();
    return (
      <main>
        {projectsEnabled && <ProjectSelector />}
        <button onClick={() => selectRemoteNode('remote')}>
          Select remote
        </button>
        <button onClick={() => overlay?.open({ dag: 'etl' })}>Open etl</button>
        <button onClick={() => overlay?.setSequence([{ dag: 'etl' }])}>
          List rows
        </button>
        {children}
      </main>
    );
  },
}));

vi.mock('../pages/administration', () => ({
  default: () => <h1>Administration</h1>,
}));
vi.mock('../pages/api-keys', () => ({ default: () => <h1>API Keys</h1> }));
vi.mock('../pages/api-docs', () => ({ default: () => <h1>API Docs</h1> }));
vi.mock('../pages/audit-logs', () => ({
  default: () => <h1>Audit Logs</h1>,
}));
vi.mock('../pages/base-config', () => ({
  default: () => <h1>Base Config</h1>,
}));
vi.mock('../pages/dag-runs', () => ({ default: () => <h1>DAG Runs</h1> }));
vi.mock('../pages/dag-runs/dag-run', () => ({
  default: () => <h1>DAG Run Details</h1>,
}));
// The workflow list sets its title as the pages do, and reads its location.
vi.mock('../pages/dags', () => ({
  default: function DAGsPage() {
    pageRenders.dags++;
    useLocation();
    const appBar = React.useContext(AppBarContext);
    React.useEffect(() => {
      pageRenders.titles++;
      appBar.setTitle('Workflows');
    }, [appBar]);
    return <h1>DAGs</h1>;
  },
}));
vi.mock('../pages/dags/dag', () => ({
  default: function DAGDetailsPage() {
    const { setTitle } = React.useContext(AppBarContext);
    React.useEffect(() => {
      setTitle('etl');
    }, [setTitle]);
    return <h1>DAG Details</h1>;
  },
}));
vi.mock('../pages/wiki', () => ({ default: () => <h1>Wiki</h1> }));
vi.mock('../pages/event-logs', () => ({
  default: () => <h1>Event Logs</h1>,
}));
vi.mock('../pages/git-sync', () => ({ default: () => <h1>Git Sync</h1> }));
vi.mock('../pages/home', () => ({ default: () => <h1>Home</h1> }));
vi.mock('../pages/integrations', () => ({
  default: () => <h1>Integrations</h1>,
}));
vi.mock('../pages/notification-channels', () => ({
  default: () => <h1>Notification Channels</h1>,
}));
vi.mock('../pages/notification-rules', () => ({
  default: () => <h1>Notification Rules</h1>,
}));
vi.mock('../pages/notifications', () => ({
  default: () => <h1>Notifications</h1>,
}));
vi.mock('../pages/overview', () => {
  if (overviewImportError.current) {
    throw new Error('Loading chunk failed');
  }
  return { default: () => <h1>Overview</h1> };
});
vi.mock('../pages/views', () => ({ default: () => <h1>View</h1> }));
vi.mock('../pages/profiles', () => ({
  default: () => <h1>Profiles &amp; Secrets</h1>,
}));
vi.mock('../pages/queues', () => ({ default: () => <h1>Queues</h1> }));
vi.mock('../pages/queues/queue', () => ({
  default: () => {
    const { setTitle } = React.useContext(AppBarContext);
    React.useEffect(() => {
      setTitle('Queue name is missing.');
    }, [setTitle]);
    return <h1>Queue Details</h1>;
  },
}));
vi.mock('../pages/search', () => ({
  default: () => {
    const { setTitle } = React.useContext(AppBarContext);
    React.useEffect(() => {
      setTitle('Search');
    }, [setTitle]);
    return <h1>Search</h1>;
  },
}));
vi.mock('../pages/setup', () => ({ default: () => <h1>Setup</h1> }));
vi.mock('../pages/artifacts', () => ({
  default: () => {
    const { setTitle } = React.useContext(AppBarContext);
    React.useEffect(() => {
      setTitle('Artifacts');
    }, [setTitle]);
    return <h1>Artifacts</h1>;
  },
}));
vi.mock('../pages/system-status', () => ({
  default: () => <h1>System Status</h1>,
}));
vi.mock('../pages/terminal', () => ({ default: () => <h1>Terminal</h1> }));
vi.mock('../pages/remote-nodes', () => ({
  default: () => <h1>Remote Nodes</h1>,
}));
vi.mock('../pages/administration/sso-users', () => ({
  default: () => <h1>Delegated users</h1>,
}));
vi.mock('../pages/users', () => ({ default: () => <h1>Users</h1> }));
vi.mock('../pages/calendars', () => ({ default: () => <h1>Calendars</h1> }));
vi.mock('../pages/webhooks', () => ({ default: () => <h1>Webhooks</h1> }));

function makeConfig(overrides: Partial<Config> = {}): Config {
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
    authMode: 'none',
    setupRequired: false,
    oidcEnabled: false,
    oidcButtonLabel: '',
    proxyEnabled: false,
    proxyButtonLabel: '',
    terminalEnabled: true,
    gitSyncEnabled: true,
    updateAvailable: false,
    latestVersion: '',
    upgradeCommand: '',
    installMethod: 'binary',
    restartRequired: false,
    restartCommand: '',
    restartStopsRuns: false,
    restartCanKeepRuns: false,
    webUpgradeAvailable: false,
    permissions: {
      writeDags: true,
      runDags: true,
    },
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
      wikiDir: '',
      docsDir: '',
    },
    ...overrides,
  };
}

function renderAt(path: string, config = makeConfig()): void {
  window.history.pushState({}, '', path);
  render(<App config={config} />);
}

beforeEach(() => {
  // jsdom has no matchMedia; the workflow overlay reads reduced motion.
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  localStorage.clear();
  sessionStorage.clear();
  clientGetMock.mockReset();
  clientGetMock.mockResolvedValue({ data: { workspaces: [] } });
  useQueryMock.mockReset();
  useQueryMock.mockImplementation((_path, _params, options) => ({
    data: options?.fallbackData,
  }));
  overviewImportError.current = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        remoteNodes: [],
        type: 'object',
        properties: {},
      })
    )
  );
});

it.each([
  { permission: 'users', heading: 'Delegated users' },
  { permission: 'calendars', heading: 'Calendars' },
])(
  'opens the assigned local page for a $permission-only session',
  async ({ permission, heading }) => {
    localStorage.setItem('dagu-selected-remote-node', 'remote-host');
    localStorage.setItem(
      TOKEN_KEY,
      'test.' + btoa(JSON.stringify({ ops_permissions: [permission] })) + '.sig'
    );
    vi.mocked(fetch).mockImplementation(async (input) =>
      Response.json(
        String(input).endsWith('/auth/me')
          ? { user: { id: 'u1', username: 'u1', role: UserRole.viewer } }
          : { remoteNodes: [], type: 'object', properties: {} }
      )
    );
    renderAt(
      '/',
      makeConfig({ authMode: 'builtin', remoteNodes: 'local,remote-host' })
    );
    expect(await screen.findByRole('heading', { name: heading })).toBeVisible();
    expect(window.location.pathname).toBe('/' + permission);
  }
);

it.each([
  { role: UserRole.admin, heading: 'Users' },
  { role: UserRole.viewer, heading: 'Delegated users' },
])('routes legacy user links to the $role view', async ({ role, heading }) => {
  const claims = role === UserRole.admin ? {} : { ops_permissions: ['users'] };
  localStorage.setItem(
    TOKEN_KEY,
    'test.' + btoa(JSON.stringify(claims)) + '.sig'
  );
  vi.mocked(fetch).mockImplementation(async (input) =>
    Response.json(
      String(input).endsWith('/auth/me')
        ? { user: { id: 'u1', username: 'u1', role } }
        : { remoteNodes: [], type: 'object', properties: {} }
    )
  );
  renderAt('/sso-users', makeConfig({ authMode: 'builtin' }));
  expect(await screen.findByRole('heading', { name: heading })).toBeVisible();
  expect(window.location.pathname).toBe('/users');
});

it('loads the project picker on the first external login return', async () => {
  clientGetMock.mockResolvedValue({
    response: { status: 200 },
    data: {
      projects: ['default', 'ops'].map((name) => ({
        name,
        displayName: name,
        createdAt: '2026-01-01T00:00:00Z',
        state: ProjectState.active,
        role: UserRole.admin,
      })),
    },
  });
  vi.mocked(fetch).mockImplementation(async (input) =>
    Response.json(
      String(input).endsWith('/auth/me')
        ? { user: { username: 'oidc-admin', role: UserRole.admin } }
        : { remoteNodes: [], type: 'object', properties: {} }
    )
  );

  window.history.pushState(
    { usr: { from: { pathname: '/home' } } },
    '',
    '/login#token=callback-token'
  );
  render(
    <App
      config={makeConfig({
        authMode: 'builtin',
        oidcEnabled: true,
        projectsEnabled: true,
      })}
    />
  );

  const picker = await screen.findByRole('combobox', { name: 'Project' });
  await userEvent.click(picker);
  expect(screen.getByRole('option', { name: 'ops' })).toBeVisible();
  expect(window.location.hash).toBe('');
});

describe('App document title', () => {
  it('reflects the page title in the browser tab', async () => {
    renderAt('/search');

    await waitFor(() => {
      expect(document.title).toBe('Search - Dagu');
    });
  });

  it('reflects the artifacts page title in the browser tab', async () => {
    renderAt('/artifacts');

    await waitFor(() => {
      expect(document.title).toBe('Artifacts - Dagu');
    });
  });

  it('localizes the page title', async () => {
    localStorage.setItem('user_preferences', JSON.stringify({ locale: 'ja' }));
    renderAt('/search');

    await waitFor(() => {
      expect(document.title).toBe('検索 - Dagu');
    });
  });

  it('preserves user-defined page titles', async () => {
    localStorage.setItem('user_preferences', JSON.stringify({ locale: 'ja' }));
    renderAt('/queues/name%20is%20missing.');

    await waitFor(() => {
      expect(document.title).toBe('Queue name is missing. - Dagu');
    });
  });

  it('falls back to the configured title when a page sets none', async () => {
    renderAt('/queues', makeConfig({ title: 'Operations' }));

    expect(
      await screen.findByRole('heading', { name: 'Queues' })
    ).toBeVisible();
    expect(document.title).toBe('Operations');
  });
});

// A workflow shows over the page that opened it, and that page stays as it
// was. A title from the workflow page made both pages set theirs in turn.
describe('App workflow overlay', () => {
  async function renderWorkflows() {
    renderAt('/dags');
    await screen.findByRole('heading', { name: 'DAGs' });
    await waitFor(() => expect(document.title).toBe('Workflows - Dagu'));
    // The loads of the app at its start render the page too: they end first.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it('keeps the title of the page below', async () => {
    await renderWorkflows();
    const before = pageRenders.titles;

    await userEvent.click(screen.getByRole('button', { name: 'Open etl' }));

    expect(
      await screen.findByRole('heading', { name: 'DAG Details' })
    ).toBeInTheDocument();
    expect(document.title).toBe('Workflows - Dagu');
    expect(pageRenders.titles).toBe(before);
  });

  // The page asks for the same keys when it mounts, and finds them asked.
  it('asks for the workflow at the click', async () => {
    await renderWorkflows();

    await userEvent.click(screen.getByRole('button', { name: 'Open etl' }));

    const params = {
      params: { query: { remoteNode: 'local' }, path: { fileName: 'etl' } },
    };
    expect(useQueryMock).toHaveBeenCalledWith(
      '/dags/{fileName}',
      params,
      expect.anything()
    );
    expect(useQueryMock).toHaveBeenCalledWith(
      '/dags/{fileName}/spec',
      params,
      expect.anything()
    );
  });

  it('does not render the page below for a change of the overlay', async () => {
    await renderWorkflows();
    const before = pageRenders.dags;

    await userEvent.click(screen.getByRole('button', { name: 'List rows' }));

    expect(pageRenders.dags).toBe(before);
  });
});

describe('legacy Wiki routing', () => {
  it('preserves the path, query, and hash when redirecting from docs', async () => {
    renderAt('/docs/runbooks/deploy?workspace=ops#rollback');

    expect(await screen.findByRole('heading', { name: 'Wiki' })).toBeVisible();
    await waitFor(() => {
      expect(window.location.pathname).toBe('/wiki/runbooks/deploy');
      expect(window.location.search).toBe('?workspace=ops');
      expect(window.location.hash).toBe('#rollback');
    });
  });
});

describe('App local routes', () => {
  it.each([
    { path: '/notifications', heading: 'Notifications' },
    { path: '/notification-rules', heading: 'Notification Rules' },
    { path: '/notification-channels', heading: 'Notification Channels' },
  ])('allows $path', async ({ path, heading }) => {
    renderAt(path);

    expect(await screen.findByRole('heading', { name: heading })).toBeVisible();
  });

  it.each(['/incidents', '/incident-policies', '/incident-providers'])(
    'does not expose the removed route %s',
    async (path) => {
      renderAt(path);

      await waitFor(() => {
        expect(screen.getByText('Page not found')).toBeVisible();
      });
      expect(
        screen.queryByRole('heading', { name: 'Incidents' })
      ).not.toBeInTheDocument();
    }
  );

  it('opens local audit logs without polling for a subscription on node changes', async () => {
    renderAt(
      '/audit-logs',
      makeConfig({ authMode: 'basic', remoteNodes: 'local,remote' })
    );
    expect(
      await screen.findByRole('heading', { name: 'Audit Logs' })
    ).toBeVisible();
    await userEvent.click(
      screen.getByRole('button', { name: 'Select remote' })
    );
    expect(useQueryMock.mock.calls.map(([path]) => path)).not.toContain(
      '/license/status'
    );
  });

  it('opens project audit directly without granting access to server events', async () => {
    localStorage.setItem(TOKEN_KEY, 'token');
    clientGetMock.mockResolvedValue({
      response: { status: 200 },
      data: {
        projects: [
          {
            name: 'default',
            displayName: 'default',
            createdAt: '2026-01-01T00:00:00Z',
            state: ProjectState.active,
            role: UserRole.manager,
          },
        ],
      },
    });
    vi.mocked(fetch).mockImplementation(async (input) =>
      Response.json(
        String(input).endsWith('/auth/me')
          ? {
              user: { id: 'member', username: 'member', role: UserRole.viewer },
            }
          : { remoteNodes: [], type: 'object', properties: {} }
      )
    );
    renderAt(
      '/audit-logs',
      makeConfig({ authMode: 'builtin', projectsEnabled: true })
    );
    expect(
      await screen.findByRole('heading', { name: 'Audit Logs' })
    ).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Events' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Action history' })).toBeNull();
  });

  it('redirects the legacy secrets route to the secret refs section', async () => {
    renderAt('/secrets');

    expect(
      await screen.findByRole('heading', { name: 'Profiles & Secrets' })
    ).toBeVisible();
    expect(window.location.pathname).toBe('/profiles');
    expect(window.location.hash).toBe('#secret-refs');
  });

  it('removes the license route', async () => {
    renderAt('/license');
    expect(await screen.findByText('Page not found')).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'License' })).toBeNull();
  });
  it('opens remote nodes as a section of Settings', async () => {
    renderAt('/remote-nodes');

    expect(
      await screen.findByRole('heading', { name: 'Remote Nodes' })
    ).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeVisible();
    expect(window.location.pathname).toBe('/settings');
    expect(window.location.hash).toBe('#remote-nodes');
  });

  it('offers a reload when a lazy route chunk fails to load', async () => {
    overviewImportError.current = true;
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    renderAt('/');

    expect(
      await screen.findByRole('heading', { name: 'Unable to load this page' })
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeVisible();

    act(() => {
      window.history.pushState(null, '', '/search');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(
      await screen.findByRole('heading', { name: 'Search' })
    ).toBeVisible();
    consoleError.mockRestore();
  });
});

// Only an admin can list the remote nodes kept on the server; for anyone
// else the node selector keeps the nodes of the server configuration.
describe('App remote node names', () => {
  it.each([
    { role: UserRole.admin, listed: true },
    { role: UserRole.developer, listed: false },
  ])('lists them for a $role: $listed', async ({ role, listed }) => {
    localStorage.setItem(TOKEN_KEY, 'token');
    vi.mocked(fetch).mockImplementation(async (input) =>
      Response.json(
        String(input).endsWith('/auth/me')
          ? { user: { id: 'u1', username: 'u1', role } }
          : { remoteNodes: [], type: 'object', properties: {} }
      )
    );

    renderAt('/home', makeConfig({ authMode: 'builtin' }));

    await waitFor(() =>
      expect(
        vi
          .mocked(fetch)
          .mock.calls.some(([input]) => String(input).endsWith('/auth/me'))
      ).toBe(true)
    );
    const remoteNodeLists = () =>
      vi
        .mocked(fetch)
        .mock.calls.filter(([input]) =>
          String(input).includes('/remote-nodes')
        );
    if (listed) {
      await waitFor(() => expect(remoteNodeLists()).toHaveLength(1));
    } else {
      await screen.findByRole('heading', { name: 'Home' });
      expect(remoteNodeLists()).toHaveLength(0);
    }
  });
});

describe('App in a desktop session', () => {
  afterEach(() => {
    vi.stubGlobal('daguDesktop', undefined);
  });

  // The window offers no remote node, even one that the browser selected.
  it('keeps every request on the local node', async () => {
    vi.stubGlobal('daguDesktop', {
      openEventSource: vi.fn(),
      openWebSocket: vi.fn(),
    });
    localStorage.setItem('dagu-selected-remote-node', 'remote');

    renderAt('/home', makeConfig({ remoteNodes: 'local,remote' }));
    await userEvent.click(
      await screen.findByRole('button', { name: 'Select remote' })
    );

    await waitFor(() => expect(clientGetMock).toHaveBeenCalled());
    for (const [, init] of clientGetMock.mock.calls) {
      expect(init?.params?.query?.remoteNode).toBe('local');
    }
  });
});

it.each([UserRole.admin, UserRole.manager, UserRole.viewer, null])(
  'only allows admin access to unscoped audit logs (role %s)',
  async (role) => {
    if (role) {
      localStorage.setItem(TOKEN_KEY, 'token');
      vi.mocked(fetch).mockImplementation(async (input) =>
        Response.json(
          String(input).endsWith('/auth/me')
            ? { user: { id: 'u', username: 'u', role } }
            : { remoteNodes: [], type: 'object', properties: {} }
        )
      );
    }
    renderAt(
      '/audit-logs',
      makeConfig({ authMode: role ? 'builtin' : 'none' })
    );
    if (role === UserRole.admin) {
      expect(
        await screen.findByRole('heading', { name: 'Audit Logs' })
      ).toBeVisible();
      return;
    }
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(screen.queryByRole('heading', { name: 'Audit Logs' })).toBeNull();
  }
);
