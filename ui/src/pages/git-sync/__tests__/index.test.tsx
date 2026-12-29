// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { chooseOption } from '@/test/chooseOption';
import {
  SyncConfigResponseSource,
  SyncItemKind,
  SyncStatus,
  SyncSummary,
} from '@/api/v1/schema';
import { AppBarContext } from '@/contexts/AppBarContext';
import {
  ProjectContext,
  type ProjectContextValue,
} from '@/contexts/ProjectContext';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@/test/userEvent';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  isAdmin: false,
  remove: vi.fn(),
  mutateConfig: vi.fn(),
  mutateRepositories: vi.fn(),
  mutateStatus: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  showError: vi.fn(),
  showToast: vi.fn(),
  useQuery: vi.fn(),
}));

vi.mock('@/hooks/api', () => ({
  useClient: () => ({
    GET: vi.fn(),
    POST: mocks.post,
    PUT: mocks.put,
    DELETE: mocks.remove,
  }),
  useQuery: mocks.useQuery,
}));

vi.mock('@/contexts/AuthContext', () => ({
  useCanWriteGitSync: () => true,
  useIsAdmin: () => mocks.isAdmin,
}));

vi.mock('@/contexts/UserPreference', () => ({
  useUserPreferences: () => ({ preferences: { theme: 'light' } }),
  useResolvedTheme: () => 'light',
}));

vi.mock('@/components/ui/error-modal', () => ({
  useErrorModal: () => ({ showError: mocks.showError }),
}));

vi.mock('@/components/ui/simple-toast', () => ({
  useSimpleToast: () => ({ showToast: mocks.showToast }),
}));

import GitSyncPage from '..';
import { SyncSettingsDialog } from '../SyncSettingsDialog';

const itemID = 'scripts/a,b.sh';

const PROJECTS_OFF: ProjectContextValue = {
  enabled: false,
  projects: [],
  loaded: true,
  error: null,
  project: '',
  selectProject: vi.fn(),
  refresh: vi.fn(),
};

const WEATHER: ProjectContextValue = {
  ...PROJECTS_OFF,
  enabled: true,
  projects: [
    { name: 'default', displayName: 'Default' },
    { name: 'weather', displayName: 'Weather' },
  ] as ProjectContextValue['projects'],
  project: 'weather',
};

function renderPage(search = '?type=file', projects = PROJECTS_OFF) {
  render(
    <MemoryRouter initialEntries={[`/${search}`]}>
      <ProjectContext.Provider value={projects}>
        <AppBarContext.Provider
          value={{ selectedRemoteNode: 'local', setTitle: vi.fn() } as never}
        >
          <GitSyncPage />
        </AppBarContext.Provider>
      </ProjectContext.Provider>
    </MemoryRouter>
  );
}

// The settings of a project that never saved any, as the server returns
// them: the auth type is empty. With source config, git_sync in
// config.yaml sets them and turns the sync off.
// withoutSync serves git sync turned off, with settings from source, or
// with none named, as a remote node older than source answers, when null.
function withoutSync(
  source: SyncConfigResponseSource | null = SyncConfigResponseSource.settings
) {
  mocks.useQuery.mockImplementation((path: string) => {
    if (path === '/sync/status') {
      return { data: { enabled: false }, mutate: mocks.mutateStatus };
    }
    if (path === '/sync/repositories') {
      return {
        data: {
          repositories: [
            {
              project: 'default',
              displayName: 'Default',
              enabled: false,
              summary: SyncSummary.synced,
            },
          ],
        },
        mutate: mocks.mutateRepositories,
      };
    }
    return {
      data: {
        enabled: false,
        branch: '',
        auth: { type: '' },
        ...(source && { source }),
      },
      mutate: mocks.mutateConfig,
    };
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isAdmin = false;
  mocks.post.mockResolvedValue({ data: { synced: [itemID] } });
  const statusQuery = {
    data: {
      enabled: true,
      repository: 'repo',
      branch: 'main',
      summary: SyncSummary.pending,
      items: [
        {
          itemId: itemID,
          filePath: itemID,
          displayName: itemID,
          status: SyncStatus.modified,
          kind: SyncItemKind.file,
        },
        {
          itemId: 'calendars/jp',
          filePath: 'calendars/jp.yaml',
          displayName: 'calendars/jp.yaml',
          status: SyncStatus.synced,
          kind: SyncItemKind.calendar,
        },
      ],
      counts: {
        synced: 0,
        modified: 1,
        untracked: 0,
        conflict: 0,
        missing: 0,
      },
    },
    mutate: mocks.mutateStatus,
  };
  const configQuery = {
    data: {
      enabled: true,
      repository: 'repo',
      branch: 'main',
      pushEnabled: true,
    },
    mutate: mocks.mutateConfig,
  };
  const repositoriesQuery = {
    data: {
      repositories: [
        {
          project: 'default',
          displayName: 'Default',
          enabled: true,
          repository: 'repo',
          branch: 'main',
          summary: SyncSummary.pending,
        },
      ],
    },
    mutate: mocks.mutateRepositories,
  };
  mocks.useQuery.mockImplementation((path: string) => {
    if (path === '/sync/status') return statusQuery;
    if (path === '/sync/repositories') return repositoriesQuery;
    return configQuery;
  });
});

const EXTRA = {
  id: 'infra',
  mount: 'repos/infra',
  repository: 'https://alice:secret@git.example.org/acme/infra.git',
  enabled: true,
  branch: 'release',
  path: 'jobs',
  pushEnabled: false,
  managed: false,
};

function withSources(sources: (typeof EXTRA)[]) {
  const base = mocks.useQuery.getMockImplementation()!;
  const mutate = vi.fn().mockResolvedValue({ sources });
  mocks.useQuery.mockImplementation((path: string) =>
    path === '/sync/sources' ? { data: { sources }, mutate } : base(path)
  );
  return mutate;
}

describe('GitSyncPage', () => {
  it('routes a repository selection, pull and settings without switching projects', async () => {
    mocks.isAdmin = true;
    withSources([EXTRA]);
    const user = userEvent.setup();
    renderPage('', WEATHER);
    await chooseOption(
      screen.getByLabelText('Project repository'),
      /^infra · /
    );
    expect(WEATHER.selectProject).not.toHaveBeenCalled();
    expect(screen.getByText('repos/infra')).toBeVisible();
    expect(document.body.innerHTML).not.toContain('alice:secret');
    const query = { remoteNode: 'local', sourceId: 'infra' };
    expect(mocks.useQuery).toHaveBeenCalledWith('/sync/config', {
      params: { query },
    });
    expect(mocks.useQuery).toHaveBeenCalledWith(
      '/sync/status',
      { params: { query } },
      expect.anything()
    );
    await user.click(screen.getByRole('button', { name: 'Pull' }));
    expect(mocks.post).toHaveBeenCalledWith('/sync/pull', {
      params: { query },
    });
    await user.click(screen.getByRole('button', { name: 'Git sync settings' }));
    await user.click(screen.getByRole('button', { name: 'More options' }));
    expect(
      screen.queryByLabelText('Node inventory file')
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(mocks.post).toHaveBeenCalledWith('/sync/test-connection', {
      params: { query },
    });
    mocks.put.mockResolvedValueOnce({ data: { enabled: true } });
    await user.type(screen.getByLabelText('Token'), 'replacement');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(mocks.put).toHaveBeenCalledWith('/sync/config', {
      params: { query },
      body: expect.objectContaining({
        auth: expect.objectContaining({ token: 'replacement' }),
      }),
    });
    expect(mocks.put.mock.calls[0]![1].body).not.toHaveProperty(
      'inventoryPath'
    );
  });

  it('keeps a linked file diff and publish scoped to the selected repository', async () => {
    withSources([{ ...EXTRA, pushEnabled: true }]);
    const user = userEvent.setup();
    renderPage('?sourceId=infra&item=' + encodeURIComponent(itemID));
    const params = {
      path: { itemId: itemID },
      query: { remoteNode: 'local', sourceId: 'infra' },
    };
    expect(mocks.useQuery).toHaveBeenCalledWith(
      '/sync/items/{itemId}/diff',
      { params },
      expect.anything()
    );
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    await user.type(
      screen.getByRole('textbox', { name: 'Commit message' }),
      'Only infra{Enter}'
    );
    expect(mocks.post).toHaveBeenCalledWith('/sync/items/{itemId}/publish', {
      params,
      body: { message: 'Only infra', force: false },
    });
  });

  it('drops draft commit messages and filters on repository changes', async () => {
    withSources([{ ...EXTRA, pushEnabled: true }]);
    const user = userEvent.setup();
    renderPage('');
    const message = () =>
      screen.getByRole('textbox', { name: 'Commit message' });
    const filter = () => screen.getByRole('textbox', { name: 'Filter files' });
    await user.type(message(), 'default only');
    await user.type(filter(), 'scripts');
    await chooseOption(
      screen.getByLabelText('Project repository'),
      /^infra · /
    );
    expect(message()).toHaveValue('');
    expect(filter()).toHaveValue('');
    expect(
      screen.queryByRole('button', { name: 'Add repository' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Unlink repository' })
    ).not.toBeInTheDocument();
  });

  it('hides file writes when publishing is disabled on a mounted repository', () => {
    withSources([EXTRA]);
    mocks.useQuery('/sync/config').data.pushEnabled = false;
    renderPage('?sourceId=infra&item=' + encodeURIComponent(itemID));
    expect(screen.getByRole('dialog', { name: itemID })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Discard changes' })
    ).toBeNull();
  });

  it('never falls back to the default repository for a missing source', () => {
    withSources([]);
    renderPage('?sourceId=gone');
    expect(
      screen.queryByRole('button', { name: 'Pull' })
    ).not.toBeInTheDocument();
    expect(
      mocks.useQuery.mock.calls.some(([key]) => key === '/sync/status')
    ).toBe(false);
  });

  it('only lets an admin unlink a UI-managed repository and keeps the files', async () => {
    mocks.isAdmin = true;
    mocks.remove.mockResolvedValue({});
    const reload = withSources([EXTRA]);
    const user = userEvent.setup();
    renderPage('?sourceId=infra');
    await user.click(screen.getByRole('button', { name: 'Unlink repository' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('repos/infra');
    expect(mocks.remove).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Unlink' }));
    expect(mocks.remove).toHaveBeenCalledWith('/sync/sources/{sourceId}', {
      params: { path: { sourceId: 'infra' }, query: { remoteNode: 'local' } },
    });
    expect(reload).toHaveBeenCalled();
  });

  it('keeps configuration-managed repositories read only', async () => {
    mocks.isAdmin = true;
    withSources([{ ...EXTRA, managed: true }]);
    const user = userEvent.setup();
    renderPage('?sourceId=infra');
    expect(
      screen.queryByRole('button', { name: 'Unlink repository' })
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Git sync settings' }));
    expect(screen.getByLabelText('Repository URL')).toBeDisabled();
  });

  it('creates a pull-only repository from a fresh form while the default is disabled', async () => {
    mocks.isAdmin = true;
    withoutSync();
    const reload = withSources([]);
    const user = userEvent.setup();
    renderPage('');
    await user.click(screen.getByRole('button', { name: 'Add repository' }));
    const id = screen.getByLabelText('Repository ID');
    await user.type(id, 'default');
    await user.click(screen.getByRole('button', { name: 'Connect' }));
    expect(id).toHaveFocus();
    expect(mocks.post).not.toHaveBeenCalled();
    await user.clear(id);
    await user.type(id, 'infra');
    await user.type(
      screen.getByLabelText('Repository URL'),
      'https://example.org/dags.git'
    );
    await user.type(screen.getByLabelText('Token'), 'sample');
    await user.click(screen.getByRole('button', { name: 'Connect' }));
    expect(mocks.post).toHaveBeenCalledWith('/sync/sources', {
      params: { query: { remoteNode: 'local' } },
      body: {
        id: 'infra',
        config: expect.objectContaining({
          repository: 'https://example.org/dags.git',
          pushEnabled: false,
          branch: 'main',
          auth: expect.objectContaining({ token: 'sample' }),
        }),
      },
    });
    expect(reload).toHaveBeenCalled();
  });

  it.each([
    ['Accept deletion', 'Delete local file'],
    ['Publish mine', 'Restore and publish'],
  ])(
    'confirms the effect of %s for a remote deletion',
    async (action, confirm) => {
      const user = userEvent.setup();
      const item = mocks.useQuery('/sync/status').data.items[0];
      item.status = SyncStatus.conflict;
      const query = mocks.useQuery.getMockImplementation()!;
      mocks.useQuery.mockImplementation((path: string) =>
        path === '/sync/items/{itemId}/diff'
          ? {
              data: {
                ...item,
                localContent: 'echo sample',
                remoteDeleted: true,
              },
            }
          : query(path)
      );
      renderPage(`?item=${encodeURIComponent(itemID)}`);
      await user.click(screen.getByRole('button', { name: action }));
      expect(screen.getByRole('button', { name: confirm })).toBeVisible();
      expect(mocks.post).not.toHaveBeenCalled();
    }
  );

  it('reveals conflicts inside folders and preserves the selection across filters', async () => {
    const user = userEvent.setup();
    mocks.useQuery('/sync/status').data.items[1].status = SyncStatus.conflict;
    renderPage('');
    await user.click(screen.getByRole('button', { name: 'Changes 2' }));
    expect(screen.getByTitle(itemID)).toBeVisible();
    await user.click(
      screen.getByRole('button', { name: 'Conflicts 1', pressed: false })
    );
    expect(screen.getByTitle('calendars/jp.yaml')).toBeVisible();
    expect(screen.queryByTitle(itemID)).toBeNull();
    expect(screen.getByText('Selected outside this view: 1')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Clear all filters' }));
    expect(screen.getByRole('button', { name: 'All 2' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(
      screen.getByRole('button', { name: /^Publish 1 file to main/ })
    ).toBeEnabled();
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it('reports conflicts returned by a successful pull', async () => {
    const user = userEvent.setup();
    mocks.post.mockResolvedValueOnce({ data: { conflicts: [itemID] } });
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Pull' }));
    expect(mocks.showToast).toHaveBeenCalledWith(
      'Pull completed with conflicts: 1'
    );
    expect(mocks.mutateStatus).toHaveBeenCalled();
  });

  it('keeps credentials out of both the repository link and failed pull details', async () => {
    const user = userEvent.setup();
    const url = 'https://user:secret@example.com/dags.git?token=private';
    mocks.useQuery('/sync/status').data.repository = url;
    mocks.post.mockResolvedValueOnce({
      data: { errors: [{ message: 'Failed: ' + url }] },
    });
    renderPage();
    expect(
      screen.getByRole('link', { name: 'example.com/dags' })
    ).toHaveAttribute('href', 'https://example.com/dags');
    await user.click(screen.getByRole('button', { name: 'Pull' }));
    expect(JSON.stringify(mocks.showError.mock.calls)).toContain('REDACTED');
    expect(JSON.stringify(mocks.showError.mock.calls)).not.toMatch(
      /secret|private/
    );
    expect(mocks.showToast).not.toHaveBeenCalled();
  });

  it('opens the settings from the header', async () => {
    mocks.isAdmin = true;
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Git sync settings' }));

    expect(
      screen.getByRole('dialog', { name: 'Git sync settings' })
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Test connection' })
    ).toBeEnabled();
  });

  it('keeps the settings from users who are not admins', () => {
    renderPage();

    expect(
      screen.queryByRole('button', { name: 'Git sync settings' })
    ).not.toBeInTheDocument();
  });

  it('starts folded, expands every status and restores folded paths after search', async () => {
    const user = userEvent.setup();
    renderPage('');
    const file = () => screen.queryByTitle(itemID);
    expect(file()).toBeNull();
    await user.click(
      screen.getByRole('button', { name: 'Expand all folders' })
    );
    expect(file()).toBeVisible();
    expect(screen.getByTitle('calendars/jp.yaml')).toBeVisible();
    await user.click(
      screen.getByRole('button', { name: 'Collapse all folders' })
    );
    expect(file()).toBeNull();
    expect(screen.queryByTitle('calendars/jp.yaml')).toBeNull();
    const input = screen.getByRole('textbox', { name: 'Filter files' });
    await user.type(input, 'a,b');
    expect(await screen.findByTitle(itemID)).toBeVisible();
    await user.clear(input);
    await waitFor(() => expect(file()).toBeNull());
  });

  it('lists calendars under their own filter', async () => {
    const user = userEvent.setup();
    renderPage('?type=calendar');
    await user.click(screen.getByRole('button', { name: /^calendars/i }));

    expect(
      screen.getByRole('combobox', { name: 'File type' })
    ).toHaveTextContent('Calendars');
    expect(
      screen.getByRole('checkbox', { name: 'Select calendars/jp' })
    ).toBeVisible();
    expect(
      screen.queryByRole('checkbox', { name: `Select ${itemID}` })
    ).not.toBeInTheDocument();
  });

  // Without matchMedia the page lays out for a narrow window, where the
  // file a link names opens in a dialog.
  it('opens the file a link names', () => {
    renderPage(`?item=${encodeURIComponent(itemID)}`);

    expect(screen.getByRole('dialog', { name: itemID })).toBeVisible();
  });

  // Replacing the repository's version is agreed to when the dialog opens,
  // not read from a status that a refresh changes while it is open.
  it('never forces a publish whose conflict appears later', async () => {
    const user = userEvent.setup();
    renderPage(`?item=${encodeURIComponent(itemID)}`);

    await user.click(screen.getByRole('button', { name: 'Publish' }));
    mocks.useQuery('/sync/status').data.items[0].status = SyncStatus.conflict;
    await user.type(
      screen.getByRole('textbox', { name: 'Commit message' }),
      'Tweak{Enter}'
    );

    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith('/sync/items/{itemId}/publish', {
        params: { path: { itemId: itemID }, query: { remoteNode: 'local' } },
        body: { message: 'Tweak', force: false },
      })
    );
  });

  it('batch publishes comma-containing item IDs unchanged', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('button', { name: /^scripts/i }));
    const checkbox = screen.getByRole('checkbox', {
      name: `Select ${itemID}`,
    });
    await waitFor(() => expect(checkbox).toBeChecked());

    await user.click(
      screen.getByRole('button', { name: /^Publish 1 file to main/ })
    );

    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith('/sync/publish-all', {
        params: { query: { remoteNode: 'local' } },
        body: { message: `Update ${itemID}`, itemIds: [itemID] },
      })
    );
  });

  it('lets admins set up the git sync of a project without one', async () => {
    mocks.isAdmin = true;
    withoutSync();
    const user = userEvent.setup();
    renderPage('', WEATHER);

    expect(
      screen.getByRole('heading', { name: 'Git sync is off for Weather' })
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Set up Git sync' }));

    expect(
      screen.getByRole('dialog', { name: 'Set up Git sync' })
    ).toBeVisible();
    expect(screen.getByLabelText('Repository URL')).toHaveValue('');

    await user.type(
      screen.getByLabelText('Repository URL'),
      'https://github.com/acme/dags.git'
    );
    await user.click(screen.getByRole('button', { name: 'Connect' }));
    expect(screen.getByText('Enter a token to sync.')).toBeVisible();

    const saved = {
      enabled: true,
      repository: 'https://github.com/acme/dags.git',
    };
    mocks.put.mockResolvedValue({ data: saved });
    await user.type(screen.getByLabelText('Token'), 'ghp_new');
    await user.click(screen.getByRole('button', { name: 'Connect' }));

    await waitFor(() =>
      expect(mocks.showToast).toHaveBeenCalledWith('Git sync settings saved')
    );
    expect(mocks.put.mock.calls[0]![1].body.auth).toEqual({
      type: 'token',
      token: 'ghp_new',
    });
    // A dialog opened at once starts from the saved settings.
    expect(mocks.mutateConfig).toHaveBeenCalledWith(saved);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('tells other users that an admin sets up the git sync', () => {
    mocks.isAdmin = false;
    withoutSync();
    renderPage('', WEATHER);

    expect(
      screen.getByText(/An admin can sync DAGs and Wiki pages/)
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Set up Git sync' })
    ).not.toBeInTheDocument();
  });

  it('lets admins set up the git sync of the default project', () => {
    mocks.isAdmin = true;
    withoutSync();
    renderPage('', { ...WEATHER, project: 'default' });

    expect(
      screen.getByRole('heading', { name: 'Git sync is off for Default' })
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Set up Git sync' })
    ).toBeVisible();
  });

  it('lets admins set up git sync while projects are off', async () => {
    mocks.isAdmin = true;
    withoutSync();
    const user = userEvent.setup();
    renderPage('');

    expect(
      screen.getByRole('heading', { name: 'Git sync is off' })
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Set up Git sync' }));

    expect(
      screen.getByText(
        'Syncs DAGs and Wiki pages with a Git repository. A save takes effect at once, and credentials are stored encrypted.'
      )
    ).toBeVisible();
  });

  it('names config.yaml when it turns the default project’s sync off', () => {
    mocks.isAdmin = true;
    withoutSync(SyncConfigResponseSource.config);
    renderPage('', { ...WEATHER, project: 'default' });

    expect(screen.getByText(/turn Git sync off/)).toHaveTextContent(
      'git_sync in the server’s config.yaml or the DAGU_GITSYNC_* environment variables turn Git sync off. Turn it on there, or remove them to set it up here.'
    );
    expect(
      screen.queryByRole('button', { name: 'Set up Git sync' })
    ).not.toBeInTheDocument();
  });

  // A remote node older than source keeps a change of the default
  // project's settings only until it restarts; another project's it keeps.
  it.each([
    ['default', false],
    ['weather', true],
  ])(
    'offers setup of %s on a remote node without source: %s',
    (project, offered) => {
      mocks.isAdmin = true;
      withoutSync(null);
      renderPage('', { ...WEATHER, project });

      expect(
        screen.queryByRole('button', { name: 'Set up Git sync' }) !== null
      ).toBe(offered);
    }
  );

  it('shows settings that config.yaml sets without letting them change', () => {
    render(
      <SyncSettingsDialog
        open
        config={{
          enabled: true,
          repository: 'https://github.com/acme/dags.git',
          branch: 'main',
          source: SyncConfigResponseSource.config,
        }}
        configError={null}
        onRetry={vi.fn()}
        remoteNode="local"
        projectName="Default"
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />
    );

    expect(screen.getByRole('note')).toHaveTextContent(
      'git_sync in the server’s config.yaml or the DAGU_GITSYNC_* environment variables set these settings.'
    );
    expect(screen.getByLabelText('Repository URL')).toHaveValue(
      'https://github.com/acme/dags.git'
    );
    expect(screen.getByLabelText('Repository URL')).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: 'Save' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toBeEnabled();
    expect(
      screen.getByRole('button', { name: 'Test connection' })
    ).toBeEnabled();
  });
});
