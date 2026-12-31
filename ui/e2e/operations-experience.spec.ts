// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  signInAsAdmin,
  loadStack,
  writeLocalDAG,
  uniqueName,
  waitForDAGAvailable,
  loginViaAPI,
} from './helpers/e2e';
import { expect, test } from './helpers/test';

test('filters users and exits a narrow edit dialog without changing accounts', async ({
  page,
}) => {
  const { auth } = await loadStack();
  const mutations: string[] = [];
  await signInAsAdmin(page, { defaultScope: true });
  await page.route('**/api/v1/users**', async (route) => {
    if (route.request().method() === 'GET') return route.continue();
    mutations.push(route.request().method());
    return route.abort();
  });
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto('/users');
  await page.getByTestId('user-search').fill(auth.adminUsername);
  await page.getByTestId('user-filter-active').click();
  await expect(
    page.locator('table').getByText(auth.adminUsername, { exact: true })
  ).toBeVisible();
  await page.getByTestId('user-filter-disabled').click();
  await expect(page.getByTestId(/^user-actions-/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add user' })).toHaveCount(0);
  await page.getByTestId('user-filter-active').click();
  await page.getByTestId(/^user-actions-/).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBeTruthy();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(mutations).toEqual([]);
});

test('recovers from a missing page and opens a template without creating a copy', async ({
  page,
  request,
}) => {
  const { auth } = await loadStack();
  const token = await loginViaAPI(
    request,
    auth.adminUsername,
    auth.adminPassword
  );
  const name = uniqueName('reuse-ops');
  const dag = await writeLocalDAG(
    name,
    'labels: [template]\ndisabled: true\nsteps:\n  - name: preflight\n    run: echo ready\n'
  );
  await waitForDAGAvailable(request, token, dag);
  await signInAsAdmin(page, { defaultScope: true });
  await page.goto('/old-workflow-page?token=private-example');
  await expect(
    page.getByRole('heading', { name: 'Page not found' })
  ).toBeVisible();
  await expect(page.locator('body')).not.toContainText('private-example');
  await page.getByRole('link', { name: 'Go to Workflows' }).click();
  await page.getByRole('button', { name: 'Create new DAG' }).click();
  await page.getByTestId('use-workflow-template').click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('button').filter({ hasText: name }).click();
  await expect(dialog).toContainText('preflight');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press('Control+k');
  await page.getByTestId('palette-filter-workflows').click();
  await page.getByRole('combobox').fill(name);
  await expect(
    page.getByRole('option').filter({ hasText: name })
  ).toBeVisible();
});
