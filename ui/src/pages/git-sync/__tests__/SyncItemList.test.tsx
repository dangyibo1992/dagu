// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { SyncItemKind, SyncStatus } from '@/api/v1/schema';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SyncItemList, type SyncRow } from '../SyncItemList';

it('folds paths independently and skips hidden files during navigation', () => {
  const rows = ['alpha/src/run.py', 'beta/src/run.py', 'README.md'].map(
    (itemId): SyncRow => ({
      itemId,
      kind: 'file',
      item: {
        itemId,
        filePath: itemId,
        displayName: itemId,
        kind: SyncItemKind.file,
        status: SyncStatus.synced,
      },
    })
  );
  const props = {
    rows,
    activeId: null,
    onActivate: vi.fn(),
    selection: null,
    isExpanded: () => true,
    isFolderOpen: () => true,
    onToggleFolder: vi.fn(),
    empty: null,
  };
  const { rerender } = render(
    <SyncItemList {...props} onToggleSection={vi.fn()} />
  );
  fireEvent.click(screen.getByRole('button', { name: /alpha/ }));
  expect(props.onToggleFolder).toHaveBeenCalledWith('synced/alpha');
  rerender(
    <SyncItemList
      {...props}
      isFolderOpen={(id) => id !== 'synced/alpha'}
      onToggleSection={vi.fn()}
    />
  );
  expect(screen.queryByTitle('alpha/src/run.py')).toBeNull();
  fireEvent.keyDown(screen.getByTitle('README.md'), { key: 'ArrowUp' });
  expect(props.onActivate).toHaveBeenCalledWith('beta/src/run.py', false);
  rerender(<SyncItemList {...props} />);
  expect(screen.getByTitle('alpha/src/run.py')).toBeVisible();
});

it('keeps large closed subtrees out of the DOM', () => {
  const rows = Array.from({ length: 2000 }, (_, i): SyncRow => {
    const itemId = 'workflow/src/module-' + i + '.py';
    return {
      itemId,
      kind: 'file',
      item: {
        itemId,
        displayName: itemId,
        filePath: itemId,
        status: SyncStatus.synced,
        kind: SyncItemKind.file,
      },
    };
  });
  const isFolderOpen = vi.fn(() => false);
  const { container } = render(
    <SyncItemList
      rows={rows}
      activeId={null}
      selection={null}
      empty={null}
      onActivate={vi.fn()}
      isExpanded={() => true}
      onToggleSection={vi.fn()}
      isFolderOpen={isFolderOpen}
      onToggleFolder={vi.fn()}
    />
  );
  expect(container.querySelectorAll('li')).toHaveLength(1);
  expect(isFolderOpen).not.toHaveBeenCalledWith('synced/workflow/src');
});
