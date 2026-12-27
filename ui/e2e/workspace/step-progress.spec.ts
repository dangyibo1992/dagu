// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loadStack, startDAG, waitForRunStatus } from '../helpers/e2e';
import {
  dagPath,
  expect,
  openWorkspace,
  runToEnd,
  signIn,
  test,
} from './fixtures';

/** A per-workflow file the shell and the test can both see. */
function marker(stateDir: string, name: string) {
  return path.join(stateDir, name).split(path.sep).join('/');
}

test('follows reported step progress and restores its history @desktop', async ({
  page,
  request,
  inlineDAG,
}) => {
  test.setTimeout(150_000);
  await signIn(page);
  const { stateDir } = await loadStack();
  // Hold each update until the browser has seen the one before it.
  const gate = (name: string) => marker(stateDir, name);
  const { fileName, dagName, token } = await inlineDAG(
    (name) => `
shell: sh
steps:
  - name: legacy
    run: |
      echo '::dagu::{"event":"phase_start","name":"ignored"}'
  - name: patch
    depends: [legacy]
    progress: true
    run: |
      echo '::dagu::{"event":"phase_start","name":"install"}'
      while [ ! -f "${gate(name)}.update" ]; do sleep 0.2; done
      echo '::dagu::{"event":"progress","current":26,"total":40,"message":"Applying updates"}'
      while [ ! -f "${gate(name)}.finish" ]; do sleep 0.2; done
      echo '::dagu::{"event":"phase_end","name":"install","status":"success"}'
      echo '::dagu::{"event":"phase_start","name":"verify"}'
      echo '::dagu::{"event":"phase_end","name":"verify","status":"failed","message":"Pending updates"}'
`,
    'e2e-progress'
  );
  const runId = await startDAG(request, token, fileName);
  const url = dagPath(fileName, runId);
  const panel = page.getByTestId('ww-step-panel');
  const tab = panel.getByRole('tab', { name: 'Progress', exact: true });
  const progress = panel.getByTestId('step-progress');
  const bar = progress.getByRole('progressbar', { name: 'install' });
  const update = gate(dagName) + '.update';
  const finish = gate(dagName) + '.finish';
  try {
    await openWorkspace(page, url + '&step=patch');
    await tab.press('Enter', { timeout: 30_000 });
    await expect(progress).toContainText('Reported by the program');
    await expect(progress).toContainText('install');
    await expect(progress).toContainText('Running');
    await expect(progress).not.toContainText('%');
    await expect(bar).toHaveCount(0);

    await writeFile(update, '');
    await expect(progress).toContainText('Applying updates', {
      timeout: 30_000,
    });
    await expect(progress).toContainText('26/40');
    await expect(progress).toContainText('65%');
    await expect(bar).toHaveAttribute('aria-valuenow', '26');
    await expect(bar).toHaveAttribute('aria-valuemax', '40');
  } finally {
    await Promise.all([writeFile(update, ''), writeFile(finish, '')]);
  }

  // Only the exit code decides the result, even if a phase reports failure.
  await waitForRunStatus(request, token, dagName, runId, ['succeeded']);
  await expect(progress).toContainText('Pending updates', { timeout: 30_000 });
  await page.reload();
  await tab.click({ timeout: 30_000 });
  await expect(progress).toContainText('install');
  await expect(progress).toContainText('Succeeded');
  await expect(progress).toContainText('verify');
  await expect(progress).toContainText('Failed');
  await progress.getByRole('button', { name: 'View log' }).click();
  await expect(panel.getByTestId('ww-step-log')).toContainText('::dagu::', {
    timeout: 30_000,
  });

  await openWorkspace(page, url + '&step=legacy');
  await expect(panel.getByTestId('ww-step-facts-status')).toHaveText(
    'Succeeded'
  );
  await expect(tab).toHaveCount(0);
});

test('keeps parallel phases independent during execution and after reload @desktop', async ({
  page,
  request,
  inlineDAG,
}) => {
  test.setTimeout(150_000);
  await signIn(page);
  const { stateDir } = await loadStack();
  const gate = (name: string) => marker(stateDir, name);
  const { fileName, dagName, token } = await inlineDAG(
    (name) => `
shell: sh
steps:
  - name: batch
    progress: true
    run: |
      echo '::dagu::{"version":2,"event":"phase_start","id":"a","name":"Work"}'
      echo '::dagu::{"version":2,"event":"phase_start","id":"b","name":"Work"}'
      echo '::dagu::{"version":2,"event":"progress","id":"b","current":3,"total":4}'
      echo '::dagu::{"version":2,"event":"progress","id":"a","current":1,"total":5}'
      while [ ! -f "${gate(name)}.next" ]; do sleep 0.2; done
      echo '::dagu::{"version":2,"event":"phase_end","id":"b","status":"failed"}'
      echo '::dagu::{"version":2,"event":"progress","id":"a","current":4,"total":5}'
      while [ ! -f "${gate(name)}.done" ]; do sleep 0.2; done
      echo '::dagu::{"version":2,"event":"phase_end","id":"a","status":"success"}'
`,
    'e2e-parallel'
  );
  const runId = await startDAG(request, token, fileName);
  const panel = page.getByTestId('ww-step-panel');
  const tab = panel.getByRole('tab', { name: 'Progress', exact: true });
  const progress = panel.getByTestId('step-progress');
  const a = progress.getByRole('progressbar', { name: 'Work (a) #1' });
  const b = progress.getByRole('progressbar', { name: 'Work (b) #2' });
  const next = gate(dagName) + '.next';
  const done = gate(dagName) + '.done';
  try {
    await openWorkspace(page, dagPath(fileName, runId) + '&step=batch');
    await tab.press('Enter', { timeout: 30_000 });
    const summary = page.getByTestId('ve-node-progress');
    await expect(summary).toContainText('Running 2');
    await expect(progress).toContainText('Running 2');
    await expect(a).toHaveAttribute('aria-valuenow', '1');
    await expect(b).toHaveAttribute('aria-valuenow', '3');
    await writeFile(next, '');
    await expect(progress).toContainText('Failed 1', { timeout: 30_000 });
    await expect(summary).toContainText('Failed 1');
    await expect(summary).toContainText('Running 1');
    await expect(progress).toContainText('Running 1');
    await expect(a).toHaveAttribute('aria-valuenow', '4');
    await expect(b).toHaveAttribute('aria-valuenow', '3');
  } finally {
    await Promise.all([writeFile(next, ''), writeFile(done, '')]);
  }
  await waitForRunStatus(request, token, dagName, runId, ['succeeded']);
  await page.reload();
  await tab.click({ timeout: 30_000 });
  await expect(
    progress
      .getByRole('listitem')
      .filter({ has: page.getByText('a', { exact: true }) })
  ).toContainText('Succeeded');
  await expect(
    progress
      .getByRole('listitem')
      .filter({ has: page.getByText('b', { exact: true }) })
  ).toContainText('Failed');
});

test('pages from progress to the final event past a low log estimate @desktop', async ({
  page,
  request,
  inlineDAG,
}) => {
  await signIn(page);
  // Long lines fill the first MiB sample, so the estimate misses the short tail.
  const dag = await inlineDAG(
    `
shell: sh
steps:
  - name: patch
    progress: true
    run: |
      echo '::dagu::{"event":"phase_start","name":"install"}'
      awk 'BEGIN {
        for (i = 1; i <= 420; i++) printf "%03000d\\n", i
        for (i = 1; i <= 2080; i++) print "entry-" i
      }'
      echo '::dagu::{"event":"phase_end","name":"install","status":"success","message":"Reached final line"}'
`,
    'e2e-paged'
  );
  const runId = await runToEnd({ request, token: dag.token }, dag);
  await openWorkspace(page, dagPath(dag.fileName, runId) + '&step=patch');
  const panel = page.getByTestId('ww-step-panel');
  await panel.getByRole('tab', { name: 'Progress', exact: true }).click();
  const progress = panel.getByTestId('step-progress');
  await expect(progress).toContainText('Reached final line');
  await progress.getByRole('button', { name: 'View log' }).click();

  const log = panel.getByTestId('ww-step-log');
  const output = log.getByRole('region', { name: 'Step output' });
  const next = log.getByRole('button', { name: 'Next page' });
  await log.getByRole('button', { name: 'Page View', exact: true }).click();
  await expect(output).toContainText('entry-579');
  await next.click();
  await expect(output).toContainText('entry-1579');
  await next.click();
  await expect(log).toContainText('Showing 502 of 2502 lines');
  await expect(output).toContainText('Reached final line');
  await expect(next).toBeDisabled();
});

test('keeps an interrupted phase out of a retry with no events @desktop', async ({
  page,
  request,
  inlineDAG,
}) => {
  await signIn(page);
  const { stateDir } = await loadStack();
  const dag = await inlineDAG(
    (name) => `
shell: sh
steps:
  - name: patch
    progress: true
    retry_policy: { limit: 1, interval_sec: 0 }
    run: |
      if [ -f "${marker(stateDir, name)}" ]; then echo complete; exit 0; fi
      touch "${marker(stateDir, name)}"
      echo '::dagu::{"event":"phase_start","name":"first-attempt"}'
      exit 1
`,
    'e2e-retry'
  );
  const runId = await runToEnd({ request, token: dag.token }, dag);
  await openWorkspace(
    page,
    dagPath(dag.fileName, runId) + '&step=patch&dock=progress'
  );
  const progress = page.getByTestId('ww-dock').getByTestId('step-progress');
  await expect(progress).toContainText('Attempt 2 of 2', { timeout: 30_000 });
  await expect(progress).toContainText('No phases reported for this attempt.');
  await expect(progress).not.toContainText('first-attempt');
  await progress.getByRole('button', { name: 'Previous attempt' }).click();
  await expect(progress).toContainText('first-attempt');
  await expect(progress).toContainText('Interrupted');
  await progress.getByRole('button', { name: 'Next attempt' }).click();
  await expect(progress).toContainText('No phases reported for this attempt.');
  await expect(progress).not.toContainText('first-attempt');
});
