// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@/test/userEvent';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SyncAuthConfigType,
  SyncConfigResponseSource,
  type components,
} from '@/api/v1/schema';
import { SyncSettingsDialog } from '../SyncSettingsDialog';

type SyncConfig = components['schemas']['SyncConfigResponse'];

const client = vi.hoisted(() => ({ PUT: vi.fn(), POST: vi.fn() }));
vi.mock('@/hooks/api', () => ({ useClient: () => client }));

const STORED: SyncConfig = {
  enabled: true,
  repository: 'https://github.com/acme/dags.git',
  branch: 'main',
  path: 'weather',
  pushEnabled: true,
  auth: { type: SyncAuthConfigType.token, tokenSet: true },
  autoSync: { enabled: true, onStartup: false, interval: 600 },
  commit: { authorName: 'Ops', authorEmail: 'ops@example.com' },
  inventoryPath: '',
  source: SyncConfigResponseSource.settings,
};

// Settings of a project never set up.
const UNSET: SyncConfig = {
  enabled: false,
  branch: '',
  source: SyncConfigResponseSource.settings,
};

function renderDialog(config: SyncConfig = STORED) {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  const dialog = () => (
    <SyncSettingsDialog
      open
      config={config}
      configError={undefined}
      onRetry={vi.fn()}
      remoteNode="local"
      projectName="Weather"
      onClose={onClose}
      onSaved={onSaved}
    />
  );
  render(dialog());
  return { onSaved, onClose };
}

function sentBody() {
  return client.PUT.mock.calls[0]![1].body;
}

beforeEach(() => {
  vi.clearAllMocks();
  client.PUT.mockResolvedValue({ data: STORED });
});

describe('SyncSettingsDialog', () => {
  it('keeps the target folder visible during setup and saves it with the branch', async () => {
    const user = userEvent.setup();
    renderDialog(UNSET);
    const folder = screen.getByLabelText('Folder in the repository');
    expect(folder).toHaveAccessibleDescription(
      'Empty syncs the whole repository.'
    );
    await user.type(folder, 'ops');
    await user.type(
      screen.getByLabelText('Repository URL'),
      STORED.repository!
    );
    await user.type(screen.getByLabelText('Token'), 'test-value');
    await user.click(screen.getByRole('button', { name: 'Connect' }));
    expect(sentBody()).toMatchObject({ branch: 'main', path: 'ops' });
  });

  it('distinguishes saved credentials from replacements when the destination changes', async () => {
    const user = userEvent.setup();
    renderDialog();
    const repository = screen.getByLabelText('Repository URL');
    await user.clear(repository);
    await user.type(repository, 'https://git.example.com/ops');
    expect(screen.getByRole('note')).toHaveTextContent(
      'Verify the destination'
    );
    const token = screen.getByLabelText('Token');
    await user.type(token, 'new-value');
    expect(token).toHaveAccessibleDescription(
      'Saving will replace the stored value.'
    );
    expect(screen.queryByRole('note')).toBeNull();
    await user.clear(token);
    expect(screen.getByRole('note')).toHaveTextContent(
      'Verify the destination'
    );
    const test = screen.getByRole('button', { name: 'Test connection' });
    expect(test).toHaveAccessibleDescription(
      'Only the saved configuration is tested.'
    );
    client.POST.mockResolvedValueOnce({ data: { success: true } });
    await user.click(test);
    expect(client.POST).toHaveBeenCalledWith('/sync/test-connection', {
      params: { query: { remoteNode: 'local' } },
    });
    expect(client.PUT).not.toHaveBeenCalled();
  });

  it.each([
    ['https://elsewhere.example.org/team', false],
    ['http://github.com/team', false],
    ['https://github.com:8443/team', false],
    ['GITHUB.com:443/team', true],
    ['github.com/team', true],
  ])(
    'checks the origin before reusing a token with %s',
    async (repository, allowed) => {
      const user = userEvent.setup();
      renderDialog();
      const input = screen.getByLabelText('Repository URL');
      await user.clear(input);
      await user.type(input, repository);
      await user.click(screen.getByRole('button', { name: 'Save' }));
      if (!allowed) {
        expect(client.PUT).not.toHaveBeenCalled();
        const token = screen.getByLabelText('Token');
        expect(token).toHaveFocus();
        expect(token).toHaveAccessibleDescription(/Re-enter the token/);
        await user.type(token, 'replacement');
        await user.click(screen.getByRole('button', { name: 'Save' }));
        expect(sentBody().auth.token).toBe('replacement');
      } else {
        expect(sentBody().auth).toEqual({ type: 'token' });
      }
    }
  );

  it('normalizes SCP addresses and requires a new key for another SSH host', async () => {
    const user = userEvent.setup();
    renderDialog({
      ...STORED,
      repository: 'git@one.example.org:jobs/a',
      auth: {
        type: SyncAuthConfigType.ssh,
        sshKeySet: true,
        sshPassphraseSet: true,
      },
    });
    const input = screen.getByLabelText('Repository URL');
    await user.clear(input);
    await user.type(input, 'git@two.example.org:jobs/a');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(client.PUT).not.toHaveBeenCalled();
    expect(screen.getByLabelText('SSH private key')).toHaveFocus();
    await user.clear(input);
    await user.type(input, 'ssh://git@one.example.org:22/jobs/b');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(sentBody().auth).toEqual({ type: 'ssh' });
  });

  it('keeps a stored token unless a new one is entered', async () => {
    const user = userEvent.setup();
    const { onSaved } = renderDialog();

    expect(screen.getByLabelText('Repository URL')).toHaveValue(
      STORED.repository
    );
    expect(screen.getByLabelText('Token')).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(STORED));
    expect(sentBody()).toMatchObject({
      enabled: true,
      repository: STORED.repository,
      branch: 'main',
      path: 'weather',
      autoSync: { enabled: true, onStartup: false, interval: 600 },
      commit: { authorName: 'Ops', authorEmail: 'ops@example.com' },
    });
    expect(sentBody().auth).toEqual({ type: 'token' });

    client.PUT.mockClear();
    await user.type(screen.getByLabelText('Token'), 'ghp_new');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(client.PUT).toHaveBeenCalled());
    expect(sentBody().auth).toEqual({ type: 'token', token: 'ghp_new' });
  });

  // A removed token leaves an enabled sync with no credential, so the save
  // waits until the admin enters one or turns the sync off.
  it('removes a stored token only when the sync can do without it', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(
      screen.getByRole('button', { name: 'Remove the stored Token' })
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Enter a token to sync.')).toBeVisible();
    expect(screen.getByLabelText('Token')).toHaveFocus();
    expect(client.PUT).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole('switch', { name: 'Sync with a Git repository' })
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(client.PUT).toHaveBeenCalled());
    expect(sentBody()).toMatchObject({
      enabled: false,
      auth: { type: 'token', token: '' },
    });
  });

  // A sync turned off keeps its settings, and the dialog opens on it only to
  // set the sync up again, so saving it turns the sync back on.
  it('turns a sync that is off back on', async () => {
    const user = userEvent.setup();
    const { onSaved } = renderDialog({ ...STORED, enabled: false });

    expect(
      screen.getByRole('switch', { name: 'Sync with a Git repository' })
    ).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sentBody()).toMatchObject({
      enabled: true,
      repository: STORED.repository,
    });
  });

  // Auto-sync with no interval pulls only when the server starts; a save of
  // another setting must not start pulls on a schedule.
  it('keeps a sync that pulls only at startup off a schedule', async () => {
    const user = userEvent.setup();
    const { onSaved } = renderDialog({
      ...STORED,
      autoSync: { enabled: true, onStartup: true, interval: 0 },
    });

    expect(
      screen.getByRole('switch', {
        name: 'Pull from the repository on a schedule',
      })
    ).not.toBeChecked();
    expect(
      screen.getByRole('switch', { name: 'Pull when the server starts' })
    ).toBeChecked();
    await user.clear(screen.getByLabelText('Commit author name'));
    await user.type(screen.getByLabelText('Commit author name'), 'Data');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sentBody().autoSync).toEqual({
      enabled: false,
      onStartup: true,
      interval: 0,
    });
  });

  // A first setup folds the options most syncs leave alone, and a problem
  // in one of them unfolds them again on connect.
  it('unfolds the options to show a problem in one', async () => {
    const user = userEvent.setup();
    renderDialog(UNSET);

    const more = screen.getByRole('button', { name: 'More options' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    await user.click(more);
    await user.click(
      screen.getByRole('switch', {
        name: 'Pull from the repository on a schedule',
      })
    );
    await user.clear(screen.getByLabelText('Interval in seconds'));
    await user.click(more);
    await user.type(
      screen.getByLabelText('Repository URL'),
      'https://example.com/acme/dags.git'
    );
    await user.type(screen.getByLabelText('Token'), 'ghp_new');
    await user.click(screen.getByRole('button', { name: 'Connect' }));

    expect(
      await screen.findByText(
        'Enter a whole number of seconds from 1 to 31536000, which is one year.'
      )
    ).toBeVisible();
    await waitFor(() =>
      expect(screen.getByLabelText('Interval in seconds')).toHaveFocus()
    );
    expect(client.PUT).not.toHaveBeenCalled();
  });

  // A longer interval overflows the server's timer.
  it.each([
    [
      'status',
      { data: { success: true } },
      'The saved settings reach the repository.',
    ],
    [
      'alert',
      { data: { success: false, error: 'authentication required' } },
      'authentication required',
    ],
  ] as const)(
    'tests the saved settings and shows the answer as %s',
    async (role, answer, shown) => {
      client.POST.mockResolvedValue(answer);
      const user = userEvent.setup();
      renderDialog();

      await user.click(screen.getByRole('button', { name: 'Test connection' }));

      expect(client.POST).toHaveBeenCalledWith('/sync/test-connection', {
        params: { query: { remoteNode: 'local' } },
      });
      expect(await screen.findByRole(role)).toHaveTextContent(shown);
    }
  );

  it('refuses an interval longer than a year', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.clear(screen.getByLabelText('Interval in seconds'));
    await user.type(screen.getByLabelText('Interval in seconds'), '31536001');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      screen.getByText(
        'Enter a whole number of seconds from 1 to 31536000, which is one year.'
      )
    ).toBeVisible();
    expect(client.PUT).not.toHaveBeenCalled();
  });

  it("keeps the dialog open with the server's reason", async () => {
    client.PUT.mockResolvedValue({
      error: { message: 'path weather is already synced by project ops' },
    });
    const user = userEvent.setup();
    const { onSaved, onClose } = renderDialog();

    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'path weather is already synced by project ops'
    );
    expect(onSaved).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Repository URL')).toHaveValue(
      STORED.repository
    );
  });

  it('only offers HTTPS and SSH for a new repository', async () => {
    const user = userEvent.setup();
    renderDialog(UNSET);
    expect(screen.queryByRole('button', { name: 'GitHub' })).toBeNull();
    expect(screen.queryByText('Existing connection')).toBeNull();
    await user.click(screen.getByRole('combobox', { name: 'Authentication' }));
    expect(
      screen.getAllByRole('option').map((option) => option.textContent)
    ).toEqual(['Access token over HTTPS', 'SSH key']);
  });

  const legacy: SyncConfig = {
    ...STORED,
    auth: { type: SyncAuthConfigType.connection, connection: 'github-acme' },
  };

  it.each([true, false])(
    'keeps a saved connection when saving with enabled=%s',
    async (enabled) => {
      const user = userEvent.setup();
      renderDialog(legacy);
      expect(screen.getByText('github-acme')).toBeVisible();
      expect(screen.getByText(STORED.repository!)).toBeVisible();
      expect(screen.queryByLabelText('Token')).toBeNull();
      if (!enabled)
        await user.click(
          screen.getByRole('switch', { name: 'Sync with a Git repository' })
        );
      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(client.POST).not.toHaveBeenCalled();
      expect(sentBody()).toMatchObject({
        enabled,
        auth: legacy.auth,
        repository: STORED.repository,
      });
    }
  );

  it('discards an abandoned migration without changing the connection or credentials', async () => {
    const user = userEvent.setup();
    renderDialog(legacy);
    await user.click(
      screen.getByRole('button', { name: 'Change authentication' })
    );
    await user.type(screen.getByLabelText('Token'), 'draft');
    await user.clear(screen.getByLabelText('Repository URL'));
    await user.click(screen.getByRole('button', { name: 'Keep it' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(sentBody().auth).toEqual(legacy.auth);
    expect(sentBody().repository).toBe(STORED.repository);
  });

  it('requires a replacement credential before explicitly migrating to HTTPS', async () => {
    const user = userEvent.setup();
    renderDialog({ ...legacy, auth: { ...legacy.auth!, tokenSet: true } });
    await user.click(
      screen.getByRole('button', { name: 'Change authentication' })
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(client.PUT).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('Token'), 'new-value');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(client.POST).not.toHaveBeenCalled();
    expect(sentBody().auth).toEqual({
      type: 'token',
      connection: '',
      token: 'new-value',
    });
  });

  it('migrates to SSH with a new destination and a private key', async () => {
    const user = userEvent.setup();
    renderDialog(legacy);
    await user.click(
      screen.getByRole('button', { name: 'Change authentication' })
    );
    await user.type(screen.getByLabelText('Token'), 'discarded-draft');
    const url = screen.getByLabelText('Repository URL');
    await user.clear(url);
    await user.type(url, 'git@github.com:acme/dags.git');
    await user.click(screen.getByRole('combobox', { name: 'Authentication' }));
    await user.click(screen.getByRole('option', { name: 'SSH key' }));
    await user.type(screen.getByLabelText('SSH private key'), 'new-key');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(sentBody().auth).toEqual({
      type: 'ssh',
      connection: '',
      sshKey: 'new-key',
    });
  });
});
