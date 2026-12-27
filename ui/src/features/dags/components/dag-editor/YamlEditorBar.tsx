// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/I18nProvider';
import { ListFilter, Search, WrapText } from 'lucide-react';
import type { editor } from 'monaco-editor';
import { type ReactNode, useEffect, useState } from 'react';

const findShortcut =
  typeof navigator !== 'undefined' &&
  /mac|iphone|ipad/i.test(navigator.platform)
    ? '⌘F'
    : 'Ctrl+F';

type Editor = Pick<
  editor.IStandaloneCodeEditor,
  | 'focus'
  | 'getAction'
  | 'getPosition'
  | 'getRawOptions'
  | 'onDidChangeCursorPosition'
  | 'onDidChangeModel'
  | 'onDidChangeConfiguration'
  | 'updateOptions'
>;

/** Keep cursor updates local to this bar, including in a read-only run. */
export function YamlEditorBar({
  editor,
  readOnly,
  docsControl,
}: {
  editor: Editor;
  readOnly: boolean;
  docsControl?: ReactNode;
}) {
  const { ts } = useI18n();
  const [position, setPosition] = useState(() => editor.getPosition());
  const [wrap, setWrap] = useState(
    () => editor.getRawOptions().wordWrap === 'on'
  );
  useEffect(() => {
    const readPosition = () => setPosition(editor.getPosition());
    const readWrap = () => setWrap(editor.getRawOptions().wordWrap === 'on');
    readPosition();
    readWrap();
    const cursor = editor.onDidChangeCursorPosition(({ position }) =>
      setPosition(position)
    );
    const model = editor.onDidChangeModel(readPosition);
    const config = editor.onDidChangeConfiguration(readWrap);
    return () => {
      cursor.dispose();
      model.dispose();
      config.dispose();
    };
  }, [editor]);

  function run(action: string) {
    editor.focus();
    void editor.getAction(action)?.run();
  }

  const location = ts('Ln {line}, Col {column}', {
    line: position?.lineNumber ?? 1,
    column: position?.column ?? 1,
  });
  return (
    <div
      role="group"
      data-testid="yaml-editor-bar"
      aria-label={ts('YAML editor tools')}
      className="@container flex min-w-0 shrink-0 items-center gap-1 border-t border-border bg-muted/30 px-1.5 py-1 text-muted-foreground"
    >
      <Button
        type="button"
        size="xs"
        variant="ghost"
        className="mr-auto min-w-0 shrink px-1.5 font-normal tabular-nums"
        title={ts('Go to line')}
        aria-label={`${location} · ${ts('Go to line')}`}
        onClick={() => run('editor.action.gotoLine')}
      >
        <span className="truncate">{location}</span>
      </Button>
      {docsControl}
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        title={`${ts('Find in YAML')} (${findShortcut})`}
        aria-label={ts('Find in YAML')}
        onClick={() => run('actions.find')}
      >
        <Search aria-hidden />
      </Button>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-pressed={wrap}
        aria-label={ts('Wrap lines')}
        title={ts('Wrap lines')}
        className="aria-pressed:border-border aria-pressed:bg-card aria-pressed:text-foreground"
        onClick={() => {
          editor.updateOptions({ wordWrap: wrap ? 'off' : 'on' });
          editor.focus();
        }}
      >
        <WrapText aria-hidden />
      </Button>
      {!readOnly && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="px-1.5 text-foreground @[34rem]:px-2"
          title={`${ts('Show suggestions')} (Ctrl+Space)`}
          aria-label={ts('Show suggestions')}
          onClick={() => run('editor.action.triggerSuggest')}
        >
          <ListFilter aria-hidden />
          <span className="hidden @[34rem]:inline">
            {ts('Show suggestions')}
          </span>
        </Button>
      )}
    </div>
  );
}
