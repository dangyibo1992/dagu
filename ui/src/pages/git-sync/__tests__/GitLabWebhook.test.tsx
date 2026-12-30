// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ConfigContext, type Config } from '@/contexts/ConfigContext';
import { loadStaticMessages, translateStatic } from '@/i18n/translateStatic';
import { chooseOption } from '@/test/chooseOption';
import userEvent from '@/test/userEvent';
import { GitLabWebhook } from '../GitLabWebhook';
import { copyText } from '@/lib/clipboard';

vi.mock('@/lib/clipboard', () => ({
  copyText: vi.fn().mockResolvedValue(true),
}));
vi.mock('@/lib/authHeaders', () => ({
  getAuthHeaders: () => ({ Authorization: 'Bearer session' }),
}));
afterEach(() => {
  vi.unstubAllGlobals();
});

const base = {
  enabled: false,
  gitlabProjectId: 0,
  secretRef: '',
  secretRefs: ['hooks/gitlab'],
  revision: 5,
  target: 'pin',
  branch: 'release',
  callback: '',
};
const endpoint = '/base/ops-settings/gitlab-push?project=ops&sourceId=infra';
const active = {
  ...base,
  enabled: true,
  gitlabProjectId: 1284,
  secretRef: 'hooks/gitlab',
  revision: 6,
  callback: '/base/hooks/gitlab/example',
};
function show() {
  render(
    <ConfigContext.Provider
      value={{ authMode: 'builtin', basePath: '/base' } as Config}
    >
      <GitLabWebhook
        project="ops"
        sourceId="infra"
        repository="platform/infra"
        branch="release"
      />
    </ConfigContext.Provider>
  );
}
it.each([
  ['zh-CN', 'GitLab 推送 Webhook', '密钥引用'],
  ['ja', 'GitLab プッシュ Webhook', 'シークレット参照'],
  ['de', 'GitLab-Push-Webhook', 'Secret-Referenz'],
  ['fr', 'Webhook de push GitLab', 'Référence du secret'],
] as const)(
  'localizes the webhook title and secret label in %s',
  async (locale, title, label) => {
    await loadStaticMessages(locale);
    expect(translateStatic(locale, 'GitLab Push Webhook')).toBe(title);
    expect(translateStatic(locale, 'Secret reference')).toBe(label);
  }
);

it('saves only the reference for the selected source, copies its URL, then disables it', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(base))
    .mockResolvedValueOnce(Response.json(active))
    .mockResolvedValueOnce(Response.json({ ...base, revision: 7 }));
  vi.stubGlobal('fetch', fetch);
  const user = userEvent.setup();
  show();
  const trigger = screen.getByRole('button', { name: 'Webhook' });
  expect(trigger).toHaveAttribute('title', 'GitLab Push Webhook');
  await user.click(trigger);
  expect(
    screen.getByRole('dialog', { name: 'GitLab Push Webhook' })
  ).toBeVisible();
  const toggle = await screen.findByRole('switch', { name: 'Pull on push' });
  expect(toggle).toHaveAccessibleDescription(
    'Sync this branch only. Scheduled pulls are unchanged.'
  );
  expect(toggle).not.toBeChecked();
  expect(fetch).toHaveBeenCalledWith(
    endpoint,
    expect.objectContaining({ headers: { Authorization: 'Bearer session' } })
  );
  await user.click(toggle);
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Enter a valid GitLab project ID.'
  );
  await user.type(screen.getByLabelText('GitLab project ID'), '1284');
  await chooseOption(
    screen.getByRole('combobox', { name: 'Secret reference' }),
    'hooks/gitlab'
  );
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await user.click(await screen.findByRole('button', { name: 'Copy' }));
  expect(screen.getByRole('status')).toHaveTextContent('Saved');
  expect(copyText).toHaveBeenCalledWith(
    window.location.origin + active.callback
  );
  expect(fetch.mock.calls[1]?.[0]).toBe(endpoint);
  expect(JSON.parse(fetch.mock.calls[1]?.[1].body)).toEqual({
    enabled: true,
    secretRef: 'hooks/gitlab',
    gitlabProjectId: 1284,
    target: 'pin',
    revision: 5,
  });
  await user.click(toggle);
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  );
  expect(screen.queryByLabelText('Callback URL')).toBeNull();
  expect(JSON.parse(fetch.mock.calls[2]?.[1].body)).toMatchObject({
    enabled: false,
    revision: 6,
  });
});
it('keeps unsaved changes on revision conflict and allows reloading', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(active))
    .mockResolvedValueOnce(new Response('', { status: 409 }))
    .mockResolvedValueOnce(Response.json(base));
  vi.stubGlobal('fetch', fetch);
  const user = userEvent.setup();
  show();
  await user.click(screen.getByRole('button', { name: 'Webhook' }));
  await user.click(await screen.findByRole('switch'));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Settings changed'
  );
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await user.click(screen.getByRole('button', { name: 'Webhook' }));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  expect(await screen.findByRole('switch')).not.toBeChecked();
});
