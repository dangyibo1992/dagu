// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import userEvent from '@/test/userEvent';
import { FeishuAccessDialog } from '../FeishuAccessDialog';

vi.mock('@/contexts/ConfigContext', () => ({
  useConfig: () => ({ basePath: '/base/' }),
}));
vi.mock('@/lib/authHeaders', () => ({
  getAuthHeaders: () => ({ 'X-Session': 'local' }),
}));
afterEach(() => {
  vi.unstubAllGlobals();
});

function responses(steps: string[], openId: string, status = 200) {
  const get = Response.json({
    revision: 12,
    steps,
    openId,
    projectId: openId ? '' : 'p1',
  });
  const mock = vi
    .fn()
    .mockResolvedValueOnce(get)
    .mockResolvedValueOnce(
      Response.json(
        status === 409
          ? { error: 'Settings changed. Reload before editing.' }
          : { revision: 13 },
        { status }
      )
    );
  vi.stubGlobal('fetch', mock);
  return mock;
}
it('removes one explicit binding without posting credentials', async () => {
  const user = userEvent.setup();
  const mock = responses([], 'ou_alice');
  const close = vi.fn();
  render(
    <FeishuAccessDialog userId="u-alice" username="Alice" onClose={close} />
  );
  await user.clear(await screen.findByDisplayValue('ou_alice'));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(close).toHaveBeenCalled());
  const [path, req] = mock.mock.calls[1]!;
  expect(path).toBe('/base/ops-settings/feishu/access?userId=u-alice');
  expect(req.method).toBe('PUT');
  expect(JSON.parse(req.body)).toEqual({
    revision: 12,
    projectId: '',
    openId: '',
    steps: [],
  });
});
it('preserves existing routes and blocks retries when project settings changed', async () => {
  const user = userEvent.setup();
  const mock = responses(['legacy'], '', 409);
  const close = vi.fn();
  render(
    <FeishuAccessDialog
      dag="review"
      project="ops"
      steps={['buy']}
      onClose={close}
    />
  );
  expect(await screen.findByRole('checkbox', { name: 'legacy' })).toBeChecked();
  await user.click(screen.getByRole('checkbox', { name: 'buy' }));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    /Settings changed/
  );
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(close).not.toHaveBeenCalled();
  const [path, req] = mock.mock.calls[1]!;
  expect(path).toBe('/base/ops-settings/feishu/access?dag=review&project=ops');
  expect(JSON.parse(req.body)).toEqual({
    revision: 12,
    projectId: 'p1',
    openId: '',
    steps: ['legacy', 'buy'],
  });
});
