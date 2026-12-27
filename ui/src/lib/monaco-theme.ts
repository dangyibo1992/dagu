// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Neutral editor surfaces. Weight distinguishes YAML keys from scalar values.
 *
 * @module lib/monaco-theme
 */
import * as monaco from 'monaco-editor';

export const KILN_DARK = 'kiln-dark';
export const KILN_LIGHT = 'kiln-light';

let registered = false;

/** Registers both themes once per app lifetime. Safe to call repeatedly. */
export function registerKilnThemes() {
  if (registered) return;
  registered = true;

  monaco.editor.defineTheme(KILN_DARK, {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: 'a1a1aa', fontStyle: 'italic' },
      { token: 'type.yaml', foreground: 'fafafa', fontStyle: 'bold' },
      { token: 'string.yaml', foreground: 'c1ccd9' },
      { token: 'string.quote.yaml', foreground: 'b6bec9' },
      { token: 'keyword.yaml', foreground: 'e4e4e7', fontStyle: 'bold' },
      { token: 'number.yaml', foreground: 'd4d4d8' },
      { token: 'string', foreground: '8fd9a8' },
      { token: 'number', foreground: 'd8b4fe' },
      { token: 'keyword', foreground: 'e2a566' },
      { token: 'type', foreground: 'e2a566' },
      { token: 'variable', foreground: 'a89ff8' },
      { token: 'namespace', foreground: 'a89ff8' },
      { token: 'delimiter', foreground: 'c6c8ce' },
      { token: 'operators', foreground: 'c6c8ce' },
    ],
    colors: {
      'editor.background': '#141417',
      'editor.foreground': '#ededf0',
      'editor.lineHighlightBackground': '#1a1a1e',
      'editor.selectionBackground': '#373740',
      'editorCursor.foreground': '#ededf0',
      'editorLineNumber.foreground': '#86868f',
      'editorLineNumber.activeForeground': '#c4c4cc',
      'editorIndentGuide.background1': '#24242a',
      'editorWidget.background': '#1a1a1e',
      'editorCodeLens.foreground': '#a1a1aa',
      'editorLink.activeForeground': '#d4d4d8',
      'editorSuggestWidget.highlightForeground': '#e4e4e7',
      'editorSuggestWidget.focusHighlightForeground': '#fafafa',
      'editorWidget.border': '#32323a',
      'editorSuggestWidget.selectedBackground': '#373740',
    },
  });

  monaco.editor.defineTheme(KILN_LIGHT, {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '696973', fontStyle: 'italic' },
      { token: 'type.yaml', foreground: '18181b', fontStyle: 'bold' },
      { token: 'string.yaml', foreground: '405266' },
      { token: 'string.quote.yaml', foreground: '555964' },
      { token: 'keyword.yaml', foreground: '313139', fontStyle: 'bold' },
      { token: 'number.yaml', foreground: '3f3f46' },
      { token: 'string', foreground: '14753a' },
      { token: 'number', foreground: '7c3aed' },
      { token: 'keyword', foreground: '9a5d0b' },
      { token: 'type', foreground: '9a5d0b' },
      { token: 'variable', foreground: '5d4fe0' },
      { token: 'namespace', foreground: '5d4fe0' },
      { token: 'delimiter', foreground: '52525c' },
      { token: 'operators', foreground: '52525c' },
    ],
    colors: {
      'editor.background': '#ffffff',
      'editor.foreground': '#111114',
      'editor.lineHighlightBackground': '#f4f4f6',
      'editor.selectionBackground': '#dedee5',
      'editorCursor.foreground': '#111114',
      'editorLineNumber.foreground': '#71717a',
      'editorLineNumber.activeForeground': '#111114',
      'editorIndentGuide.background1': '#e7e7ec',
      'editorWidget.background': '#ffffff',
      'editorCodeLens.foreground': '#686870',
      'editorLink.activeForeground': '#1f2937',
      'editorSuggestWidget.highlightForeground': '#34343a',
      'editorWidget.border': '#d3d3db',
      'editorSuggestWidget.selectedBackground': '#e9e9ee',
      // The base theme keeps white text on the selected row, for a dark row.
      'editorSuggestWidget.selectedForeground': '#111114',
      'editorSuggestWidget.selectedIconForeground': '#34343a',
      'editorSuggestWidget.focusHighlightForeground': '#34343a',
    },
  });
}
