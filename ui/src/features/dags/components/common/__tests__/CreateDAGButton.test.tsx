// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppBarContext } from '@/contexts/AppBarContext';
import { WorkspaceKind } from '@/lib/workspace';
import CreateDAGButton from '../CreateDAGButton';

const { postMock, getMock, queryMock, copyMock } = vi.hoisted(() => ({
  postMock: vi.fn(),
  copyMock: vi.fn(),
  getMock: vi.fn(),
  queryMock: vi.fn(),
}));

vi.mock('@/lib/clipboard', () => ({ copyText: copyMock }));
vi.mock('@/contexts/AuthContext', () => ({
  useCanWrite: () => true,
}));

vi.mock('@/hooks/api', () => ({
  useQuery: queryMock,
  useClient: () => ({
    GET: getMock,
    POST: postMock,
  }),
}));

function renderButton() {
  render(
    <AppBarContext.Provider
      value={{
        title: '',
        setTitle: vi.fn(),
        remoteNodes: ['local'],
        setRemoteNodes: vi.fn(),
        selectedRemoteNode: 'local',
        selectRemoteNode: vi.fn(),
        workspaces: [{ id: 'workspace-1', name: 'ops' }],
        workspaceSelection: {
          kind: WorkspaceKind.workspace,
          workspace: 'ops',
        },
        selectWorkspace: vi.fn(),
      }}
    >
      <CreateDAGButton />
    </AppBarContext.Provider>
  );
}

describe('CreateDAGButton', () => {
  beforeEach(() => {
    postMock.mockReset();
    getMock.mockReset();
    queryMock.mockReset();
  });

  it('creates new DAGs with the selected workspace label', async () => {
    postMock.mockResolvedValueOnce({
      error: { message: 'stop before redirect' },
    });

    renderButton();

    fireEvent.click(screen.getByRole('button', { name: 'Create new DAG' }));
    fireEvent.change(screen.getByLabelText('Workflow name'), {
      target: { value: 'header-new-dag' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => expect(postMock).toHaveBeenCalled());

    expect(postMock).toHaveBeenCalledWith('/dags', {
      params: {
        query: {
          remoteNode: 'local',
        },
      },
      body: {
        name: 'header-new-dag',
        spec: expect.stringContaining('workspace=ops'),
      },
    });
  });

  const source = {
    data: {
      dag: { labels: ['template', 'workspace=ops'] },
      spec: 'labels: [template, workspace=ops]\nsteps: [{name: ready, run: echo ready}]',
      errors: [],
    },
  };
  async function selectTemplate() {
    queryMock.mockReturnValue({
      data: {
        dags: [{ fileName: 'preflight' }],
        pagination: { hasNextPage: false },
      },
    });
    getMock.mockResolvedValueOnce(source);
    renderButton();
    fireEvent.click(screen.getByRole('button', { name: 'Create new DAG' }));
    expect(queryMock).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Workflow name'), {
      target: { value: 'from-template' },
    });
    fireEvent.click(screen.getByTestId('use-workflow-template'));
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
    fireEvent.click(await screen.findByRole('button', { name: 'preflight' }));
    expect(await screen.findByText('ready')).toBeVisible();
    expect(queryMock).toHaveBeenCalledWith(
      '/dags',
      expect.objectContaining({
        params: {
          query: expect.objectContaining({
            remoteNode: 'local',
            workspace: 'ops',
            labels: 'template',
          }),
        },
      }),
      expect.anything()
    );
  }

  it('creates from a reviewed template only after rechecking the saved source', async () => {
    await selectTemplate();
    expect(
      screen.getByRole('button', { name: 'Copy YAML for ready' })
    ).toBeVisible();
    getMock.mockResolvedValueOnce(source);
    postMock.mockResolvedValueOnce({
      error: { message: 'sensitive detail' },
      response: { status: 409 },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(
      await screen.findByText('A workflow with this name already exists.')
    ).toBeVisible();
    expect(screen.queryByText('sensitive detail')).toBeNull();
    expect(getMock).toHaveBeenCalledTimes(2);
    expect(postMock).toHaveBeenCalledWith('/dags', {
      params: { query: { remoteNode: 'local' } },
      body: {
        name: 'from-template',
        spec: expect.stringContaining('disabled: true'),
      },
    });
  });

  it('copies just the requested step without creating a new workflow', async () => {
    await selectTemplate();
    copyMock.mockResolvedValueOnce(true);
    fireEvent.click(
      screen.getByRole('button', { name: 'Copy YAML for ready' })
    );
    await waitFor(() =>
      expect(copyMock).toHaveBeenCalledWith(
        expect.stringContaining('echo ready')
      )
    );
    expect(copyMock.mock.calls[0]?.[0]).not.toContain('workspace=ops');
    expect(postMock).not.toHaveBeenCalled();
  });

  it('blocks creation when a template changed after selection', async () => {
    await selectTemplate();
    getMock.mockResolvedValueOnce({
      data: { ...source.data, spec: source.data.spec + '\n# changed' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(
      await screen.findByText(
        'The template changed or is unavailable. Select it again.'
      )
    ).toBeVisible();
    expect(postMock).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
  });

  it('names the length limit for a long name', () => {
    renderButton();

    fireEvent.click(screen.getByRole('button', { name: 'Create new DAG' }));
    fireEvent.change(screen.getByLabelText('Workflow name'), {
      target: { value: 'a'.repeat(41) },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    expect(
      screen.getByText('DAG name must be 40 characters or less')
    ).toBeVisible();
    expect(postMock).not.toHaveBeenCalled();
  });
});
