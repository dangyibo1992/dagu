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
    allowedGroups: 'operations',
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
    await user.click(screen.getByRole('tab', { name: 'Cloud tools' }));
    await user.type(
      screen.getByLabelText('Service URL'),
      'https://example.test'
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Revision 2')).toBeVisible();
    expect(JSON.stringify(bodyOf(mock, 1))).not.toContain('client-abc');
    await user.click(screen.getByRole('tab', { name: 'OIDC' }));
    expect(screen.getByLabelText('Client ID')).toHaveValue('client-abc');
    expect(
      screen.getByRole('button', { name: 'Discard changes' })
    ).toBeEnabled();
  });
  it('keeps a failed load recoverable while browsing sections', async () => {
    installFetch(jsonResponse({ error: 'Unavailable' }, 503));
    render(<OperationsSettings basePath="/base" />);
    await screen.findByText('Unavailable');
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Git' }));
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
    await user.click(screen.getByRole('tab', { name: 'Cloud tools' }));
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

  it('keeps Huawei keys together and clears both inputs after saving', async () => {
    const user = userEvent.setup();
    const fields = { name: 'example-account' };
    const mock = installFetch(
      jsonResponse(snapshot()),
      jsonResponse(
        snapshot({
          revision: 2,
          items: [
            item('huaweicloud', fields, {
              enabled: true,
              configured: ['ak', 'sk'],
            }),
          ],
        })
      )
    );
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'Huawei Cloud' }));
    const ak = screen.getByLabelText('Access Key ID (AK)');
    const sk = screen.getByLabelText('Secret Access Key (SK)');
    expect(ak).toHaveAttribute('type', 'password');
    expect(sk).toHaveAttribute('type', 'password');
    await user.type(screen.getByLabelText('Account name'), fields.name);
    await user.type(ak, 'sample-ak');
    await user.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(mock).toHaveBeenCalledTimes(1);
    await user.type(sk, 'sample-sk');
    await user.click(screen.getByRole('switch'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Huawei Cloud saved.');
    expect(bodyOf(mock, 1).item).toEqual({
      kind: 'huaweicloud',
      enabled: true,
      fields,
      secrets: { ak: 'sample-ak', sk: 'sample-sk' },
    });
    expect(ak).toHaveValue('');
    expect(sk).toHaveValue('');
  });

  it('loads settings with auth headers and renders defaults, users, and audit', async () => {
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
    for (const tab of [
      'OIDC',
      'Cloud tools',
      'Vault AppRole',
      'Custom secret',
      'Git',
      'Webhook',
    ]) {
      expect(screen.getByRole('tab', { name: tab })).toBeVisible();
    }

    await user.click(screen.getByRole('tab', { name: 'Users & roles' }));
    expect(screen.getByText('alice')).toBeVisible();
    expect(screen.getByText('admin')).toBeVisible();
    expect(screen.getByText('bob')).toBeVisible();
    expect(screen.getByText('Disabled')).toBeVisible();

    await user.click(screen.getByRole('tab', { name: 'Audit' }));
    expect(screen.getByText('2026-01-02T03:04:05Z')).toBeVisible();
    expect(screen.getByText('save')).toBeVisible();
    expect(screen.getByText('oidc')).toBeVisible();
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
    await user.selectOptions(screen.getByLabelText('Role 1'), 'operator');
    await user.click(screen.getByRole('button', { name: 'Add rule' }));
    await user.selectOptions(screen.getByLabelText('Principal type 2'), 'user');
    await user.type(screen.getByLabelText('Principal 2'), 'subject1');
    await user.selectOptions(screen.getByLabelText('Role 2'), 'developer');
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

  it('keeps duplicate subjects editable and rejects ambiguous mappings', async () => {
    const fetchMock = installFetch(jsonResponse(snapshot()));
    const user = userEvent.setup();
    await renderLoaded();
    for (const index of [1, 2]) {
      await user.click(screen.getByRole('button', { name: 'Add mapping' }));
      await user.type(screen.getByLabelText('OIDC subject ' + index), 'same');
      await user.selectOptions(
        screen.getByLabelText('Dagu user ' + index),
        'user-1'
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

    expect(
      screen.getByText(
        /Allowed groups restrict who can sign in; they do not grant Dagu roles/
      )
    ).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Open OIDC login' })).toBeNull();
    expect(screen.getByLabelText('Client secret')).toHaveAttribute(
      'type',
      'password'
    );

    await user.click(screen.getByRole('button', { name: 'Add mapping' }));
    await user.type(screen.getByLabelText('OIDC subject 1'), 'subject-123');
    await user.selectOptions(screen.getByLabelText('Dagu user 1'), 'user-1');
    await user.type(
      screen.getByLabelText('Client secret'),
      'replacement-secret'
    );
    await user.click(screen.getByRole('switch', { name: 'Enabled' }));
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
    await user.click(screen.getByRole('tab', { name: 'Cloud tools' }));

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
    await user.click(screen.getByRole('switch', { name: 'Enabled' }));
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
    await user.click(screen.getByRole('tab', { name: 'Cloud tools' }));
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
    await user.click(screen.getByRole('tab', { name: 'Git' }));

    expect(
      screen.getByText(
        /Publishing is performed by an external scheduled command/
      )
    ).toBeVisible();
    await user.click(
      screen.getByRole('button', { name: 'Delete configuration' })
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ method: 'DELETE' });
    expect(bodyOf(fetchMock, 1)).toEqual({ revision: 9, kind: 'git' });
    expect(await screen.findByText('Git configuration deleted.')).toBeVisible();
    expect(screen.getByLabelText('Repository')).toHaveValue('');
  });

  it('requires HTTPS and explicitly tests a webhook notification', async () => {
    const fetchMock = installFetch(
      jsonResponse(snapshot({ revision: 1 })),
      jsonResponse({ message: 'Notification sent.' })
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'Webhook' }));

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
      tenant_key: 'tenant_1',
      chat_id: 'oc_chat1',
      allowlist: '',
      bindings: '',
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
        bindings: 0,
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
    await user.click(screen.getByRole('switch', { name: 'Enabled' }));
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
    await user.selectOptions(
      screen.getByLabelText('Allowed project 2'),
      'id-1'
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
    expect(await screen.findByText(/old-team/)).toBeVisible();
    await user.type(screen.getByLabelText('Allowed workflow 1'), '-next');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(mock).toHaveBeenCalledTimes(3);
    expect(screen.getByLabelText('Approval chat ID 1')).toHaveValue('oc_old');
    await user.selectOptions(
      screen.getByLabelText('Allowed project 1'),
      'new-team'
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
    };
    const { mock, user } = await openProjectRoutes(
      [row],
      jsonResponse({ error: 'private value' }, 503)
    );
    expect(
      await screen.findByText(/Cannot load approval projects/)
    ).toBeVisible();
    expect(screen.queryByText('private value')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Validate settings' }));
    expect(mock).toHaveBeenCalledTimes(3);
    mock.mockResolvedValueOnce(
      jsonResponse({
        projects: [{ id: 'old-team', name: 'team', displayName: 'Team' }],
      })
    );
    await user.click(screen.getByRole('button', { name: 'Refresh projects' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Allowed project 1')).toHaveValue('old-team')
    );
    expect(mock.mock.calls[3]?.[1]?.method).toBe('GET');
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
    const platform = screen.getByLabelText('Platform');
    expect(platform).toHaveValue('feishu');
    await user.selectOptions(platform, 'lark');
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
        bindings: 2,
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
    expect(screen.getByText('Long connection live')).toBeVisible();
    expect(
      screen.getByText(/A Feishu app serves exactly one active long connection/)
    ).toBeVisible();
    expect(screen.getByLabelText('App secret')).toHaveAttribute(
      'type',
      'password'
    );
    expect(screen.getByRole('switch', { name: 'Enabled' })).not.toBeChecked();
    expect(screen.getByLabelText('App ID')).toHaveValue('');
  });

  it('rejects invalid identifiers, a missing secret, and inactive bindings', async () => {
    const fetchMock = installFetch(
      jsonResponse(
        snapshot({
          revision: 4,
          items: [
            item('feishu', feishuFields({ bindings: '{"ou_bob":"user-2"}' }), {
              enabled: true,
              configured: ['app_secret'],
            }),
          ],
        })
      ),
      feishuStatus({
        enabled: true,
        configured: true,
        bindings: 1,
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
    await user.type(screen.getByLabelText('App ID'), 'cli_app123');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText(
        'Feishu bindings must reference active Dagu users.'
      )
    ).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps bindings and routes editable and rejects duplicates', async () => {
    const users = [
      { id: 'user-1', username: 'alice', role: 'admin', disabled: false },
      { id: 'user-3', username: 'carol', role: 'operator', disabled: false },
    ];
    const fetchMock = installFetch(
      jsonResponse(snapshot({ revision: 3, users })),
      feishuStatus(),
      jsonResponse(snapshot({ revision: 4, users })),
      feishuStatus({ enabled: true, configured: true, bindings: 2, routes: 2 })
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'Feishu approvals' }));
    await screen.findByText('Disabled');

    await user.type(screen.getByLabelText('App ID'), 'cli_app123');
    await user.type(screen.getByLabelText('Tenant key'), 'tenant_1');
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
    await user.click(screen.getByRole('button', { name: 'Add binding' }));
    await user.click(screen.getByRole('button', { name: 'Add binding' }));
    await user.type(screen.getByLabelText('Feishu open ID 1'), 'ou_bob');
    await user.type(screen.getByLabelText('Feishu open ID 2'), 'ou_bob');
    await user.selectOptions(
      screen.getByLabelText('Bound Dagu user 1'),
      'user-1'
    );
    await user.selectOptions(
      screen.getByLabelText('Bound Dagu user 2'),
      'user-1'
    );

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText(
        'Each workflow and step pair can appear only once.'
      )
    ).toBeVisible();

    await user.clear(screen.getByLabelText('Allowed step 2'));
    await user.type(screen.getByLabelText('Allowed step 2'), 'refund');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Each Feishu open ID can be bound only once.')
    ).toBeVisible();

    await user.clear(screen.getByLabelText('Feishu open ID 2'));
    await user.type(screen.getByLabelText('Feishu open ID 2'), 'ou_carol');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText(
        'Bind each Dagu user to one Feishu identity only.'
      )
    ).toBeVisible();

    await user.selectOptions(
      screen.getByLabelText('Bound Dagu user 2'),
      'user-3'
    );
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
        bindings: '{"ou_bob":"user-1","ou_carol":"user-3"}',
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
    await user.type(screen.getByLabelText('Tenant key'), 'tenant_1');
    await user.type(
      screen.getByLabelText('Default approval chat ID (optional)'),
      'oc_chat1'
    );
    await user.type(screen.getByLabelText('App secret'), 'topsecret');
    await user.click(screen.getByRole('button', { name: 'Validate settings' }));

    expect(
      await screen.findByText('Feishu settings are valid. No message was sent.')
    ).toBeVisible();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    expect(fetchMock.mock.calls[2]?.[0]).toBe('/base/ops-settings/test');
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({ method: 'POST' });
    const body = bodyOf(fetchMock, 2);
    expect(body.item.kind).toBe('feishu');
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

  it('loads saved bindings and routes and keeps a blank secret on save', async () => {
    const fields = feishuFields({
      allowlist: '[{"dag":"payments","step":"pay"}]',
      bindings: '{"ou_alice":"user-1"}',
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
        bindings: 1,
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
      feishuStatus({ configured: true, bindings: 1, routes: 1 })
    );
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('tab', { name: 'Feishu approvals' }));
    expect(await screen.findByText('Connected')).toBeVisible();

    expect(screen.getByLabelText('Feishu open ID 1')).toHaveValue('ou_alice');
    expect(screen.getByLabelText('Bound Dagu user 1')).toHaveValue('user-1');
    expect(screen.getByLabelText('Allowed workflow 1')).toHaveValue('payments');
    expect(screen.getByLabelText('Allowed step 1')).toHaveValue('pay');
    expect(screen.getByLabelText('App secret')).toHaveValue('');
    expect(
      screen.getByText(/A value is stored. Leave blank to retain it/)
    ).toBeVisible();

    await user.click(screen.getByRole('switch', { name: 'Enabled' }));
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
