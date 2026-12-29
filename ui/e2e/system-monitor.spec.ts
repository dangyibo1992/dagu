// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { signInAsAdmin } from './helpers/e2e';
import { expect, test } from './helpers/test';

test('monitors services and reviews worker changes without applying them', async ({
  page,
}) => {
  const changes: string[] = [];
  const time = new Date().toISOString();
  const workers = ['infra-01', 'infra-02'].map((id, index) => ({
    id,
    connection: 'certificate',
    certificateId: 'shared',
    inviteId: 'ops',
    healthStatus: index ? 'warning' : 'healthy',
    totalPollers: 2,
    busyPollers: 1,
    versionDrift: 'none',
    labels: { region: 'west' },
    runningTasks: [
      { dagName: 'example', dagRunId: 'job-' + index, startedAt: time },
    ],
    lastHeartbeatAt: time,
  }));
  await page.route('**/api/v1/**', async (route) => {
    const u = new URL(route.request().url()),
      path = u.pathname;
    if (
      (path.includes('/workers') || path.includes('/services/')) &&
      route.request().method() !== 'GET'
    ) {
      changes.push(path);
      return route.abort();
    }
    if (path.endsWith('/workers'))
      return route.fulfill({ json: { workers, errors: [] } });
    if (path.endsWith('/workers/invites'))
      return route.fulfill({ json: { invites: [] } });
    if (path.endsWith('/services/resources/history'))
      return route.fulfill({
        json: {
          cpu: [
            {
              timestamp: Math.floor(Date.now() / 1000),
              value: u.searchParams.get('duration') === '5m' ? 72 : 32,
            },
          ],
        },
      });
    return route.continue();
  });
  await signInAsAdmin(page, { defaultScope: true });
  await page.goto('/system-status?section=resources');
  await expect(page.getByTestId('resource-window-15m')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  const more = page.getByTestId('resource-window-more');
  await expect(page.getByTestId('resource-window-6h')).toBeHidden();
  await more.click();
  await page.getByTestId('resource-window-6h').click();
  await expect(page).toHaveURL(/duration=6h/);
  await expect(more).toHaveAttribute('aria-pressed', 'true');
  await more.click();
  await page.getByTestId('resource-window-custom').click();
  await page
    .getByRole('dialog', { name: 'Custom range' })
    .getByRole('button', { name: 'Apply', exact: true })
    .click();
  await expect(page).toHaveURL(
    (url) => url.searchParams.has('from') && url.searchParams.has('to')
  );
  const range = new URL(page.url()).searchParams;
  expect(Number(range.get('to')) - Number(range.get('from'))).toBe(6 * 3600);
  await page.getByTestId('resource-window-5m').click();
  await expect(page).not.toHaveURL(/[?&](from|to)=/);
  await expect(page.getByTestId('resource-chart').first()).toContainText(
    '72.0%'
  );
  await page.getByTestId('resource-samples').first().click();
  await expect(page.getByTestId('resource-plot')).toBeVisible();
  await page.getByTestId('resource-details-tab').click();
  await expect(page.getByTestId('resource-sample-table')).toContainText(
    '72.0%'
  );
  await page.keyboard.press('Escape');
  await page.getByTestId('system-section-workers').click();
  await expect(page).toHaveURL(/duration=5m/);
  await page.getByTestId('worker-filter-attention').click();
  await expect(page.getByTestId('worker-row')).toHaveCount(1);
  await page
    .getByRole('button', { name: 'Remove infra-02', exact: true })
    .click();
  await expect(page.getByTestId('worker-impact')).toBeVisible();
  await expect(page.getByRole('dialog')).toContainText('infra-01');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('worker-impact')).toHaveCount(0);
  expect(changes).toEqual([]);
});
