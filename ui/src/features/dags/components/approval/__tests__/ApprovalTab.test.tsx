// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

// parity:test-approval-tab-untested parity:api-manual-actions
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  components,
  DAGRunDetailsWaitingBundleState as Bundle,
  NodeStatus,
  NodeStatusLabel,
  Status,
  StatusLabel,
} from '@/api/v1/schema';
import { useClient } from '@/hooks/api';
import { ApprovalTab } from '../ApprovalTab';

type Details = components['schemas']['DAGRunDetails'];
type Node = components['schemas']['Node'];

const postMock = vi.hoisted(() => vi.fn());
const permissions = vi.hoisted(() => vi.fn<() => string[] | undefined>());
vi.mock('@/lib/authSession', async (original) => ({
  ...(await original<object>()),
  opsPermissions: permissions,
}));
const canExecute = vi.hoisted(() => vi.fn(() => true));
vi.mock('@/contexts/AuthContext', () => ({
  useCanExecuteForWorkspace: canExecute,
}));
const requestProject = vi.hoisted(() => vi.fn(() => 'alpha'));

vi.mock('@/contexts/ProjectContext', () => ({
  useRequestProject: requestProject,
}));

vi.mock('@/hooks/api', () => ({
  useClient: vi.fn(),
  useQuery: (_path: string, init: unknown) => ({
    data: init
      ? { content: 'ready for review', totalLines: 1, lineCount: 1 }
      : undefined,
    isLoading: false,
  }),
}));

vi.mock('@/contexts/RemoteNodeContext', () => ({
  useRemoteNode: () => 'worker-a',
}));

function approvalNode(name: string, extra: Partial<Node> = {}): Node {
  return {
    step: {
      name,
      description: `Check ${name}`,
      approval: {
        prompt: `Approve ${name}?`,
        input: ['reason'],
        required: ['reason'],
      },
    },
    stdout: `/logs/${name}.out`,
    stderr: '',
    startedAt: '',
    finishedAt: '',
    status: NodeStatus.Waiting,
    statusLabel: NodeStatusLabel.waiting,
    retryCount: 0,
    doneCount: 0,
    ...extra,
  } as Node;
}

function approvalRun(extra: Partial<Details> = {}): Details {
  return {
    name: 'release',
    dagRunId: 'run-1',
    rootDAGRunName: '',
    rootDAGRunId: '',
    status: Status.Waiting,
    statusLabel: StatusLabel.waiting,
    autoRetryCount: 0,
    startedAt: '',
    finishedAt: '',
    log: '',
    nodes: [
      approvalNode('gate-a'),
      approvalNode('gate-b', {
        approvalIteration: 2,
        pushBackHistory: [
          {
            iteration: 1,
            by: 'alice',
            inputs: { reason: 'tests are red' },
          },
        ],
      }),
      {
        ...approvalNode('build'),
        step: { name: 'build' },
        status: NodeStatus.Success,
        statusLabel: NodeStatusLabel.succeeded,
      },
    ],
    ...extra,
  } as Details;
}

beforeEach(() => {
  postMock.mockResolvedValue({ error: undefined });
  vi.mocked(useClient).mockReturnValue({
    POST: postMock,
  } as unknown as ReturnType<typeof useClient>);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('ApprovalTab', () => {
  it('respects the restricted operation list when it only grants execution', () => {
    permissions.mockReturnValueOnce(['view', 'execute']);
    render(
      <ApprovalTab dagRun={approvalRun()} dagName="release" stepName="gate-a" />
    );
    for (const name of ['Approve', 'Retry', 'Reject'])
      expect(screen.getByRole('button', { name })).toBeDisabled();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('revokes the open review and disables every decision when run permission is lost', () => {
    const run = approvalRun({ workspace: 'prod' });
    const page = () => (
      <ApprovalTab dagRun={run} dagName="release" stepName="gate-a" />
    );
    const { rerender } = render(page());
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    canExecute.mockReturnValueOnce(false);
    rerender(page());
    expect(canExecute).toHaveBeenCalledWith('prod');
    expect(screen.queryByRole('dialog')).toBeNull();
    for (const name of ['Approve', 'Retry', 'Reject'])
      expect(screen.getByRole('button', { name })).toBeDisabled();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('does not expose a card or a log from a different project', () => {
    render(
      <ApprovalTab
        dagRun={approvalRun({ project: 'other' })}
        dagName="release"
      />
    );
    expect(screen.queryByTestId('approval-review-card')).toBeNull();
    expect(screen.queryByText('ready for review')).toBeNull();
  });

  it.each([
    { attemptId: 'attempt-2' },
    { approvalProjectId: 'recreated' },
    { waitingBundleDigest: 'f'.repeat(64) },
  ])('drops the dialog when its scope changes %j', (change) => {
    const page = (extra: Partial<Details>) => (
      <ApprovalTab
        dagRun={approvalRun({
          approvalProjectId: 'p1',
          attemptId: 'attempt-1',
          waitingBundleState: Bundle.verified,
          waitingBundleDigest: 'a'.repeat(64),
          ...extra,
        })}
        dagName="release"
        stepName="gate-a"
      />
    );
    const { rerender } = render(page({}));
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(screen.getByRole('dialog')).toBeVisible();
    rerender(page(change));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(postMock).not.toHaveBeenCalled();
  });

  it.each(['Approve', 'Retry', 'Reject'])(
    'binds %s to the reviewed attempt, project, digest and iteration',
    async (name) => {
      const digest = 'a'.repeat(64);
      const run = approvalRun({
        attemptId: 'attempt-1',
        approvalProjectId: 'p1',
        waitingBundleState: Bundle.verified,
        waitingBundleDigest: digest,
        gitCommit: 'b'.repeat(40),
        profileName: 'prod',
      });
      render(<ApprovalTab dagRun={run} dagName="release" stepName="gate-b" />);
      fireEvent.click(screen.getByRole('button', { name }));
      const dialog = within(screen.getByRole('dialog'));
      expect(dialog.getByTestId('review-scope')).toHaveTextContent('alpha');
      expect(dialog.getByTestId('review-scope')).toHaveTextContent('prod');
      expect(dialog.getByTestId('review-scope')).toHaveTextContent(
        'b'.repeat(40)
      );
      if (name !== 'Reject')
        fireEvent.change(dialog.getByLabelText(/reason/), {
          target: { value: 'reviewed' },
        });
      fireEvent.click(dialog.getByRole('button', { name }));
      await waitFor(() => expect(postMock).toHaveBeenCalledOnce());
      expect(postMock.mock.calls[0]?.[1].params.query).toMatchObject({
        expectedAttemptId: 'attempt-1',
        expectedProjectId: 'p1',
        expectedBundleDigest: digest,
        expectedIteration: 2,
      });
    }
  );

  it.each([Bundle.missing, Bundle.unavailable])(
    'leaves rejection available for %s files',
    (state) => {
      render(
        <ApprovalTab
          dagRun={approvalRun({ waitingBundleState: state })}
          dagName="release"
          stepName="gate-a"
        />
      );
      for (const name of ['Approve', 'Retry'])
        expect(screen.getByRole('button', { name })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled();
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Restore the reviewed files'
      );
    }
  );

  it('reads back a timed-out decision and prevents a second submission from that review', async () => {
    const run = approvalRun({
      waitingBundleState: Bundle.none,
      attemptId: 'a',
    });
    const GET = vi.fn().mockResolvedValue({ data: { dagRunDetails: run } });
    vi.mocked(useClient).mockReturnValue({
      POST: postMock,
      GET,
    } as unknown as ReturnType<typeof useClient>);
    postMock.mockResolvedValueOnce({ response: { status: 504 } });
    const onChanged = vi.fn();
    render(
      <ApprovalTab
        dagRun={run}
        dagName="release"
        stepName="gate-b"
        onChanged={onChanged}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText(/reason/), {
      target: { value: 'checked' },
    });
    const submit = dialog.getByRole('button', { name: 'Approve' });
    fireEvent.click(submit);
    expect(await dialog.findByRole('alert')).toHaveTextContent(
      'still shows this review as pending'
    );
    expect(submit).toBeDisabled();
    fireEvent.click(submit);
    expect(postMock).toHaveBeenCalledOnce();
    expect(postMock.mock.calls[0]?.[1].params.query.expectedBundleDigest).toBe(
      'none'
    );
    expect(GET).toHaveBeenCalledWith('/dag-runs/{name}/{dagRunId}', {
      params: {
        path: { name: 'release', dagRunId: 'run-1' },
        query: { remoteNode: 'worker-a' },
      },
      cache: 'no-store',
    });
    expect(onChanged).toHaveBeenCalledOnce();
  });

  it('keeps each prompt, output and action scoped to its approval', () => {
    render(<ApprovalTab dagRun={approvalRun()} dagName="release" />);
    const cards = screen.getAllByTestId('approval-review-card');
    expect(cards).toHaveLength(2);
    cards.forEach((card, i) => {
      const step = i === 0 ? 'gate-a' : 'gate-b';
      expect(within(card).getByText('Approve ' + step + '?')).toBeVisible();
      expect(card).toHaveTextContent('ready for review');
      for (const name of ['Approve', 'Retry', 'Reject'])
        expect(within(card).getByRole('button', { name })).toBeEnabled();
    });
    expect(cards[1]).toHaveTextContent('tests are red');
  });

  it('requires an explicit decision after typing, including during IME composition', () => {
    render(
      <ApprovalTab dagRun={approvalRun()} dagName="release" stepName="gate-a" />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = within(screen.getByRole('dialog'));
    const input = dialog.getByLabelText(/reason/);
    const submit = dialog.getByRole('button', { name: 'Approve' });
    fireEvent.change(input, { target: { value: '  ' } });
    expect(submit).toBeDisabled();
    fireEvent.change(input, { target: { value: 'checked' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(postMock).not.toHaveBeenCalled();
    expect(submit).toBeEnabled();
    expect(dialog.getByText('Required fields 1/1')).toBeVisible();
    expect(dialog.getByText('run-1')).toBeVisible();
  });

  it('shows optional inputs once and allows approval without them', async () => {
    const node = approvalNode('gate-a', {
      step: { name: 'gate-a', approval: { input: ['note', 'note'] } },
    });
    render(
      <ApprovalTab dagRun={approvalRun({ nodes: [node] })} dagName="release" />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByLabelText('note')).toHaveValue('');
    const submit = dialog.getByRole('button', { name: 'Approve' });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(postMock.mock.calls[0]?.[1].body.inputs).toBeUndefined();
  });

  it('renders the empty state as before without a step filter', () => {
    const { container } = render(
      <ApprovalTab dagRun={approvalRun({ nodes: [] })} dagName="release" />
    );
    expect(container.innerHTML).toBe(BASE_EMPTY);
  });

  it('shows only the card of the step filter', () => {
    render(
      <ApprovalTab dagRun={approvalRun()} dagName="release" stepName="gate-b" />
    );

    expect(screen.getByText('Approve gate-b?')).toBeVisible();
    expect(screen.queryByText('Approve gate-a?')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Approve' })).toHaveLength(1);
  });

  // The dock pads its tabs: the host drops the frame of the cards.
  it('drops the frame of the cards for a padded host', () => {
    const { container } = render(
      <ApprovalTab dagRun={approvalRun()} dagName="release" bare />
    );

    expect(screen.getAllByRole('button', { name: 'Approve' })).toHaveLength(2);
    expect(container.querySelector('.bg-surface')).toBeNull();
    expect(container.querySelector('.rounded-lg')).toBeNull();
  });

  it('shows the empty state for a step filter that waits for nothing', () => {
    render(
      <ApprovalTab dagRun={approvalRun()} dagName="release" stepName="build" />
    );

    expect(screen.getByText('No steps awaiting approval.')).toBeVisible();
  });

  // The server refuses an approval without its required inputs, so the
  // approve dialog asks for them and sends them.
  it('approves the step through the review dialog', async () => {
    render(
      <ApprovalTab dagRun={approvalRun()} dagName="release" stepName="gate-a" />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Approve: gate-a');
    const submit = within(dialog).getByRole('button', { name: 'Approve' });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/reason/), {
      target: { value: 'checked' },
    });
    fireEvent.click(submit);

    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith(
        '/dag-runs/{name}/{dagRunId}/steps/{stepName}/approve',
        {
          params: {
            path: { name: 'release', dagRunId: 'run-1', stepName: 'gate-a' },
            query: { remoteNode: 'worker-a', expectedIteration: 0 },
          },
          body: { inputs: { reason: 'checked' } },
        }
      )
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('rejects the step with its reason and tells the host', async () => {
    const onChanged = vi.fn();
    render(
      <ApprovalTab
        dagRun={approvalRun()}
        dagName="release"
        stepName="gate-a"
        onChanged={onChanged}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), {
      target: { value: 'not now' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));

    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith(
        '/dag-runs/{name}/{dagRunId}/steps/{stepName}/reject',
        {
          params: {
            path: { name: 'release', dagRunId: 'run-1', stepName: 'gate-a' },
            query: { remoteNode: 'worker-a', expectedIteration: 0 },
          },
          body: { reason: 'not now' },
        }
      )
    );
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('pushes the step back with the required inputs', async () => {
    render(
      <ApprovalTab dagRun={approvalRun()} dagName="release" stepName="gate-b" />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Previous Push-backs')).toBeVisible();
    const submit = within(dialog).getByRole('button', { name: 'Retry' });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/reason/), {
      target: { value: 'flaky test fixed' },
    });
    fireEvent.click(submit);

    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith(
        '/dag-runs/{name}/{dagRunId}/steps/{stepName}/push-back',
        {
          params: {
            path: { name: 'release', dagRunId: 'run-1', stepName: 'gate-b' },
            query: { remoteNode: 'worker-a', expectedIteration: 2 },
          },
          body: { inputs: { reason: 'flaky test fixed' } },
        }
      )
    );
  });

  it('addresses the root run for a step of a sub run', async () => {
    render(
      <ApprovalTab
        dagRun={approvalRun({
          name: 'child',
          dagRunId: 'sub-1',
          rootDAGRunName: 'release',
          rootDAGRunId: 'run-1',
        })}
        dagName="child"
        stepName="gate-a"
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/reason/), {
      target: { value: 'checked' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith(
        '/dag-runs/{name}/{dagRunId}/sub-dag-runs/{subDAGRunId}/steps/{stepName}/approve',
        {
          params: {
            path: {
              name: 'release',
              dagRunId: 'run-1',
              stepName: 'gate-a',
              subDAGRunId: 'sub-1',
            },
            query: { remoteNode: 'worker-a', expectedIteration: 0 },
          },
          body: { inputs: { reason: 'checked' } },
        }
      )
    );
  });

  it('keeps the dialog open and shows a refused approval', async () => {
    postMock.mockResolvedValue({ error: { message: 'not waiting' } });
    const onChanged = vi.fn();
    render(
      <ApprovalTab
        dagRun={approvalRun()}
        dagName="release"
        stepName="gate-a"
        onChanged={onChanged}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/reason/), {
      target: { value: 'checked' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    expect(await within(dialog).findByText('not waiting')).toBeVisible();
    // A refresh now could take the dialog and its error away.
    expect(onChanged).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onChanged).toHaveBeenCalledOnce();
  });

  // A push back runs the step again while a dialog is open. What the person
  // reviewed is the earlier result, so the server must refuse the decision.
  it.each(['Approve', 'Retry', 'Reject'])(
    'sends the reviewed iteration with %s after a push back',
    async (action) => {
      const run = (approvalIteration: number) =>
        approvalRun({
          nodes: [
            approvalNode('gate-a', {
              approvalIteration,
              step: { name: 'gate-a', approval: {} },
            }),
          ],
        });
      const { rerender } = render(
        <ApprovalTab dagRun={run(1)} dagName="release" />
      );
      fireEvent.click(screen.getByRole('button', { name: action }));
      rerender(<ApprovalTab dagRun={run(2)} dagName="release" />);
      const dialog = await screen.findByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: action }));

      await waitFor(() => expect(postMock).toHaveBeenCalledOnce());
      expect(postMock.mock.calls[0]?.[1].params.query).toEqual({
        remoteNode: 'worker-a',
        expectedIteration: 1,
      });
    }
  );

  it('discards a review when navigating to another run of the same DAG', () => {
    const { rerender } = render(
      <ApprovalTab dagRun={approvalRun()} dagName="release" stepName="gate-a" />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(screen.getByRole('dialog')).toBeVisible();
    rerender(
      <ApprovalTab
        dagRun={approvalRun({ dagRunId: 'run-2' })}
        dagName="release"
        stepName="gate-a"
      />
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('discards a review when a different project has the same run ID', () => {
    const review = () => (
      <ApprovalTab dagRun={approvalRun()} dagName="release" stepName="gate-a" />
    );
    const { rerender } = render(review());
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(screen.getByRole('dialog')).toBeVisible();
    requestProject.mockReturnValueOnce('beta');
    rerender(review());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(postMock).not.toHaveBeenCalled();
  });
});

const BASE_EMPTY =
  '<div class="text-center text-muted-foreground py-8 text-sm">No steps awaiting approval.</div>';
