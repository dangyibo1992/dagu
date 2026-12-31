import { chooseOption } from '@/test/chooseOption';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ProjectContext,
  type ProjectContextValue,
} from '@/contexts/ProjectContext';
import { getAuthHeaders } from '@/lib/authHeaders';
import userEvent from '@/test/userEvent';
import OperationsSettings from '..';

vi.mock('@/lib/authHeaders', () => ({
  getAuthHeaders: vi.fn(() => ({
    'Content-Type': 'application/json',
    'X-Test-Session': 'test-session',
  })),
}));

const USERS = [
  { id: 'user-1', username: 'alice', role: 'admin', disabled: false },
  { id: 'user-2', username: 'bob', role: 'viewer', disabled: true },
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function item(
  kind: string,
  fields: Record<string, string> = {},
  options: { enabled?: boolean; configured?: string[] } = {}
) {
  return {
    kind,
    enabled: options.enabled ?? false,
    fields,
    configured: options.configured ?? [],
  };
}

function snapshot({
  revision = 1,
  items = [],
  users = USERS,
  audit = [],
}: {
  revision?: number;
  items?: unknown[];
  users?: unknown[];
  audit?: unknown[];
} = {}) {
  return { revision, items, users, audit };
}

function oidcFields(overrides: Record<string, string> = {}) {
  return {
    issuer: 'https://identity.example.test',
    client_id: 'dagu-client',
    redirect_uri: 'https://dagu.example.test/base/personal-oidc/callback',
    accounts: '',
    ...overrides,
  };
}

function installFetch(...responses: Response[]) {
  const fetchMock = vi.fn();
  for (const response of responses) fetchMock.mockResolvedValueOnce(response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function bodyOf(fetchMock: ReturnType<typeof vi.fn>, call: number) {
  const init = fetchMock.mock.calls[call]?.[1] as RequestInit | undefined;
  if (typeof init?.body !== 'string')
    throw new Error('Missing JSON request body');
  return JSON.parse(init.body);
}

async function renderLoaded(basePath = '/base') {
  render(<OperationsSettings basePath={basePath} />);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
  );
}

beforeEach(() => {
  vi.mocked(getAuthHeaders).mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('OperationsSettings', () => {
  it('shows only unsaved changes and leaves the enabled state to the switch', async () => {
    installFetch(
      jsonResponse(
        snapshot({
          items: [
            item('oidc', oidcFields(), {
              enabled: true,
              configured: ['client_secret'],
            }),
          ],
        })
      )
    );
    const user = userEvent.setup();
    await renderLoaded();
    const toggle = screen.getByRole('switch', { name: 'Enable' });
    expect(toggle).toBeChecked();
    expect(screen.queryByText(/Saved configurations/)).toBeNull();
    expect(screen.queryByTestId('ops-dirty-count')).toBeNull();
    await user.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(screen.getByTestId('ops-dirty-count')).toHaveTextContent(
      'Unsaved changes'
    );
    expect(screen.queryByText(/Saved as (enabled|disabled)/)).toBeNull();
    await user.click(toggle);
    expect(screen.queryByTestId('ops-dirty-count')).toBeNull();
    await user.click(screen.getByRole('tab', { name: 'Vault AppRole' }));
    expect(screen.queryByText('Not configured')).toBeNull();
  });
  it('lists workload roles independently of the saved V1 token', async () => {
    const origin = 'https://cloud.example';
    const mock = installFetch(
      jsonResponse(
        snapshot({
          items: [
            item(
              'cloudtools',
              { url: 'https://legacy.example' },
              { enabled: true, configured: ['token'] }
            ),
            item('cloudtools_oidc', { url: origin }, { enabled: true }),
          ],
        })
      ),
      jsonResponse({
        roles: [
          {
            id: 'RoleReadOnlyAll',
            name: 'Read only',
            maxDurationSeconds: 3600,
            description: 'View resources',
          },
        ],
      })
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'CloudTools' }));
    expect(screen.queryByLabelText('Token')).not.toBeInTheDocument();
    expect(screen.queryByText(/cloudtools\.role/i)).toBeNull();
    expect(screen.queryByText(/without an API path/)).toBeNull();
    expect(await screen.findByText('RoleReadOnlyAll')).toBeVisible();
    expect(screen.getByText('View resources')).toBeVisible();
    expect(bodyOf(mock, 1)).toEqual({
      revision: 1,
      item: {
        kind: 'cloudtools_oidc',
        enabled: true,
        fields: { url: origin },
        secrets: {},
      },
    });
    await user.clear(screen.getByLabelText('Service URL'));
    expect(screen.queryByText('RoleReadOnlyAll')).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'V1' }));
    expect(screen.getByLabelText('Service URL')).toHaveValue(
      'https://legacy.example'
    );
  });
  it('discovers roles on each visit but never on a URL edit', async () => {
    const url = 'https://cloud.example.test';
    const fetchMock = installFetch(
      jsonResponse(
        snapshot({
          items: [item('cloudtools_oidc', { url }, { enabled: true })],
        })
      ),
      jsonResponse({ roles: [] }),
      jsonResponse({ roles: [] })
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'CloudTools' }));
    expect(await screen.findByText('No roles available.')).toBeVisible();
    expect(screen.queryByText('Saved as enabled')).toBeNull();
    await user.click(screen.getByRole('tab', { name: 'V1' }));
    await user.click(screen.getByRole('tab', { name: 'V2' }));
    expect(await screen.findByText('No roles available.')).toBeVisible();
    await user.type(screen.getByLabelText('Service URL'), '/draft');
    expect(screen.queryByText('No roles available.')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it('keeps version drafts separate and saves only the active CloudTools version', async () => {
    const v1 = item(
      'cloudtools',
      { url: 'https://v1.example', account: '' },
      { enabled: true, configured: ['token'] }
    );
    const v2 = item('cloudtools_oidc', { url: 'https://v2.example' });
    const request = installFetch(
      jsonResponse(snapshot({ items: [v1, v2] })),
      jsonResponse(
        snapshot({
          revision: 2,
          items: [v1, { ...v2, fields: { url: 'https://v2.example/new' } }],
        })
      )
    );
    const user = userEvent.setup();
    await renderLoaded();
    const outer = screen.getByRole('tab', { name: 'CloudTools' });
    await user.click(outer);
    const first = screen.getByRole('tab', { name: 'V1' });
    const second = screen.getByRole('tab', { name: 'V2' });
    expect(second).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('switch')).not.toBeChecked();
    await user.click(first);
    expect(screen.getByRole('switch')).toBeChecked();
    await user.type(screen.getByLabelText('Token'), 'private-draft');
    await user.click(first);
    await user.keyboard('{ArrowRight}');
    expect(second).toHaveFocus();
    expect(screen.queryByLabelText('Token')).toBeNull();
    expect(first).toHaveAccessibleDescription('Unsaved changes');
    expect(outer).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('Service URL')).toHaveValue(
      'https://v2.example'
    );
    await user.type(screen.getByLabelText('Service URL'), '/new');
    expect(screen.getByTestId('ops-dirty-count')).toHaveTextContent('2');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Revision 2');
    expect(bodyOf(request, 1)).toEqual({
      revision: 1,
      item: {
        kind: 'cloudtools_oidc',
        fields: { url: 'https://v2.example/new' },
        enabled: false,
        secrets: {},
      },
    });
    expect(screen.getByTestId('ops-dirty-count')).toHaveTextContent('1');
    expect(second).not.toHaveAccessibleDescription('Unsaved changes');
    await user.click(screen.getByRole('tab', { name: 'Vault AppRole' }));
    expect(outer).toHaveAccessibleDescription('Unsaved changes');
    await user.click(outer);
    await user.click(screen.getByRole('tab', { name: 'V1' }));
    expect(screen.getByLabelText('Token')).toHaveValue('private-draft');
    await user.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(screen.queryByTestId('ops-dirty-count')).toBeNull();
    expect(request).toHaveBeenCalledTimes(2);
  });
  it('keeps another tab’s draft private and intact when saving', async () => {
    const mock = installFetch(
      jsonResponse(snapshot()),
      jsonResponse(
        snapshot({
          revision: 2,
          items: [item('cloudtools', { url: 'https://example.test' })],
        })
      )
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.type(screen.getByLabelText('Client ID'), 'client-abc');
    await user.click(screen.getByRole('tab', { name: 'CloudTools' }));
    await user.click(screen.getByRole('tab', { name: 'V1' }));
    await user.type(
      screen.getByLabelText('Service URL'),
      'https://example.test'
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Revision 2')).toBeVisible();
    expect(JSON.stringify(bodyOf(mock, 1))).not.toContain('client-abc');
    await user.click(
      screen.getByRole('tab', { name: 'Single sign-on (OIDC)' })
    );
    expect(screen.getByLabelText('Client ID')).toHaveValue('client-abc');
    expect(
      screen.getByRole('button', { name: 'Discard changes' })
    ).toBeEnabled();
  });
  it('keeps a failed load recoverable while browsing sections', async () => {
    installFetch(jsonResponse({ error: 'Unavailable' }, 503));
    render(<OperationsSettings basePath="/base" />);
    await screen.findByText('Unavailable');
    await userEvent
      .setup()
      .click(screen.getByRole('tab', { name: 'Git revision pin' }));
    expect(screen.getByRole('button', { name: 'Reload' })).toBeEnabled();
    expect(screen.queryByText('Revision 0')).toBeNull();
  });
  it('warns when the destination changes and can discard credentials locally', async () => {
    const user = userEvent.setup();
    const url = 'https://cloud.example.test';
    const mock = installFetch(
      jsonResponse(
        snapshot({
          items: [
            item(
              'cloudtools',
              { url },
              { enabled: true, configured: ['token'] }
            ),
          ],
        })
      )
    );
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'CloudTools' }));
    await user.type(screen.getByLabelText('Service URL'), '/new');
    expect(
      screen.getByText('The destination changed. Enter the credentials again.')
    ).toBeVisible();
    await user.type(screen.getByLabelText('Token'), 'private-value');
    await user.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(screen.getByLabelText('Service URL')).toHaveValue(url);
    expect(screen.getByLabelText('Token')).toHaveValue('');
    expect(
      screen.queryByRole('button', { name: 'Discard changes' })
    ).toBeNull();
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('keeps a secret echoed in a test response out of feedback', async () => {
    const user = userEvent.setup();
    installFetch(
      jsonResponse(snapshot()),
      jsonResponse({ error: 'Invalid credential private-value' }, 422)
    );
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'Custom secret' }));
    await user.type(screen.getByLabelText('Secret value'), 'private-value');
    await user.click(screen.getByRole('button', { name: 'Test provider' }));
    expect(await screen.findByText('The operation failed.')).toBeVisible();
    expect(document.body.textContent).not.toContain('private-value');
    expect(screen.getByLabelText('Secret value')).toHaveAttribute(
      'type',
      'password'
    );
  });

  it('loads settings with auth headers and renders defaults and audit', async () => {
    const fetchMock = installFetch(
      jsonResponse(
        snapshot({
          revision: 6,
          audit: [
            {
              at: '2026-01-02T03:04:05Z',
              actor: 'alice',
              action: 'save',
              kind: 'oidc',
            },
          ],
        })
      )
    );
    const user = userEvent.setup();

    await renderLoaded();

    expect(fetchMock).toHaveBeenCalledWith('/base/ops-settings', {
      method: 'GET',
      headers: expect.objectContaining({ 'X-Test-Session': 'test-session' }),
    });
    expect(screen.getByText('Revision 6')).toBeVisible();
    expect(screen.getByLabelText('Redirect URI')).toHaveValue(
      `${window.location.origin}/base/personal-oidc/callback`
    );
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Single sign-on (OIDC)',
      'CloudTools',
      'Vault AppRole',
      'Custom secret',
      'Git revision pin',
      'Notification webhook',
      'Feishu approvals',
      'Role management',
      'Settings history',
    ]);

    expect(screen.queryByRole('tab', { name: 'Huawei Cloud' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Users & roles' })).toBeNull();
    await user.click(screen.getByRole('tab', { name: 'Settings history' }));
    expect(document.querySelector('time')).toHaveAttribute(
      'datetime',
      '2026-01-02T03:04:05Z'
    );
    expect(screen.getByText('Save settings')).toBeVisible();
    expect(
      screen.getByRole('cell', { name: 'Single sign-on (OIDC)' })
    ).toBeVisible();
    expect(screen.queryByText('REST API')).toBeNull();
  });

  it('filters changes and preserves trace and calendar details', async () => {
    installFetch(
      jsonResponse(
        snapshot({
          audit: [
            {
              at: new Date().toISOString(),
              actor: 'alice',
              action: 'test_failed',
              kind: 'cloudtools_oidc',
              source: 'rest',
              correlationId: 'op-test-42',
            },
            {
              at: '2025-01-02T12:00:00Z',
              actor: 'bob',
              action: 'calendar_update',
              kind: 'finance',
              changes: 'holiday change',
            },
          ],
        })
      )
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'Settings history' }));
    await user.click(
      screen.getByRole('button', { name: 'View details for Test settings' })
    );
    expect(screen.getByText('op-test-42')).toBeVisible();
    await user.keyboard('{Escape}');
    await chooseOption(screen.getByLabelText('Result'), 'Succeeded');
    expect(screen.queryByText('alice')).toBeNull();
    await user.click(screen.getByRole('button', { name: /View details for/ }));
    expect(screen.getByText('holiday change')).toBeVisible();
    await user.keyboard('{Escape}');
    await chooseOption(screen.getByLabelText('Time range'), 'Last 24 hours');
    expect(screen.getByText('No matches')).toBeVisible();
    await chooseOption(screen.getByLabelText('Result'), 'All Results');
    await user.type(screen.getByRole('searchbox'), 'V2');
    expect(screen.getByText('Failed')).toBeVisible();
    expect(screen.getByText('REST API')).toBeVisible();
  });

  it('previews unsaved grants without credentials or saving on Enter', async () => {
    const mock = installFetch(
      jsonResponse(snapshot()),
      jsonResponse({ bound: false, role: 'operator', rules: [0] })
    );
    const user = userEvent.setup();
    await renderLoaded();
    expect(screen.getByText('No OIDC settings saved.')).toBeVisible();
    await user.type(screen.getByLabelText('Client secret'), 'private-secret');
    await user.click(screen.getByRole('button', { name: 'Add rule' }));
    await user.type(screen.getByLabelText('Principal 1'), 'ops');
    await chooseOption(screen.getByLabelText('Role 1'), 'Operator');
    await user.type(
      screen.getByLabelText('Groups (one per line)'),
      'ops{Enter}team,a'
    );
    await user.type(
      screen.getByLabelText('Sample subject (sub)'),
      'bob{Enter}'
    );
    expect(await screen.findByText('Policy allows access')).toBeVisible();
    expect(screen.getByText('No local binding')).toBeVisible();
    expect(mock).toHaveBeenCalledTimes(2);
    expect(mock).toHaveBeenLastCalledWith(
      '/base/ops-settings/oidc/preview',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'X-Test-Session': 'test-session' }),
      })
    );
    expect(bodyOf(mock, 1)).toEqual({
      revision: 1,
      issuer: '',
      accounts: {},
      grants: [{ kind: 'group', name: 'ops', role: 'operator' }],
      subject: 'bob',
      groups: ['ops', 'team,a'],
    });
    await user.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(screen.queryByText('Policy allows access')).toBeNull();
    expect(screen.getByLabelText('Sample subject (sub)')).toHaveValue('bob');
  });
  it('shows disabled configuration, binding conflicts and stale preview requests separately', async () => {
    const mock = installFetch(
      jsonResponse(
        snapshot({
          items: [
            item(
              'oidc',
              oidcFields({
                accounts: '{"bob":"user-1"}',
                grants: '[{"kind":"user","name":"bob","role":"viewer"}]',
              })
            ),
          ],
        })
      ),
      jsonResponse({ bound: true, denial: 'bindingConflict', rules: [0] }),
      jsonResponse({ error: 'stale' }, 409)
    );
    const user = userEvent.setup();
    await renderLoaded();
    expect(screen.getByText('Saved OIDC sign-in is disabled.')).toBeVisible();
    const input = screen.getByLabelText('Sample subject (sub)');
    await user.type(input, 'bob');
    await user.click(screen.getByRole('button', { name: 'Preview access' }));
    expect(await screen.findByText('Policy denies access')).toBeVisible();
    expect(screen.getByText('Local account binding')).toBeVisible();
    expect(
      screen.getByText(
        'The assignment must match the local account’s built-in role.'
      )
    ).toBeVisible();
    expect(bodyOf(mock, 1).accounts).toEqual({ bob: 'user-1' });
    await user.type(input, '2');
    expect(screen.queryByText('Policy denies access')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Preview access' }));
    expect(
      await screen.findByRole('button', { name: 'Reload settings' })
    ).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('aborts an in-flight preview when the sample changes', async () => {
    const mock = installFetch(jsonResponse(snapshot()));
    mock.mockImplementationOnce(
      (_url: string, { signal }: RequestInit) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(new Error('aborted')));
        })
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.type(
      screen.getByLabelText('Sample subject (sub)'),
      'alice{Enter}'
    );
    expect(
      screen.getByRole('button', { name: 'Checking access…' })
    ).toBeDisabled();
    await user.type(screen.getByLabelText('Groups (one per line)'), 'ops');
    expect(mock.mock.calls[1]?.[1].signal.aborted).toBe(true);
    expect(
      screen.getByRole('button', { name: 'Preview access' })
    ).toBeEnabled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('saves user and group RBAC without pre-created accounts', async () => {
    const fetchMock = installFetch(
      jsonResponse(snapshot()),
      jsonResponse(snapshot({ revision: 1 }))
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('button', { name: 'Add rule' }));
    await user.type(screen.getByLabelText('Principal 1'), 'ops');
    await chooseOption(screen.getByLabelText('Role 1'), 'Operator');
    await user.click(screen.getByRole('button', { name: 'Add rule' }));
    await chooseOption(screen.getByLabelText('Principal type 2'), 'User');
    await user.type(screen.getByLabelText('Principal 2'), 'subject1');
    await chooseOption(screen.getByLabelText('Role 2'), 'Developer');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse(bodyOf(fetchMock, 1).item.fields.grants)).toEqual([
      { kind: 'group', name: 'ops', role: 'operator' },
      { kind: 'user', name: 'subject1', role: 'developer' },
    ]);
  });

  it('creates a named role with independent permissions', async () => {
    const fetchMock = installFetch(
      jsonResponse(snapshot()),
      jsonResponse(snapshot({ revision: 1 }))
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'Role management' }));
    await user.click(screen.getByRole('button', { name: 'Create role' }));
    await user.type(screen.getByLabelText('Role name 1'), 'Team ops');
    await user.click(screen.getByLabelText('Run and stop DAGs'));
    expect(screen.getByLabelText('View DAGs and history')).not.toBeChecked();
    expect(screen.getByLabelText('Create and edit DAGs')).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const payload = bodyOf(fetchMock, 1).item;
    expect(payload.kind).toBe('roles');
    expect(JSON.parse(payload.fields.definitions)[0]).toMatchObject({
      name: 'Team ops',
      permissions: ['execute'],
    });
  });

  it('keeps disabled accounts visible but unavailable for new mappings', async () => {
    installFetch(jsonResponse(snapshot()));
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('button', { name: 'Add mapping' }));
    const mapping = screen.getByRole('combobox', { name: 'Dagu user 1' });
    await user.click(mapping);
    const disabled = await screen.findByRole('option', {
      name: 'bob (user-2) — Disabled',
    });
    expect(disabled).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Escape}');
    expect(mapping).toHaveTextContent('Select a user');
  });

  it('keeps duplicate subjects editable and rejects ambiguous mappings', async () => {
    const fetchMock = installFetch(jsonResponse(snapshot()));
    const user = userEvent.setup();
    await renderLoaded();
    for (const index of [1, 2]) {
      await user.click(screen.getByRole('button', { name: 'Add mapping' }));
      await user.type(screen.getByLabelText('OIDC subject ' + index), 'same');
      await chooseOption(
        screen.getByLabelText('Dagu user ' + index),
        'alice (user-1)'
      );
    }
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Each OIDC subject can appear only once.')
    ).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('edits OIDC mappings, saves without configured, and clears secrets', async () => {
    const savedFields = oidcFields({ accounts: '{"subject-123":"user-1"}' });
    const fetchMock = installFetch(
      jsonResponse(
        snapshot({
          revision: 4,
          items: [
            item('oidc', oidcFields(), { configured: ['client_secret'] }),
          ],
        })
      ),
      jsonResponse(
        snapshot({
          revision: 5,
          items: [
            item('oidc', savedFields, {
              enabled: true,
              configured: ['client_secret'],
            }),
          ],
        })
      )
    );
    const user = userEvent.setup();
    await renderLoaded();

    expect(screen.queryByLabelText('Allowed groups')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Open OIDC login' })).toBeNull();
    expect(screen.getByLabelText('Client secret')).toHaveAttribute(
      'type',
      'password'
    );

    await user.click(screen.getByRole('button', { name: 'Add mapping' }));
    await user.type(screen.getByLabelText('OIDC subject 1'), 'subject-123');
    await chooseOption(screen.getByLabelText('Dagu user 1'), 'alice (user-1)');
    await user.type(
      screen.getByLabelText('Client secret'),
      'replacement-secret'
    );
    await user.click(screen.getByRole('switch', { name: 'Enable' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/base/ops-settings');
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ method: 'PUT' });
    const body = bodyOf(fetchMock, 1);
    expect(body).toEqual({
      revision: 4,
      item: {
        kind: 'oidc',
        enabled: true,
        fields: savedFields,
        secrets: { client_secret: 'replacement-secret' },
      },
    });
    expect(body.item).not.toHaveProperty('configured');
    expect(JSON.parse(body.item.fields.accounts)).toEqual({
      'subject-123': 'user-1',
    });

    await waitFor(() =>
      expect(screen.getByLabelText('Client secret')).toHaveValue('')
    );
    expect(screen.getByText('Revision 5')).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Open OIDC login' })
    ).toHaveAttribute('href', '/base/personal-oidc/start');
  });

  it('omits a blank secret so the stored value is retained', async () => {
    const fields = { url: 'https://cloud.example.test', account: 'audit-test' };
    const fetchMock = installFetch(
      jsonResponse(
        snapshot({
          revision: 3,
          items: [item('cloudtools', fields, { configured: ['token'] })],
        })
      ),
      jsonResponse(
        snapshot({
          revision: 4,
          items: [item('cloudtools', fields, { configured: ['token'] })],
        })
      )
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'CloudTools' }));

    expect(screen.getByLabelText('Token')).toHaveValue('');
    expect(
      screen.getByText(/A value is stored. Leave blank to retain it/)
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(bodyOf(fetchMock, 1)).toEqual({
      revision: 3,
      item: { kind: 'cloudtools', enabled: false, fields, secrets: {} },
    });
  });

  it('tests the current draft without saving or clearing its secrets', async () => {
    const fetchMock = installFetch(
      jsonResponse(snapshot({ revision: 8 })),
      jsonResponse({ message: 'Provider is available.' })
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'Custom secret' }));

    await user.type(screen.getByLabelText('Name'), 'deployment-token');
    await user.type(screen.getByLabelText('Secret value'), 'draft-secret');
    await user.click(screen.getByRole('switch', { name: 'Enable' }));
    await user.click(screen.getByRole('button', { name: 'Test provider' }));

    await screen.findByText('Provider is available.');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/base/ops-settings/test');
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ method: 'POST' });
    expect(bodyOf(fetchMock, 1)).toEqual({
      revision: 8,
      item: {
        kind: 'custom',
        enabled: true,
        fields: { name: 'deployment-token' },
        secrets: { value: 'draft-secret' },
      },
    });
    expect(screen.getByLabelText('Secret value')).toHaveValue('draft-secret');
    expect(screen.getByText('Revision 8')).toBeVisible();
    expect(fetchMock.mock.calls.some((call) => call[1]?.method === 'PUT')).toBe(
      false
    );
  });

  it('shows a 409 and reloads the latest snapshot on request', async () => {
    const original = { url: 'https://original.example.test', account: 'one' };
    const latest = { url: 'https://latest.example.test', account: 'two' };
    const fetchMock = installFetch(
      jsonResponse(
        snapshot({ revision: 2, items: [item('cloudtools', original)] })
      ),
      jsonResponse({ error: 'Revision 2 is stale.' }, 409)
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'CloudTools' }));
    await user.clear(screen.getByLabelText('Service URL'));
    await user.type(
      screen.getByLabelText('Service URL'),
      'https://draft.example.test'
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Revision 2 is stale.')).toBeVisible();
    expect(
      screen.getByText(/Your revision is stale and the change was not applied/)
    ).toBeVisible();
    expect(screen.getByLabelText('Service URL')).toHaveValue(
      'https://draft.example.test'
    );

    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        snapshot({ revision: 3, items: [item('cloudtools', latest)] })
      )
    );
    await user.click(screen.getByRole('button', { name: 'Reload settings' }));

    await waitFor(() =>
      expect(screen.getByLabelText('Service URL')).toHaveValue(latest.url)
    );
    expect(screen.getByText('Revision 3')).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Reload settings' })
    ).toBeNull();
    expect(fetchMock).toHaveBeenLastCalledWith('/base/ops-settings', {
      method: 'GET',
      headers: expect.objectContaining({ 'X-Test-Session': 'test-session' }),
    });
  });

  it('deletes only the selected kind with the current revision', async () => {
    vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
    const sha = 'a'.repeat(40);
    const fetchMock = installFetch(
      jsonResponse(
        snapshot({
          revision: 9,
          items: [item('git', { repo: 'workflows', sha }, { enabled: true })],
        })
      ),
      jsonResponse(snapshot({ revision: 10 }))
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'Git revision pin' }));

    expect(screen.getByText(/Saving does not publish/)).toBeVisible();
    await user.click(
      screen.getByRole('button', { name: 'Delete configuration' })
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ method: 'DELETE' });
    expect(bodyOf(fetchMock, 1)).toEqual({ revision: 9, kind: 'git' });
    expect(
      await screen.findByText('Git revision pin configuration deleted.')
    ).toBeVisible();
    expect(screen.getByLabelText('Repository')).toHaveValue('');
  });

  it('requires HTTPS and explicitly tests a webhook notification', async () => {
    const fetchMock = installFetch(
      jsonResponse(snapshot({ revision: 1 })),
      jsonResponse({ message: 'Notification sent.' })
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'Notification webhook' }));

    const url = screen.getByLabelText('Webhook URL');
    expect(url).toHaveAttribute('type', 'password');
    await user.type(url, 'http://insecure.example.test/hook');
    await user.click(
      screen.getByRole('button', { name: 'Send test notification' })
    );
    expect(
      await screen.findByText('Webhook URL must use HTTPS.')
    ).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await user.clear(url);
    await user.type(url, 'https://secure.example.test/hook');
    await user.click(
      screen.getByRole('button', { name: 'Send test notification' })
    );
    expect(await screen.findByText('Notification sent.')).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(bodyOf(fetchMock, 1).item.secrets).toEqual({
      url: 'https://secure.example.test/hook',
    });
  });

  it('shows server errors and offers a reload after a failed load', async () => {
    const fetchMock = installFetch(
      jsonResponse({ error: 'Settings are temporarily unavailable.' }, 503)
    );
    const user = userEvent.setup();
    render(<OperationsSettings basePath="/base" />);

    expect(
      await screen.findByText('Settings are temporarily unavailable.')
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fetchMock.mockResolvedValueOnce(jsonResponse(snapshot({ revision: 12 })));
    await user.click(screen.getByRole('button', { name: 'Reload' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
    );
    expect(screen.getByText('Revision 12')).toBeVisible();
  });
});

describe('OperationsSettings Feishu', () => {
  function feishuFields(overrides: Record<string, string> = {}) {
    return {
      app_id: 'cli_app123',
      chat_id: 'oc_chat1',
      allowlist: '',
      ...overrides,
    };
  }

  function feishuStatus(
    body: Record<string, unknown> = {},
    status = 200
  ): Response {
    return jsonResponse(
      {
        enabled: false,
        configured: false,
        revision: 1,
        routes: 0,
        connection: { state: 'disabled' },
        ...body,
      },
      status
    );
  }

  async function openProjectRoutes(
    allowlist: unknown[],
    projectResponse: Response
  ) {
    const fields = feishuFields({ allowlist: JSON.stringify(allowlist) });
    const mock = installFetch(
      jsonResponse(
        snapshot({
          items: [item('feishu', fields, { configured: ['app_secret'] })],
        })
      ),
      feishuStatus(),
      projectResponse
    );
    const user = userEvent.setup();
    render(
      <ProjectContext.Provider value={{ enabled: true } as ProjectContextValue}>
        <OperationsSettings basePath="/base" />
      </ProjectContext.Provider>
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
    );
    await user.click(screen.getByRole('tab', { name: 'Feishu approvals' }));
    await waitFor(() =>
      expect(mock).toHaveBeenCalledWith(
        '/base/ops-settings/feishu/projects',
        expect.objectContaining({
          method: 'GET',
          headers: expect.objectContaining({
            'X-Test-Session': 'test-session',
          }),
        })
      )
    );
    await user.click(screen.getByText('Advanced settings'));
    return { mock, user };
  }

  function respondToRouteSave(mock: ReturnType<typeof vi.fn>) {
    mock.mockImplementationOnce((_url: string, init: RequestInit) => {
      const { item: sent } = JSON.parse(String(init.body));
      return Promise.resolve(
        jsonResponse(
          snapshot({
            revision: 2,
            items: [
              item('feishu', sent.fields, { configured: ['app_secret'] }),
            ],
          })
        )
      );
    });
    mock.mockResolvedValueOnce(feishuStatus());
  }

  it('retains the immutable ID and chat of a retired project during unrelated edits', async () => {
    const row = {
      dag: 'payments',
      step: 'review',
      project: 'team',
      projectId: 'deleted',
      chatId: 'oc_private',
    };
    const { mock, user } = await openProjectRoutes(
      [row],
      jsonResponse({ projects: [] })
    );
    await screen.findByText(/This project ID is no longer available/);
    await user.click(screen.getByRole('switch', { name: 'Enable' }));
    respondToRouteSave(mock);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Feishu approvals saved.');
    expect(JSON.parse(bodyOf(mock, 3).item.fields.allowlist)).toEqual([row]);
    expect(screen.getByLabelText('Approval chat ID 1')).toHaveValue(
      'oc_private'
    );
  });

  it('routes identical workflow steps independently and validates per-project chat overrides', async () => {
    const row = { dag: 'release', step: 'review' };
    const { mock, user } = await openProjectRoutes(
      [row, row],
      jsonResponse({
        projects: [{ id: 'id-1', name: 'team', displayName: 'Engineering' }],
      })
    );
    await chooseOption(
      screen.getByLabelText('Allowed project 2'),
      'Engineering · team · id-1'
    );
    const chat = screen.getByLabelText('Approval chat ID 2');
    await user.type(chat, 'invalid');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Chat IDs must start/)).toBeVisible();
    expect(mock).toHaveBeenCalledTimes(3);
    await user.clear(chat);
    await user.type(chat, 'oc_ops');
    respondToRouteSave(mock);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Feishu approvals saved.');
    expect(JSON.parse(bodyOf(mock, 3).item.fields.allowlist)).toEqual([
      row,
      { ...row, project: 'team', projectId: 'id-1', chatId: 'oc_ops' },
    ]);
  });

  it('keeps stale IDs visible and requires explicit selection after a project is recreated', async () => {
    const row = {
      dag: 'release',
      step: 'review',
      project: 'team',
      projectId: 'old-team',
      chatId: 'oc_old',
    };
    const { mock, user } = await openProjectRoutes(
      [row],
      jsonResponse({
        projects: [
          { id: 'new-team', name: 'team', displayName: 'Engineering' },
        ],
      })
    );
    const project = await screen.findByRole('combobox', {
      name: 'Allowed project 1',
    });
    expect(project).toBeVisible();
    expect(project).toHaveTextContent('team · old-team');
    expect(project).toBeInvalid();
    await user.type(screen.getByLabelText('Allowed workflow 1'), '-next');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(mock).toHaveBeenCalledTimes(3);
    expect(screen.getByLabelText('Approval chat ID 1')).toHaveValue('oc_old');
    await chooseOption(
      screen.getByLabelText('Allowed project 1'),
      'Engineering · team · new-team'
    );
    expect(screen.getByLabelText('Approval chat ID 1')).toHaveValue('');
    respondToRouteSave(mock);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Feishu approvals saved.');
    expect(JSON.parse(bodyOf(mock, 3).item.fields.allowlist)).toEqual([
      {
        dag: 'release-next',
        step: 'review',
        project: 'team',
        projectId: 'new-team',
      },
    ]);
  });

  it('does not silently send project routes to default when project lookup fails', async () => {
    const row = {
      dag: 'release',
      step: 'review',
      project: 'team',
      projectId: 'old-team',
      chatId: 'oc_keep',
    };
    const { mock, user } = await openProjectRoutes(
      [row],
      jsonResponse({ error: 'private value' }, 503)
    );
    expect(
      await screen.findByText(/Cannot load approval projects/)
    ).toBeVisible();
    expect(screen.queryByText('private value')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(mock).toHaveBeenCalledTimes(3);
    mock.mockResolvedValueOnce(
      jsonResponse({
        projects: [{ id: 'old-team', name: 'team', displayName: 'Team' }],
      })
    );
    await user.click(screen.getByRole('button', { name: 'Refresh projects' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Allowed project 1')).toHaveTextContent(
        'Team · team · old-team'
      )
    );
    expect(mock.mock.calls[3]?.[1]?.method).toBe('GET');
    expect(screen.getByLabelText('Approval chat ID 1')).toHaveValue('oc_keep');
  });

  it('defaults existing apps to Feishu and requires a new secret on platform change', async () => {
    const fetchMock = installFetch(
      jsonResponse(
        snapshot({
          items: [
            item('feishu', feishuFields(), { configured: ['app_secret'] }),
          ],
        })
      ),
      feishuStatus()
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'Feishu approvals' }));
    await user.click(screen.getByText('Advanced settings'));
    const platform = screen.getByLabelText('Platform');
    expect(platform).toHaveTextContent('Feishu');
    await chooseOption(platform, 'Lark');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Enter the Feishu app secret.')
    ).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('shows the connection status, conflict hint, and write-only secret', async () => {
    const fetchMock = installFetch(
      jsonResponse(snapshot()),
      feishuStatus({
        enabled: true,
        configured: true,
        routes: 3,
        appID: 'cli_app123',
        connection: { state: 'connected', detail: 'Long connection live' },
      })
    );
    const user = userEvent.setup();
    await renderLoaded();

    await user.click(screen.getByRole('tab', { name: 'Feishu approvals' }));

    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      '/base/ops-settings/feishu/status'
    );
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ method: 'GET' });
    expect(await screen.findByText('Connected')).toBeVisible();
    expect(screen.queryByLabelText('Tenant key')).not.toBeInTheDocument();
    expect(screen.queryByText(/linked accounts/)).not.toBeInTheDocument();
    await user.click(screen.getByText('Advanced settings'));
    expect(screen.getByText('Long connection live')).toBeVisible();
    expect(
      screen.getByText(/Use only one active connection per app/)
    ).toBeVisible();
    expect(screen.getByLabelText('App secret')).toHaveAttribute(
      'type',
      'password'
    );
    expect(screen.getByRole('switch', { name: 'Enable' })).not.toBeChecked();
    expect(screen.getByLabelText('App ID')).toHaveValue('');
  });

  it('rejects invalid identifiers and a missing replacement secret', async () => {
    const fetchMock = installFetch(
      jsonResponse(
        snapshot({
          revision: 4,
          items: [
            item('feishu', feishuFields(), {
              enabled: true,
              configured: ['app_secret'],
            }),
          ],
        })
      ),
      feishuStatus({
        enabled: true,
        configured: true,
        connection: {
          state: 'unavailable',
          detail: 'The Feishu connection is not running on this server',
        },
      })
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'Feishu approvals' }));
    expect(await screen.findByText('Unavailable')).toBeVisible();

    await user.clear(screen.getByLabelText('App ID'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter the Feishu App ID.')).toBeVisible();

    await user.type(screen.getByLabelText('App ID'), 'cli app!');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText(
        'The Feishu App ID may only use letters, digits, underscores, and hyphens.'
      )
    ).toBeVisible();

    await user.clear(screen.getByLabelText('App ID'));
    await user.type(screen.getByLabelText('App ID'), 'cli_other');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Enter the Feishu app secret.')
    ).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps routes editable and rejects duplicates', async () => {
    const users = [
      { id: 'user-1', username: 'alice', role: 'admin', disabled: false },
      { id: 'user-3', username: 'carol', role: 'operator', disabled: false },
    ];
    const fetchMock = installFetch(
      jsonResponse(snapshot({ revision: 3, users })),
      feishuStatus(),
      jsonResponse(snapshot({ revision: 4, users })),
      feishuStatus({ enabled: true, configured: true, routes: 2 })
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'Feishu approvals' }));
    await screen.findByText('Disabled');

    await user.type(screen.getByLabelText('App ID'), 'cli_app123');
    await user.click(screen.getByText('Advanced settings'));
    expect(screen.queryByLabelText('Tenant key')).not.toBeInTheDocument();
    await user.type(
      screen.getByLabelText('Default approval chat ID (optional)'),
      'oc_chat1'
    );
    await user.type(screen.getByLabelText('App secret'), 'topsecret');

    await user.click(screen.getByRole('button', { name: 'Add allowed step' }));
    await user.click(screen.getByRole('button', { name: 'Add allowed step' }));
    await user.type(screen.getByLabelText('Allowed workflow 1'), 'payments');
    await user.type(screen.getByLabelText('Allowed step 1'), 'pay');
    await user.type(screen.getByLabelText('Allowed workflow 2'), 'payments');
    await user.type(screen.getByLabelText('Allowed step 2'), 'pay');
    expect(
      screen.queryByRole('button', { name: 'Add binding' })
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText(
        'Each workflow and step pair can appear only once.'
      )
    ).toBeVisible();

    await user.clear(screen.getByLabelText('Allowed step 2'));
    await user.type(screen.getByLabelText('Allowed step 2'), 'refund');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Feishu approvals saved.');
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({ method: 'PUT' });
    expect(bodyOf(fetchMock, 2).item).toEqual({
      kind: 'feishu',
      enabled: false,
      fields: feishuFields({
        allowlist:
          '[{"dag":"payments","step":"pay"},{"dag":"payments","step":"refund"}]',
      }),
      secrets: { app_secret: 'topsecret' },
    });
    expect(fetchMock.mock.calls[3]?.[0]).toBe(
      '/base/ops-settings/feishu/status'
    );
  });

  it('tests the draft without sending a message and refreshes the status', async () => {
    const fetchMock = installFetch(
      jsonResponse(snapshot()),
      feishuStatus({
        enabled: true,
        connection: {
          state: 'unavailable',
          detail: 'The Feishu connection is not running on this server',
        },
      }),
      jsonResponse({
        message: 'Feishu settings are valid. No message was sent.',
      }),
      feishuStatus({
        enabled: true,
        configured: true,
        connection: { state: 'connected', detail: 'Long connection live' },
      })
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'Feishu approvals' }));
    expect(await screen.findByText('Unavailable')).toBeVisible();

    await user.type(screen.getByLabelText('App ID'), 'cli_app123');
    expect(screen.queryByLabelText('Tenant key')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('App secret'), 'topsecret');
    await user.click(screen.getByRole('button', { name: 'Test connection' }));

    expect(
      await screen.findByText('Feishu settings are valid. No message was sent.')
    ).toBeVisible();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    expect(fetchMock.mock.calls[2]?.[0]).toBe('/base/ops-settings/test');
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({ method: 'POST' });
    const body = bodyOf(fetchMock, 2);
    expect(body.item.kind).toBe('feishu');
    expect(body.item.fields).not.toHaveProperty('tenant_key');
    expect(body.item.fields).not.toHaveProperty('bindings');
    expect(body.item.secrets).toEqual({ app_secret: 'topsecret' });
    expect(await screen.findByText('Connected')).toBeVisible();
    expect(fetchMock.mock.calls[3]?.[0]).toBe(
      '/base/ops-settings/feishu/status'
    );
    expect(fetchMock.mock.calls.some((call) => call[1]?.method === 'PUT')).toBe(
      false
    );
  });

  it('recovers the status with an explicit refresh after a failure', async () => {
    const fetchMock = installFetch(
      jsonResponse(snapshot()),
      jsonResponse({ error: 'Administrator access required' }, 403),
      feishuStatus({ connection: { state: 'connected' } })
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'Feishu approvals' }));

    expect(
      await screen.findByText('Administrator access required')
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Refresh status' }));
    expect(await screen.findByText('Connected')).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2]?.[0]).toBe(
      '/base/ops-settings/feishu/status'
    );
  });

  it('loads saved routes and keeps a blank secret on save', async () => {
    const fields = feishuFields({
      allowlist: '[{"dag":"payments","step":"pay"}]',
    });
    const fetchMock = installFetch(
      jsonResponse(
        snapshot({
          revision: 5,
          items: [
            item('feishu', fields, {
              enabled: true,
              configured: ['app_secret'],
            }),
          ],
        })
      ),
      feishuStatus({
        enabled: true,
        configured: true,
        routes: 1,
        appID: 'cli_app123',
        connection: { state: 'connected' },
      }),
      jsonResponse(
        snapshot({
          revision: 6,
          items: [item('feishu', fields, { configured: ['app_secret'] })],
        })
      ),
      feishuStatus({ configured: true, routes: 1 })
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'Feishu approvals' }));
    expect(await screen.findByText('Connected')).toBeVisible();

    expect(screen.queryByLabelText('Feishu open ID 1')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Allowed workflow 1')).toHaveValue('payments');
    expect(screen.getByLabelText('Allowed step 1')).toHaveValue('pay');
    expect(screen.getByLabelText('App secret')).toHaveValue('');
    expect(
      screen.getByText(/A value is stored. Leave blank to retain it/)
    ).toBeVisible();

    await user.click(screen.getByRole('switch', { name: 'Enable' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Feishu approvals saved.');
    expect(bodyOf(fetchMock, 2)).toEqual({
      revision: 5,
      item: {
        kind: 'feishu',
        enabled: false,
        fields,
        secrets: {},
      },
    });
    expect(screen.getByText('Revision 6')).toBeVisible();
  });
});
