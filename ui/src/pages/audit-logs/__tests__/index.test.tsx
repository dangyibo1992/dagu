// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProjectContext } from '@/contexts/ProjectContext';
import { ProjectState, UserRole } from '@/api/v1/schema';
import { auditDates } from '../AuditDates';
import { actionLabel, auditMetadata } from '../auditPresentation';
import { translate } from '@/i18n/messages';
import { AppBarContext } from '@/contexts/AppBarContext';
import { AuthProvider } from '@/contexts/AuthContext';
import { ConfigContext, type Config } from '@/contexts/ConfigContext';
import AuditLogsPage, { getQuickFilterValue } from '..';
import { AuditEntryDetailsDrawer } from '../AuditEntryDetailsDrawer';

vi.hoisted(() => {
  vi.stubGlobal('getConfig', () => ({
    apiURL: 'http://localhost/api/v1',
    basePath: '',
  }));
});

const auditEntry = {
  id: 'audit-001',
  timestamp: '2026-08-24T08:15:30Z',
  category: 'notification',
  action: 'notification_route_set_update',
  source: 'mcp',
  surface: 'mcp',
  result: 'succeeded',
  correlationId: 'corr-001',
  resourceType: 'notification_route_set',
  resourceId: 'route-alerts-critical',
  workspace: 'platform-team',
  credentialId: 'credential-001',
  credentialType: 'api_key',
  mcpTool: 'notification_route_set_update',
  userId: 'user-001',
  username: 'alice@example.com',
  details: JSON.stringify({ route: 'alerts-critical', changes: 2 }),
  ipAddress: '203.0.113.45',
};
const originalClipboard = Object.getOwnPropertyDescriptor(
  navigator,
  'clipboard'
);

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
    authMode: 'basic',
    setupRequired: false,
    oidcEnabled: false,
    oidcButtonLabel: '',
    proxyEnabled: false,
    proxyButtonLabel: '',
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
    },
  };
}

function renderPage(project = '', authMode: Config['authMode'] = 'basic') {
  return render(
    <ConfigContext.Provider value={{ ...makeConfig(), authMode }}>
      <AuthProvider>
        <AppBarContext.Provider
          value={{
            title: '',
            setTitle: () => undefined,
            remoteNodes: ['local'],
            setRemoteNodes: () => undefined,
            selectedRemoteNode: 'local',
            selectRemoteNode: () => undefined,
          }}
        >
          <ProjectContext.Provider
            value={{
              enabled: !!project,
              project,
              projects: project
                ? [
                    {
                      name: project,
                      displayName: 'Cloud Infra',
                      createdAt: '2026-01-01',
                      state: ProjectState.active,
                      role: UserRole.manager,
                    },
                  ]
                : [],
              loaded: true,
              error: null,
              refresh: vi.fn(),
              selectProject: vi.fn(),
            }}
          >
            <AuditLogsPage />
          </ProjectContext.Provider>
        </AppBarContext.Provider>
      </AuthProvider>
    </ConfigContext.Provider>
  );
}

function stubAuditResponse(entry = auditEntry) {
  const fetchMock = vi
    .fn()
    .mockImplementation(async () =>
      Response.json({ entries: [entry], total: 1 })
    );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('getQuickFilterValue', () => {
  it.each([
    ['mcp', 'mcp', 'mcp', 'all', 'mcp'],
    ['all', 'rest', 'rest_api', 'all', 'rest'],
    ['all', 'all', 'all', 'failed', 'failed'],
    ['all', 'all', 'all', 'denied', 'denied'],
    ['all', 'all', 'all', 'all', 'all'],
  ])(
    'derives %s/%s/%s/%s as %s',
    (category, source, surface, result, expected) => {
      expect(getQuickFilterValue(category, source, surface, result)).toBe(
        expected
      );
    }
  );
});

describe('AuditLogsPage', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });
    stubAuditResponse();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalClipboard) {
      Object.defineProperty(navigator, 'clipboard', originalClipboard);
    } else {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('distinguishes unavailable logging from an empty audit log', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({ message: 'not configured' }, { status: 503 })
    );
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Audit logging is disabled or unavailable on this server.'
    );
  });

  it('routes audit requests to the selected remote node', async () => {
    renderPage();

    await screen.findByText('notification_route_set_update');
    const requestUrl = vi.mocked(fetch).mock.calls[0]?.[0];
    expect((requestUrl as Request).url).toEqual(
      expect.stringContaining('remoteNode=local')
    );
  });

  it('does not read audit data when authentication is disabled', () => {
    renderPage('', 'none');
    expect(
      screen.getByText('You do not have permission to access this page.')
    ).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('localizes common actions, retains unknown codes and distinguishes rotation', () => {
    const t = (key: Parameters<typeof translate>[1]) => translate('zh-CN', key);
    expect(actionLabel('setup_admin', t)).toBe('初始化管理员');
    expect(actionLabel('login', t)).toBe('登录');
    expect(actionLabel('secret_update', t)).not.toBe(
      actionLabel('secret_value_write', t)
    );
    expect(actionLabel('unregistered', t)).toBe('unregistered');
    expect(
      auditMetadata({ ...auditEntry, action: 'login', resourceId: undefined })
        .target
    ).toBe(auditEntry.username);
  });

  it('drops the project selector and old data on a switch to global scope', async () => {
    const mock = stubAuditResponse();
    renderPage('infra');
    await screen.findByText(auditEntry.action);
    const query = () =>
      new URL(mock.mock.calls[mock.mock.calls.length - 1]![0].url).searchParams;
    expect(query().get('project')).toBe('infra');
    expect(query().has('globalOnly')).toBe(false);
    mock.mockResolvedValueOnce(
      Response.json({ message: 'denied' }, { status: 403 })
    );
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Audit scope' }), {
      key: 'ArrowDown',
    });
    fireEvent.click(await screen.findByRole('option', { name: 'Global' }));
    await screen.findByRole('alert');
    expect(query().get('globalOnly')).toBe('true');
    expect(query().has('project')).toBe(false);
    expect(screen.queryByText(auditEntry.action)).not.toBeInTheDocument();
  });
  it('traces an approval across dates without crossing the current project', async () => {
    const mock = stubAuditResponse({
      ...auditEntry,
      action: 'dag_step_approve',
      source: 'feishu',
      resourceId: 'prod-patch',
      details: JSON.stringify({ dag_run_id: 'run-7261', step_name: 'gate' }),
    });
    renderPage('infra');
    fireEvent.click(await screen.findByText('Approve step'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('run-7261')).toBeInTheDocument();
    expect(within(dialog).getByText('gate')).toBeInTheDocument();
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'View related actions' })
    );
    await waitFor(() => expect(mock).toHaveBeenCalledTimes(2));
    const query = new URL(mock.mock.calls[1]![0].url).searchParams;
    expect(query.get('correlationId')).toBe('corr-001');
    expect(query.get('project')).toBe('infra');
    expect(query.has('startTime')).toBe(false);
    expect(query.get('offset')).toBe('0');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('debounces a combined search and resets pagination', async () => {
    const mock = stubAuditResponse();
    mock.mockResolvedValueOnce(
      Response.json({ entries: [auditEntry], total: 51 })
    );
    renderPage('infra');
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
    await waitFor(() => expect(mock).toHaveBeenCalledTimes(2));
    const input = screen.getByRole('searchbox');
    fireEvent.change(input, { target: { value: 'al' } });
    fireEvent.change(input, { target: { value: ' alice ' } });
    await waitFor(() => expect(mock).toHaveBeenCalledTimes(3));
    const query = new URL(mock.mock.calls[2]![0].url).searchParams;
    expect(query.get('project')).toBe('infra');
    expect(query.get('search')).toBe('alice');
    expect(query.get('offset')).toBe('0');
  });
  it('validates date ranges in the configured timezone', () => {
    expect(auditDates('date', 28800, '2026-12-30')).toMatchObject({
      startTime: '2026-12-29T16:00:00.000Z',
      endTime: '2026-12-30T16:00:00.000Z',
    });
    expect(
      auditDates('custom', 0, '2026-12-30T10:59:57', '2026-12-30T10:59:59')
        ?.endTime
    ).toBe('2026-12-30T11:00:00.000Z');
    expect(auditDates('custom', 0, '2026-12-30', '2026-12-29')).toBeNull();
    expect(auditDates('custom', 0, 'bad', '2026-12-29')).toBeNull();
  });
  it('opens a complete audit entry from the table', async () => {
    renderPage();

    await screen.findByText('notification_route_set_update');
    fireEvent.click(
      screen.getByRole('button', {
        name: 'View details for notification_route_set_update',
      })
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Audit entry',
    });
    expect(within(dialog).getByText('audit-001')).toBeInTheDocument();
    expect(
      within(dialog).getByText('route-alerts-critical')
    ).toBeInTheDocument();
    expect(within(dialog).getByText('credential-001')).toBeInTheDocument();
    expect(within(dialog).getByText('203.0.113.45')).toBeInTheDocument();
    expect(
      within(dialog).getByText(/"route": "alerts-critical"/)
    ).toBeInTheDocument();
  });

  it('names the project of an action in a project', async () => {
    stubAuditResponse({
      ...auditEntry,
      workspace: 'platform-team',
      projectId: 'f3a1c2d4-0000-4000-8000-000000000001',
      project: 'payments',
    } as typeof auditEntry);
    renderPage();

    const row = (
      await screen.findByText('notification_route_set_update')
    ).closest('tr') as HTMLElement;
    expect(within(row).getByText('payments')).toBeInTheDocument();
    expect(within(row).queryByText('platform-team')).not.toBeInTheDocument();

    fireEvent.click(row);
    const dialog = await screen.findByRole('dialog', {
      name: 'Audit entry',
    });
    const label = within(dialog).getByText('Project');
    expect(label.nextElementSibling).toHaveTextContent('payments');
  });

  it('shows and copies the complete raw audit entry', async () => {
    renderPage();

    await screen.findByText('notification_route_set_update');
    fireEvent.click(
      screen.getByRole('button', {
        name: 'View details for notification_route_set_update',
      })
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Audit entry',
    });
    fireEvent.click(within(dialog).getByRole('tab', { name: 'Raw JSON' }));

    expect(within(dialog).getByText(/"id": "audit-001"/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy JSON' }));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      JSON.stringify(auditEntry, null, 2)
    );
  });

  // The Copied label belongs to the entry that was copied, so it clears when
  // the drawer shows another entry.
  it('clears the copied label when the drawer shows another entry', async () => {
    const config = makeConfig();
    const renderDrawer = (entry: typeof auditEntry) => (
      <ConfigContext.Provider value={config}>
        <AuditEntryDetailsDrawer
          entry={entry}
          open
          onOpenChange={() => undefined}
        />
      </ConfigContext.Provider>
    );
    const { rerender } = render(renderDrawer(auditEntry));

    fireEvent.click(screen.getByRole('button', { name: 'Copy JSON' }));
    expect(
      await screen.findByRole('button', { name: 'Copied' })
    ).toBeInTheDocument();

    rerender(renderDrawer({ ...auditEntry, id: 'audit-002' }));
    expect(
      await screen.findByRole('button', { name: 'Copy JSON' })
    ).toBeInTheDocument();
  });

  it('opens the focused audit row with the keyboard', async () => {
    renderPage();

    const row = await screen.findByRole('row', {
      name: /notification_route_set_update/,
    });
    row.focus();
    fireEvent.keyDown(row, { key: 'Enter' });

    expect(
      await screen.findByRole('dialog', { name: 'Audit entry' })
    ).toBeInTheDocument();
  });

  it('summarizes structured details for scanning', async () => {
    stubAuditResponse({
      ...auditEntry,
      resourceId: '',
      resourceType: '',
      mcpTool: '',
    });
    renderPage();

    expect(
      await screen.findByText('route: alerts-critical • changes: 2')
    ).toBeInTheDocument();
  });

  it('counts list values and names nested values in the summary', async () => {
    stubAuditResponse({
      ...auditEntry,
      resourceId: '',
      resourceType: '',
      mcpTool: '',
      details: JSON.stringify({
        tags: ['critical'],
        channels: ['slack', 'email'],
        target: { id: 'r1' },
      }),
    });
    renderPage();

    expect(
      await screen.findByText(
        'tags: 1 item • channels: 2 items • target: structured data'
      )
    ).toBeInTheDocument();
  });

  it('keeps existing rows visible while filters refresh', async () => {
    renderPage();

    await screen.findByText('notification_route_set_update');
    let resolveRefresh!: (response: Response) => void;
    vi.mocked(fetch).mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveRefresh = resolve;
        })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Failed audit entries' })
    );
    await waitFor(() => expect(resolveRefresh).toBeTypeOf('function'));

    expect(
      screen.getByText('notification_route_set_update')
    ).toBeInTheDocument();

    resolveRefresh(Response.json({ entries: [auditEntry], total: 1 }));
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Refresh audit logs' })
      ).toBeInTheDocument()
    );
  });

  it('keeps advanced filters compact and clears their values', async () => {
    renderPage();

    await screen.findByText('notification_route_set_update');
    expect(
      screen.queryByPlaceholderText('Credential ID')
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    const workspaceInput = screen.getByPlaceholderText('Workspace');
    fireEvent.change(workspaceInput, { target: { value: 'platform-team' } });

    expect(
      screen.getByRole('button', { name: 'Filters (1)' })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear all filters' }));
    expect(workspaceInput).toHaveValue('');
  });

  it('shows malformed detail payloads verbatim', async () => {
    stubAuditResponse({ ...auditEntry, details: 'unparseable audit details' });
    renderPage();

    await screen.findByText('notification_route_set_update');
    fireEvent.click(
      screen.getByRole('button', {
        name: 'View details for notification_route_set_update',
      })
    );

    const dialog = await screen.findByRole('dialog', { name: 'Audit entry' });
    expect(
      within(dialog).getByText('unparseable audit details')
    ).toBeInTheDocument();
  });

  it('states when an entry has no additional details', async () => {
    stubAuditResponse({ ...auditEntry, details: '' });
    renderPage();

    await screen.findByText('notification_route_set_update');
    fireEvent.click(
      screen.getByRole('button', {
        name: 'View details for notification_route_set_update',
      })
    );

    const dialog = await screen.findByRole('dialog', { name: 'Audit entry' });
    expect(
      within(dialog).getByText('No additional details.')
    ).toBeInTheDocument();
  });

  it('supports keyboard access to inspector tabs and scroll panels', async () => {
    renderPage();

    await screen.findByText('notification_route_set_update');
    fireEvent.click(
      screen.getByRole('button', {
        name: 'View details for notification_route_set_update',
      })
    );

    const dialog = await screen.findByRole('dialog', { name: 'Audit entry' });
    const detailsTab = within(dialog).getByRole('tab', { name: 'Details' });
    expect(within(dialog).getByRole('tabpanel')).toHaveAttribute(
      'tabindex',
      '0'
    );
    detailsTab.focus();
    fireEvent.keyDown(detailsTab, { key: 'ArrowRight' });

    expect(
      within(dialog).getByRole('tab', { name: 'Raw JSON' })
    ).toHaveAttribute('aria-selected', 'true');
    expect(within(dialog).getByRole('tabpanel')).toHaveAttribute(
      'tabindex',
      '0'
    );
    expect(within(dialog).getByText(/"id": "audit-001"/)).toBeInTheDocument();
  });
});
