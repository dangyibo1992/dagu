// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { SyncItemKind, SyncStatus } from '@/api/v1/schema';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/contexts/UserPreference', () => ({
  useUserPreferences: () => ({ preferences: { theme: 'light' } }),
  useResolvedTheme: () => 'light',
}));

import { SyncDiff } from '../SyncDiff';
import { SyncItemPanel } from '../SyncItemPanel';

const useQuery = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/api', () => ({ useQuery }));

const base = { itemId: 'scripts/run.sh', filePath: 'scripts/run.sh' };

describe('SyncDiff', () => {
  it('shows file history independently of the sync revision', () => {
    const { container } = render(
      <SyncDiff
        view="split"
        diff={{
          ...base,
          status: SyncStatus.synced,
          remoteCommit: 'a12345678',
          localContent: 'echo "$USER"',
          lastChange: {
            author: 'Alice',
            hash: 'abcdef012345',
            committedAt: '2026-12-01T10:05:00Z',
            subject: 'Update greeting',
          },
        }}
      />
    );
    expect(screen.getByText('Alice')).toBeVisible();
    expect(screen.getByText('abcdef01')).toBeVisible();
    expect(screen.getByText('Update greeting')).toBeVisible();
    expect(container.querySelector('time')).toHaveAttribute(
      'datetime',
      '2026-12-01T10:05:00Z'
    );
    expect(container.querySelector('.token.builtin')).toHaveTextContent('echo');
  });

  it.each([
    ['py', 'def run():'],
    ['yaml', 'name: hello'],
    ['mjs', 'const x = 1'],
    ['go', 'package main'],
  ])('highlights %s files', (ext, localContent) => {
    const { container } = render(
      <SyncDiff
        view="split"
        diff={{
          ...base,
          filePath: 'demo/file.' + ext,
          status: SyncStatus.synced,
          localContent,
        }}
      />
    );
    expect(container.querySelector('.token:not(.plain)')).toBeInTheDocument();
  });
  it('compares sizes instead of content for binary items', () => {
    render(
      <SyncDiff
        view="split"
        diff={{
          ...base,
          status: SyncStatus.modified,
          binary: true,
          localSize: 2048,
          remoteSize: 1024,
        }}
      />
    );

    expect(screen.getByText(/binary file/i)).toBeInTheDocument();
    expect(screen.getByText('2,048 bytes')).toBeInTheDocument();
    expect(screen.getByText('1,024 bytes')).toBeInTheDocument();
  });

  it('shows both versions of a text item side by side', () => {
    render(
      <SyncDiff
        view="split"
        diff={{
          ...base,
          status: SyncStatus.modified,
          localContent: 'local',
          remoteContent: 'remote',
          remoteCommit: 'abcdef0123',
        }}
      />
    );

    expect(screen.getByText('Repository at abcdef0')).toBeInTheDocument();
    expect(screen.getByText('This server')).toBeInTheDocument();
    expect(screen.getByText('local')).toBeInTheDocument();
  });

  it('says that the repository deleted the file', () => {
    render(
      <SyncDiff
        view="split"
        diff={{
          ...base,
          status: SyncStatus.conflict,
          localContent: 'echo local',
          remoteDeleted: true,
        }}
      />
    );

    expect(screen.getByText('Deleted in the repository.')).toBeInTheDocument();
    expect(screen.getByText('This server')).toBeVisible();
    expect(screen.queryByText('Repository')).toBeNull();
  });

  it('labels both origins in the single-column view', () => {
    render(
      <SyncDiff
        view="unified"
        diff={{
          ...base,
          status: SyncStatus.modified,
          remoteContent: 'remote',
          localContent: 'local',
          remoteCommit: 'abcdef012345',
        }}
      />
    );
    expect(screen.getByText('Repository at abcdef0')).toBeVisible();
    expect(screen.getByText('This server')).toBeVisible();
  });

  it('shows a change of the executable mode', () => {
    render(
      <SyncDiff
        view="split"
        diff={{
          ...base,
          status: SyncStatus.modified,
          localContent: 'echo ok',
          remoteContent: 'echo ok',
          localExecutable: true,
          remoteExecutable: false,
        }}
      />
    );

    expect(
      screen.getByText('Mode: remote regular, local executable')
    ).toBeInTheDocument();
    expect(screen.getByText('The file contents are identical.')).toBeVisible();
  });
});

describe('conflict resolution', () => {
  function open(deleted: boolean, canWrite = true, pushEnabled = true) {
    const item = {
      ...base,
      displayName: 'run.sh',
      status: SyncStatus.conflict,
      kind: SyncItemKind.file,
    };
    const actions = {
      canWrite,
      pushEnabled,
      onDiscard: vi.fn(),
      onPublish: vi.fn(),
      onMove: vi.fn(),
      onDelete: vi.fn(),
      onForget: vi.fn(),
    };
    useQuery.mockReturnValue({
      data: {
        ...item,
        localContent: 'echo test',
        remoteDeleted: deleted,
        remoteContent: deleted ? undefined : 'echo old',
      },
    });
    render(
      <SyncItemPanel
        row={{ itemId: item.itemId, item, kind: 'file' }}
        actions={actions}
        remoteNode="local"
        refreshKey={0}
      />
    );
    return actions;
  }

  it('warns about the local deletion and preserves both confirmation paths', () => {
    const actions = open(true);
    expect(screen.getByText(/removes the local file/)).toBeVisible();
    expect(screen.getByText(/restores the file/)).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Use the repository version' })
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Accept deletion' }));
    expect(actions.onDiscard).toHaveBeenCalledWith(base.itemId, true);
    fireEvent.click(screen.getByRole('button', { name: 'Publish mine' }));
    expect(actions.onPublish).toHaveBeenCalledWith(base.itemId, true);
  });

  it('excludes publishing from the advice when disabled', () => {
    open(false, true, false);
    expect(screen.getByText(/discards local edits/)).toBeVisible();
    expect(screen.queryByText(/Publishing replaces/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Publish mine' })).toBeNull();
  });

  it('shows the diff without destructive actions for a reader', () => {
    open(true, false);
    expect(screen.getByText('Deleted in the repository.')).toBeVisible();
    expect(screen.queryByText(/removes the local file/)).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Accept deletion' })
    ).toBeNull();
    expect(screen.queryByRole('button', { name: 'Publish mine' })).toBeNull();
  });
});
