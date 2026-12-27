// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { BookOpen, Braces, Database, Terminal, FileText } from 'lucide-react';
import { useI18n } from '@/i18n/I18nProvider';
import { syncKindIcons, syncKindLabels, type SyncKind } from './sync-kind';

const formats = new Map(
  Object.entries({
    js: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    ts: 'typescript',
    mts: 'typescript',
    cts: 'typescript',
    py: 'python',
    pyi: 'python',
    pyw: 'python',
    yml: 'yaml',
    md: 'markdown',
    mdown: 'markdown',
    sh: 'shell',
    bash: 'shell',
    zsh: 'shell',
    rs: 'rust',
  })
);

export function fileLanguage(path: string) {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return formats.get(ext) ?? ext;
}

const badges = new Map<string, [string, string]>([
  ['javascript', ['JavaScript', 'JS']],
  ['typescript', ['TypeScript', 'TS']],
  ['python', ['Python', 'Py']],
  ['go', ['Go', 'Go']],
  ['yaml', ['YAML', 'Y']],
  ['rust', ['Rust', 'Rs']],
  ['tsx', ['TSX', 'Tx']],
  ['jsx', ['JSX', 'Jx']],
]);

const specials = new Map<string, [typeof BookOpen, string]>([
  ['markdown', [BookOpen, 'Markdown']],
  ['json', [Braces, 'JSON']],
  ['sql', [Database, 'SQL']],
  ['shell', [Terminal, 'Shell']],
  ['txt', [FileText, 'Text']],
]);

export function SyncFileIcon({ path, kind }: { path: string; kind: SyncKind }) {
  const { ts } = useI18n();
  const lang = fileLanguage(path);
  const badge = badges.get(lang);
  if (badge)
    return (
      <span
        role="img"
        aria-label={badge[0]}
        title={badge[0]}
        className="inline-flex size-4 shrink-0 items-center justify-center rounded border border-border-strong bg-muted font-sans text-[10px] font-semibold leading-none text-foreground"
      >
        {badge[1]}
      </span>
    );
  const [Icon, label] = specials.get(lang) ?? [
    syncKindIcons[kind],
    syncKindLabels[kind].singular,
  ];
  return (
    <Icon
      className="size-4 shrink-0 text-muted-foreground"
      aria-label={ts(label)}
      role="img"
    />
  );
}
