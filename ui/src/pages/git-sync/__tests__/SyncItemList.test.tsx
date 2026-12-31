// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { SyncItemKind, SyncStatus } from '@/api/v1/schema';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SyncItemList, type SyncRow } from '../SyncItemList';

vi.mock('@/contexts/UserPreference', () => ({
  useResolvedTheme: () => 'light',
}));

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
  // During a search the full directory follows each matching basename.
  expect(screen.getByTitle('alpha/src/run.py')).toHaveTextContent('alpha/src');
  expect(screen.getByTitle('beta/src/run.py')).toHaveTextContent('beta/src');
  expect(screen.getByTitle('beta/src/run.py')).toHaveAccessibleDescription(
    'beta/src/run.py'
  );
});

it('separates the open file from batch selection, including folded files', () => {
  const rows = ['sync.yaml', 'prod/verify.yaml', 'fix.yaml'].map(
    (itemId, i): SyncRow => ({
      itemId,
      kind: 'file',
      item: {
        itemId,
        filePath: itemId,
        displayName: itemId,
        kind: SyncItemKind.file,
        status: i === 0 ? SyncStatus.synced : SyncStatus.conflict,
      },
    })
  );
  const selection = {
    selected: new Set(['prod/verify.yaml']),
    onToggle: vi.fn(),
    onToggleMany: vi.fn(),
  };
  const onActivate = vi.fn();
  render(
    <SyncItemList
      rows={rows}
      activeId="fix.yaml"
      onActivate={onActivate}
      selection={selection}
      isExpanded={() => true}
      isFolderOpen={() => false}
      onToggleSection={vi.fn()}
      onToggleFolder={vi.fn()}
      empty={null}
    />
  );
  expect(screen.getAllByRole('region')[0]).toHaveAccessibleName('Conflicts');
  expect(
    screen.getByRole('button', { name: 'Conflicts 1 of 2 selected' })
  ).toBeVisible();
  expect(screen.queryByTitle('prod/verify.yaml')).toBeNull();
  const current = screen.getByTitle('fix.yaml');
  expect(current).toHaveAttribute('aria-current', 'true');
  expect(screen.getByLabelText('Select fix.yaml')).not.toBeChecked();
  const all = screen.getByLabelText('Select all Conflicts');
  expect(all).toBePartiallyChecked();
  fireEvent.click(all);
  expect(selection.onToggleMany).toHaveBeenCalledWith(
    ['fix.yaml', 'prod/verify.yaml'],
    true
  );
  fireEvent.keyDown(current, { key: ' ' });
  expect(selection.onToggle).toHaveBeenCalledWith('fix.yaml');
  expect(onActivate).not.toHaveBeenCalled();
  fireEvent.keyDown(current, { key: 'Enter' });
  expect(onActivate).toHaveBeenCalledWith('fix.yaml', true);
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
