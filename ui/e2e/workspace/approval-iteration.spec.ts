// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  getDAGRun,
  getStepStdout,
  showStepOutput,
  startDAG,
  waitForRunStatus,
} from '../helpers/e2e';
import {
  canvasNode,
  dagPath,
  expect,
  openWorkspace,
  signIn,
  test,
} from './fixtures';

test('an old approval cannot decide the next result after push-back @desktop', async ({
  page,
  request,
  inlineDAG,
}) => {
  test.setTimeout(150_000);
  await signIn(page);
  const { token, dagName, fileName } = await inlineDAG(
    `
shell: sh
steps:
  - name: review
    run: echo "feedback=\${FEEDBACK:-}"
    approval:
      prompt: Approve the release
      input: [FEEDBACK]
      required: [FEEDBACK]
  - name: publish
    depends: [review]
    run: echo published
`,
    'e2e-approval'
  );
  const runId = await startDAG(request, token, fileName);
  const step = `/api/v1/dag-runs/${encodeURIComponent(dagName)}/${encodeURIComponent(runId)}/steps/review`;
  const headers = { Authorization: `Bearer ${token}` };
  const dialog = page.getByRole('dialog', { name: 'Approve: review' });
  const approve = { name: 'Approve', exact: true };
  async function openReview(feedback: string) {
    await openWorkspace(page, dagPath(fileName, runId));
    await canvasNode(page, 'steps[0]').dblclick();
    const view = page.getByTestId('ndv');
    await showStepOutput(view);
    const actions = view.getByTestId('ww-step-manual-actions');
    await actions.getByRole('button', approve).click();
    await dialog.getByLabel(/FEEDBACK/).fill(feedback);
  }
  async function submit(iteration: number, status: number) {
    const response = page.waitForResponse(
      (r) =>
        r.request().method() === 'POST' &&
        new URL(r.url()).pathname === step + '/approve'
    );
    await dialog.getByRole('button', approve).click();
    const result = await response;
    expect(new URL(result.url()).searchParams.get('expectedIteration')).toBe(
      String(iteration)
    );
    expect(result.status()).toBe(status);
  }

  await waitForRunStatus(request, token, dagName, runId, ['waiting']);
  await openReview('First result');
  // The reviewer misses the intervening run while another client sends it back.
  await page.context().setOffline(true);
  try {
    const retry = await request.post(
      step + '/push-back?remoteNode=local&expectedIteration=0',
      {
        headers,
        data: { inputs: { FEEDBACK: 'Add tests' } },
      }
    );
    expect(retry.status()).toBe(200);
    await expect
      .poll(
        () =>
          getStepStdout(request, token, dagName, runId, 'review', {
            retryNotFound: true,
          }),
        { timeout: 60_000 }
      )
      .toContain('feedback=Add tests');
    await waitForRunStatus(request, token, dagName, runId, ['waiting']);
  } finally {
    await page.context().setOffline(false);
  }

  await submit(0, 409);
  for (const action of ['reject', 'push-back']) {
    const stale = await request.post(
      step + `/${action}?remoteNode=local&expectedIteration=0`,
      {
        headers,
        data:
          action === 'reject'
            ? { reason: 'Old result' }
            : { inputs: { FEEDBACK: 'Old result' } },
      }
    );
    expect(stale.status()).toBe(409);
  }
  expect((await getDAGRun(request, token, dagName, runId)).status).toBe(
    'waiting'
  );

  await openReview('New result');
  await submit(1, 200);
  await waitForRunStatus(request, token, dagName, runId, ['succeeded']);
  expect(
    await getStepStdout(request, token, dagName, runId, 'publish')
  ).toContain('published');
});
