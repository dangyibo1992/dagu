// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later
import { chooseOption } from '@/test/chooseOption';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, it, expect, vi } from 'vitest';
import { NodeStatus, Status, type components } from '@/api/v1/schema';
import { ApprovalCenter } from '../ApprovalCenter';

const client = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn() }));
vi.mock('@/hooks/api', () => ({
  useClient: () => client,
  useQuery: () => ({
    data: { content: 'sha256:checked', totalLines: 1, lineCount: 1 },
    isLoading: false,
  }),
}));
vi.mock('@/contexts/AuthContext', () => ({
  useCanExecuteForWorkspace: () => true,
}));
vi.mock('@/contexts/ProjectContext', () => ({
  useRequestProject: () => 'prod',
}));
vi.mock('@/contexts/RemoteNodeContext', () => ({
  useRemoteNode: () => 'local',
}));

const approval = {
  outcome: 'pending',
  step: 'Promote',
  attemptId: 'a',
  iteration: 1,
  actor: '',
  requestedAt: '2026-10-12T10:00:00Z',
  decidedAt: '',
};
const image = {
  name: 'image',
  dagRunId: 'build1',
  status: Status.Waiting,
  statusLabel: 'waiting',
  approvals: [approval],
} as components['schemas']['DAGRunSummary'];
const patch = {
  ...image,
  name: 'patch',
  dagRunId: 'patch-2',
  status: Status.Failed,
  statusLabel: 'failed',
  approvals: [{ ...approval, outcome: 'approved', actor: 'Alex' }],
};
const details = {
  ...image,
  attemptId: 'a',
  nodes: [
    {
      step: {
        name: 'Promote',
        approval: {
          prompt: 'Verify digest',
          input: ['ticket'],
          required: ['ticket'],
        },
      },
      stdout: 'log',
      status: NodeStatus.Waiting,
      approvalIteration: 1,
    },
  ],
};
const refresh = vi.fn();
function open() {
  render(
    <MemoryRouter>
      <ApprovalCenter
        scope={{ remoteNode: 'local', workspace: 'all', project: 'prod' }}
        waiting={[image]}
        refresh={refresh}
        version={0}
        runHref={() => '/run'}
        moreWaiting={false}
        loadWaiting={vi.fn()}
        loadingWaiting={false}
      />
    </MemoryRouter>
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  client.GET.mockResolvedValue({
    data: { approvalsIncluded: true, dagRuns: [patch] },
  });
  client.POST.mockResolvedValue({});
});
it('separates a patch decision from a failed execution and searches by actor', async () => {
  open();
  expect(screen.getByRole('button', { name: /Pending/ })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Processed' }));
  await chooseOption(
    screen.getByRole('combobox', { name: 'Decision' }),
    /^Approved /
  );
  expect(await screen.findByText('Alex')).toBeInTheDocument();
  await chooseOption(
    screen.getByRole('combobox', { name: 'Decision' }),
    /^Rejected /
  );
  expect(screen.queryByText('Alex')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'All' }));
  expect(screen.queryByRole('combobox', { name: 'Decision' })).toBeNull();
  expect(screen.getByText('Alex')).toBeInTheDocument();
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: 'nobody' },
  });
  expect(screen.queryByText('Alex')).not.toBeInTheDocument();
});
it('lets desktop users open individual decisions directly and keeps the filter on resize', async () => {
  let wide = true;
  let change = () => {};
  vi.stubGlobal('matchMedia', () => ({
    matches: wide,
    addEventListener: (_: string, cb: () => void) => {
      change = cb;
    },
    removeEventListener: () => {},
  }));
  try {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Approved' }));
    expect(await screen.findByText('Alex')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Decision' })).toBeNull();
    wide = false;
    act(() => change());
    expect(
      screen.getByRole('combobox', { name: 'Decision' })
    ).toHaveTextContent('Approved (1)');
    expect(screen.getByText('Alex')).toBeInTheDocument();
  } finally {
    vi.unstubAllGlobals();
  }
});
it('submits an image gate with required input without navigating', async () => {
  open();
  client.GET.mockResolvedValueOnce({ data: { dagRunDetails: details } });
  fireEvent.click(screen.getByRole('button', { name: 'Review' }));
  expect(await screen.findByText('Verify digest')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
  const input = await screen.findByLabelText(/ticket/);
  fireEvent.change(input, { target: { value: 'CHG-8' } });
  const dialog = within(input.closest('[role=dialog]')! as HTMLElement);
  fireEvent.click(dialog.getByRole('button', { name: 'Approve' }));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(client.POST).toHaveBeenCalledWith(
    '/dag-runs/{name}/{dagRunId}/steps/{stepName}/approve',
    expect.objectContaining({
      params: expect.objectContaining({
        query: expect.objectContaining({
          expectedIteration: 1,
          expectedAttemptId: 'a',
        }),
      }),
      body: { inputs: { ticket: 'CHG-8' } },
    })
  );
});
it('refuses a stale attempt', async () => {
  open();
  client.GET.mockResolvedValueOnce({
    data: { dagRunDetails: { ...details, attemptId: 'b' } },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Review' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'approval changed'
  );
  expect(client.POST).not.toHaveBeenCalled();
});
