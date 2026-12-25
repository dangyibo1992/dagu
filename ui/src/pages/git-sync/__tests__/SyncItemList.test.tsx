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
    empty: null,
  };
  const { rerender } = render(
    <SyncItemList {...props} onToggleSection={vi.fn()} />
  );
  fireEvent.click(screen.getByRole('button', { name: /alpha/ }));
  expect(screen.queryByTitle('alpha/src/run.py')).toBeNull();
  fireEvent.keyDown(screen.getByTitle('README.md'), { key: 'ArrowUp' });
  expect(props.onActivate).toHaveBeenCalledWith('beta/src/run.py', false);
  rerender(<SyncItemList {...props} />);
  expect(screen.getByTitle('alpha/src/run.py')).toBeVisible();
});
