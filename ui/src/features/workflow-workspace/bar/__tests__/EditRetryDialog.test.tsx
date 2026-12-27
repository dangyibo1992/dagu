// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { EditRetryDialog } from '../EditRetryDialog';

vi.mock('@/features/dags/components/dag-editor/DAGSpecReadOnly', () => ({
  default: ({ onRetried }: { onRetried(id: string): void }) => (
    <div className="monaco-editor">
      <textarea aria-label="YAML" />
      <div className="find-widget visible" />
      <button onClick={() => onRetried('run-2')}>Create</button>
    </div>
  ),
}));

function setup() {
  const onClose = vi.fn();
  const onRetried = vi.fn();
  render(
    <EditRetryDialog
      open
      dagName="release"
      dagRunId="run-1"
      fileName="release.yaml"
      onClose={onClose}
      onRetried={onRetried}
    />
  );
  return { onClose, onRetried };
}

it('identifies the source run and keeps draft edits when maximizing and restoring', async () => {
  const { onClose, onRetried } = setup();
  const editor = await screen.findByRole('textbox', { name: 'YAML' });
  expect(screen.getByText('release')).toBeVisible();
  expect(screen.getByText('run-1')).toBeVisible();
  fireEvent.change(editor, { target: { value: 'name: next' } });
  fireEvent.click(screen.getByRole('button', { name: 'Maximize dialog' }));
  fireEvent.click(screen.getByRole('button', { name: 'Restore dialog' }));
  expect(screen.getByRole('textbox')).toHaveValue('name: next');
  expect(onRetried).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Create' }));
  expect(onClose).toHaveBeenCalledOnce();
  expect(onRetried).toHaveBeenCalledWith('run-2');
});

it('lets Monaco consume Escape while searching before dismissing the dialog', async () => {
  const { onClose } = setup();
  const editor = await screen.findByRole('textbox', { name: 'YAML' });
  fireEvent.keyDown(editor, { key: 'Escape' });
  expect(onClose).not.toHaveBeenCalled();
  editor.parentElement
    ?.querySelector('.find-widget')
    ?.classList.remove('visible');
  fireEvent.keyDown(editor, { key: 'Escape' });
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
});
