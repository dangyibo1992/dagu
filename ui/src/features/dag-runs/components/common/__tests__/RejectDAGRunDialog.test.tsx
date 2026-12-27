// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RejectDAGRunDialog } from '../RejectDAGRunDialog';

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  get: vi.fn(),
  showError: vi.fn(),
  showToast: vi.fn(),
}));

vi.mock('@/hooks/api', () => ({
  useClient: () => ({ POST: mocks.post, GET: mocks.get }),
}));

vi.mock('@/contexts/RemoteNodeContext', () => ({
  useRemoteNode: () => 'worker-a',
}));

vi.mock('@/components/ui/error-modal', () => ({
  useErrorModal: () => ({ showError: mocks.showError }),
}));

vi.mock('@/components/ui/simple-toast', () => ({
  useSimpleToast: () => ({ showToast: mocks.showToast }),
}));

function renderDialog() {
  const onOpenChange = vi.fn();
  const onSettled = vi.fn();
  render(
    <RejectDAGRunDialog
      open
      onOpenChange={onOpenChange}
      dagName="deploy"
      dagRunId="run-1"
      stepName="review"
      iteration={1}
      onSettled={onSettled}
    />
  );
  return { onOpenChange, onSettled };
}

describe('RejectDAGRunDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects the DAG run through one waiting approval', async () => {
    mocks.post.mockResolvedValueOnce({ error: undefined });
    const { onOpenChange, onSettled } = renderDialog();

    fireEvent.change(screen.getByLabelText('Rejection reason (optional)'), {
      target: { value: 'Needs revision' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));

    await waitFor(() => expect(onSettled).toHaveBeenCalledTimes(1));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(mocks.post).toHaveBeenCalledOnce();
    expect(mocks.post).toHaveBeenCalledWith(
      '/dag-runs/{name}/{dagRunId}/steps/{stepName}/reject',
      {
        params: {
          path: { name: 'deploy', dagRunId: 'run-1', stepName: 'review' },
          query: { remoteNode: 'worker-a', expectedIteration: 1 },
        },
        body: { reason: 'Needs revision' },
      }
    );
    expect(mocks.showToast).toHaveBeenCalledWith('DAG run rejected');
    expect(mocks.showError).not.toHaveBeenCalled();
  });

  it('keeps the original target when the next approval arrives', async () => {
    mocks.post.mockResolvedValueOnce({ error: { message: 'Review changed' } });
    const dialog = (stepName: string, iteration: number) => (
      <RejectDAGRunDialog
        open
        onOpenChange={vi.fn()}
        dagName="deploy"
        dagRunId="run-1"
        stepName={stepName}
        iteration={iteration}
        onSettled={vi.fn()}
      />
    );
    const { rerender } = render(dialog('review', 1));
    rerender(dialog('publish', 0));
    expect(screen.getByRole('dialog')).toHaveTextContent('review');
    expect(screen.getByRole('dialog')).not.toHaveTextContent('publish');
    expect(screen.getByRole('dialog')).toHaveTextContent('run-1');
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));

    await waitFor(() =>
      expect(mocks.showError).toHaveBeenCalledWith(
        'Failed to reject DAG run',
        'Review changed'
      )
    );
    expect(mocks.post.mock.calls[0]?.[1].params).toEqual({
      path: { name: 'deploy', dagRunId: 'run-1', stepName: 'review' },
      query: { remoteNode: 'worker-a', expectedIteration: 1 },
    });
    expect(mocks.showToast).not.toHaveBeenCalled();
  });

  it('reports transport failures and refreshes the run', async () => {
    mocks.post.mockRejectedValueOnce(new Error('Network unavailable'));
    const { onSettled } = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));

    await waitFor(() => expect(onSettled).toHaveBeenCalledTimes(1));
    expect(mocks.showError).toHaveBeenCalledWith(
      'Failed to reject DAG run',
      'Decision not confirmed. Reload the run before taking any further action.'
    );
    expect(mocks.get).toHaveBeenCalledOnce();
    expect(mocks.showToast).not.toHaveBeenCalled();
  });
});
