// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { YamlEditorBar } from '../YamlEditorBar';

function createEditor() {
  let position = { lineNumber: 4, column: 2 };
  let wordWrap = 'on';
  const run = vi.fn();
  const dispose = vi.fn();
  let cursorChanged: (e: { position: typeof position }) => void;
  let modelChanged: () => void;
  let configChanged: () => void;
  const editor = {
    focus: vi.fn(),
    getAction: vi.fn(() => ({ run })),
    getPosition: () => position,
    getRawOptions: () => ({ wordWrap }),
    updateOptions: vi.fn((options: { wordWrap: string }) => {
      wordWrap = options.wordWrap;
      configChanged();
    }),
    onDidChangeCursorPosition: (cb: typeof cursorChanged) => {
      cursorChanged = cb;
      return { dispose };
    },
    onDidChangeModel: (cb: typeof modelChanged) => {
      modelChanged = cb;
      return { dispose };
    },
    onDidChangeConfiguration: (cb: typeof configChanged) => {
      configChanged = cb;
      return { dispose };
    },
  };
  return {
    editor: editor as unknown as ComponentProps<typeof YamlEditorBar>['editor'],
    cursor: () => cursorChanged({ position: { lineNumber: 7, column: 13 } }),
    switchModel: () => {
      position = { lineNumber: 1, column: 1 };
      modelChanged();
    },
    run,
    dispose,
  };
}

describe('YAML editor bar', () => {
  it('follows the cursor and the active model, and unsubscribes on close', () => {
    const { editor, cursor, switchModel, dispose } = createEditor();
    const { unmount } = render(<YamlEditorBar editor={editor} readOnly />);
    expect(screen.getByText('Ln 4, Col 2')).toBeVisible();
    act(cursor);
    expect(screen.getByText('Ln 7, Col 13')).toBeVisible();
    act(switchModel);
    expect(screen.getByText('Ln 1, Col 1')).toBeVisible();
    unmount();
    expect(dispose).toHaveBeenCalledTimes(3);
  });

  it('runs actions on the focused editor and hides completion in read-only mode', () => {
    const { editor, run } = createEditor();
    const { rerender } = render(<YamlEditorBar editor={editor} readOnly />);
    expect(screen.queryByLabelText('Show suggestions')).toBeNull();
    fireEvent.click(screen.getByTitle('Go to line'));
    expect(editor.getAction).toHaveBeenCalledWith('editor.action.gotoLine');
    fireEvent.click(screen.getByLabelText('Find in YAML'));
    expect(editor.getAction).toHaveBeenCalledWith('actions.find');
    rerender(<YamlEditorBar editor={editor} readOnly={false} />);
    fireEvent.click(screen.getByLabelText('Show suggestions'));
    expect(editor.getAction).toHaveBeenCalledWith(
      'editor.action.triggerSuggest'
    );
    expect(editor.focus).toHaveBeenCalledTimes(3);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('wraps long lines without changing the YAML or other editor options', () => {
    const { editor } = createEditor();
    render(<YamlEditorBar editor={editor} readOnly />);
    const wrap = screen.getByLabelText('Wrap lines');
    expect(wrap).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(wrap);
    expect(editor.updateOptions).toHaveBeenCalledWith({ wordWrap: 'off' });
    expect(wrap).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(wrap);
    expect(editor.updateOptions).toHaveBeenCalledWith({ wordWrap: 'on' });
    expect(wrap).toHaveAttribute('aria-pressed', 'true');
  });
});
