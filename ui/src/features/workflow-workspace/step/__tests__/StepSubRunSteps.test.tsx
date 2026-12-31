// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NodeStatus,
  Status,
  StatusLabel,
  type components,
} from '@/api/v1/schema';
import { RemoteNodeProvider } from '@/contexts/RemoteNodeContext';
import { SubRunOpenProvider } from '@/features/dags/components/common/SubRunStackModal';
import type { ApiNode, ApiDAGRunDetails } from '../../contracts';
import { StepSubRuns } from '../StepSubRuns';

const api = vi.hoisted(() => ({
  query: vi.fn(),
  progress: vi.fn(),
  open: vi.fn(),
  retry: vi.fn(),
  summaries: vi.fn(),
}));
vi.mock('@/hooks/api', () => ({ useClient: () => ({}), useQuery: api.query }));
vi.mock('@/features/dags/hooks/useStepProgress', () => ({
  useStepProgress: api.progress,
}));
vi.mock('../../data/useSubRuns', () => ({ useSubRuns: api.summaries }));
const child = (dagRunId: string) => ({ dagRunId, dagName: 'worker' });
const holder = {
  name: 'middle',
  dagRunId: 'nested',
  rootDAGRunName: 'root',
  rootDAGRunId: 'root-id',
} as ApiDAGRunDetails;
const fan = {
  step: { name: 'fan' },
  status: NodeStatus.Running,
  subRuns: [child('done'), child('active')],
  subRunsRepeated: [child('failed')],
} as ApiNode;
const nodes = [
  { step: { name: 'precheck' }, status: NodeStatus.Success },
  {
    step: { name: 'process' },
    status: NodeStatus.Running,
    progressRevision: 'rev1',
  },
  { step: { name: 'verify' }, status: NodeStatus.Skipped },
  { step: { name: 'report' }, status: NodeStatus.NotStarted },
];
const summary = (id: string, status: Status, statusLabel: StatusLabel) => ({
  ...child(id),
  status,
  statusLabel,
  startedAt: '2026-10-01T00:00:00Z',
});
type Init = { params: { path: { subDAGRunId: string } } };
function view(node = fan) {
  return (
    <MemoryRouter>
      <RemoteNodeProvider remoteNode="edge">
        <SubRunOpenProvider value={api.open}>
          <StepSubRuns node={node} holder={holder} parentSubDAGRunId="nested" />
        </SubRunOpenProvider>
      </RemoteNodeProvider>
    </MemoryRouter>
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  api.summaries.mockReturnValue({
    subRuns: [
      summary('active', Status.Running, StatusLabel.running),
      summary('done', Status.Success, StatusLabel.succeeded),
      summary('failed', Status.Failed, StatusLabel.failed),
    ],
  });
  api.query.mockImplementation((_: string, init: Init | null) => ({
    data: init
      ? {
          dagRunDetails: {
            dagRunId: init.params.path.subDAGRunId,
            name: 'worker',
            status: Status.Running,
            nodes,
          },
        }
      : undefined,
    mutate: api.retry,
  }));
  api.progress.mockReturnValue({
    history: {
      phases: [
        {
          name: 'Batch',
          sequence: 1,
          id: 'a',
          status: 'running',
          total: 40,
          current: 30,
        },
        {
          name: 'Batch',
          sequence: 2,
          id: 'b',
          status: 'running',
          total: 40,
          current: 18,
        },
        { name: 'Check', sequence: 3, status: 'success' },
      ],
    },
  });
});

describe('Inline child steps', () => {
  it('opens the active run, showing steps without logs and independent V2 counters', () => {
    render(view());
    expect(api.summaries).toHaveBeenCalledWith(
      { name: 'root', runId: 'root-id' },
      'nested'
    );
    expect(api.query).toHaveBeenCalledWith(
      '/dag-runs/{name}/{dagRunId}/sub-dag-runs/{subDAGRunId}',
      {
        params: {
          path: { name: 'root', dagRunId: 'root-id', subDAGRunId: 'active' },
          query: { remoteNode: 'edge' },
        },
      },
      expect.anything()
    );
    expect(screen.getByText('Skipped')).toBeVisible();
    expect(screen.getByText('Not started')).toBeVisible();
    expect(api.progress).toHaveBeenCalledWith(
      expect.objectContaining({
        stepName: 'process',
        revision: 'rev1',
        run: expect.objectContaining({
          rootDAGRunName: 'root',
          rootDAGRunId: 'root-id',
          dagRunId: 'active',
        }),
      }),
      expect.anything()
    );
    expect(
      screen
        .getAllByRole('progressbar')
        .map((el) => el.getAttribute('aria-valuenow'))
    ).toEqual(['30', '18']);
    expect(screen.getByText('75%')).toBeVisible();
    expect(screen.getByText('45%')).toBeVisible();
    expect(screen.getByText('Check')).toBeVisible();
    fireEvent.click(screen.getByText('report'));
    expect(api.open).toHaveBeenCalledWith({
      name: 'worker',
      dagRunId: 'active',
      step: 'report',
    });
  });
  it('selects one repeated child at a time and releases the query when collapsed', () => {
    render(view());
    const failed = screen.getByRole('button', { name: /Steps .*#03/ });
    fireEvent.click(failed);
    expect(api.query.mock.lastCall?.[1].params.path.subDAGRunId).toBe('failed');
    expect(screen.getAllByText('precheck')).toHaveLength(1);
    fireEvent.click(screen.getByText('verify'));
    expect(api.open).toHaveBeenCalledWith({
      name: 'worker',
      dagRunId: 'failed',
      step: 'verify',
    });
    fireEvent.click(failed);
    expect(api.query.mock.lastCall?.[1]).toBeNull();
    expect(screen.queryByText('precheck')).toBeNull();
  });
  it('does not show stale or denied step data after changing child', () => {
    api.query.mockReturnValue({
      data: {
        dagRunDetails: {
          dagRunId: 'active',
          rootDAGRunId: 'another-root',
          nodes,
        },
      },
      mutate: api.retry,
    });
    const v = render(view());
    expect(screen.queryByText('precheck')).toBeNull();
    fireEvent.click(screen.getByText('Retry'));
    expect(api.retry).toHaveBeenCalled();
    api.query.mockReturnValue({
      data: { dagRunDetails: { dagRunId: 'active', nodes } },
      error: { code: 403 },
      mutate: api.retry,
    });
    v.rerender(view());
    expect(screen.queryByText('precheck')).toBeNull();
    expect(api.progress).not.toHaveBeenCalled();
  });
  it('limits the number of rows and mounts no additional detail requests for a large fan-out', () => {
    const runs: components['schemas']['SubDAGRun'][] = Array.from(
      { length: 60 },
      (_, i) => child('child-' + i)
    );
    api.summaries.mockReturnValue({ subRuns: [] });
    render(view({ ...fan, subRuns: runs, subRunsRepeated: [] }));
    expect(screen.queryByText('#60: worker')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Show more/ }));
    expect(screen.getByText('#60: worker')).toBeVisible();
    expect(
      new Set(
        api.query.mock.calls.map(([, init]) => init?.params.path.subDAGRunId)
      )
    ).toEqual(new Set(['child-0']));
  });
});
