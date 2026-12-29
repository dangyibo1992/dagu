// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { chooseOption } from '@/test/chooseOption';
import { render, screen } from '@testing-library/react';
import userEvent from '@/test/userEvent';
import { describe, it, expect, vi } from 'vitest';
import VersionComparisonDialog from '../VersionComparisonDialog';

const state = vi.hoisted(() => ({ requested: vi.fn(), loadMore: vi.fn() }));
vi.mock('@/contexts/ProjectContext', () => ({
  useRequestProject: () => 'team',
}));
vi.mock('@/contexts/RemoteNodeContext', () => ({
  useRemoteNode: () => 'west',
}));
vi.mock('../../../data/useVisibleRuns', () => ({
  useHistoryRuns: () => ({
    runs: [
      { name: 'demo', dagRunId: 'first' },
      { name: 'demo', dagRunId: 'gone' },
      { name: 'demo', dagRunId: 'other-project', project: 'sensitive' },
      { name: 'unrelated', dagRunId: 'other-workflow' },
    ],
    older: { hasMore: true, loadMore: state.loadMore },
  }),
}));
vi.mock('@/hooks/api', () => ({
  useQuery: (
    path: string,
    init: null | {
      params: { path: { dagRunId?: string }; query: { remoteNode: string } };
    }
  ) => {
    if (!init) return {};
    state.requested(path, init);
    const id = init.params.path.dagRunId ?? 'saved';
    if (id === 'gone')
      return {
        data: { spec: 'steps: [{name: stale-data}]' },
        error: { message: 'private-error' },
      };
    return {
      data: { spec: 'steps: [{name: ' + id + ', run: private-script}]' },
    };
  },
}));
vi.mock('@/features/visual-editor/run/TextDiffView', () => ({
  TextDiffView: ({
    original,
    modified,
  }: {
    original: string;
    modified: string;
  }) => <pre data-testid="projected">{original + modified}</pre>,
}));

function show() {
  const close = vi.fn();
  const user = userEvent.setup();
  render(
    <VersionComparisonDialog
      runRef={{ name: 'demo', runId: 'current' }}
      fileName="demo.yaml"
      close={close}
    />
  );
  return { close, user };
}

describe('VersionComparisonDialog', () => {
  it('chooses and swaps historical snapshots, masks YAML and only queries the current workflow and node', async () => {
    const { close, user } = show();
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'team / west / demo.yaml'
    );
    const b = screen.getByRole('combobox', { name: 'Version B' });
    await user.click(b);
    const first = await screen.findByRole('option', { name: 'first' });
    expect(
      screen.queryByRole('option', { name: /other-project|other-workflow/ })
    ).toBeNull();
    await user.click(first);
    expect(state.requested).toHaveBeenCalledWith(
      '/dag-runs/{name}/{dagRunId}/spec',
      {
        params: {
          path: { name: 'demo', dagRunId: 'first' },
          query: { remoteNode: 'west' },
        },
      }
    );
    expect(screen.getByText('first', { selector: 'bdi' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Swap versions' }));
    expect(b).toHaveTextContent('current');
    await user.click(screen.getByRole('button', { name: 'YAML' }));
    expect(await screen.findByTestId('projected')).toHaveTextContent('first');
    expect(screen.getByRole('dialog')).not.toHaveTextContent('private-script');
    await user.click(screen.getByRole('button', { name: 'Load older' }));
    expect(state.loadMore).toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(close).toHaveBeenCalledOnce();
  });
  it('does not use stale data, a server message or the saved definition as a replacement', async () => {
    show();
    await chooseOption(
      screen.getByRole('combobox', { name: 'Version B' }),
      'gone'
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Cannot read this version'
    );
    expect(screen.getByRole('dialog')).not.toHaveTextContent(
      /stale-data|private-error/
    );
    expect(screen.queryAllByRole('heading', { name: /Steps/ })).toHaveLength(0);
  });
});
