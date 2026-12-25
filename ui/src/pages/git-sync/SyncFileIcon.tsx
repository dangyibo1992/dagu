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

const badges = new Map<string, [string, string, string]>([
  ['javascript', ['JavaScript', 'JS', 'bg-yellow-300 text-zinc-900']],
  ['typescript', ['TypeScript', 'TS', 'bg-blue-600 text-white']],
  ['go', ['Go', 'Go', 'bg-cyan-600 text-white']],
  ['yaml', ['YAML', 'Y', 'bg-rose-600 text-white']],
  ['rust', ['Rust', 'Rs', 'bg-orange-700 text-white']],
  ['tsx', ['TSX', 'Tx', 'bg-indigo-600 text-white']],
  ['jsx', ['JSX', 'Jx', 'bg-cyan-300 text-zinc-900']],
]);

const specials = new Map<string, [typeof BookOpen, string, string]>([
  ['markdown', [BookOpen, 'Markdown', 'text-blue-500']],
  ['json', [Braces, 'JSON', 'text-amber-500']],
  ['sql', [Database, 'SQL', 'text-violet-500']],
  ['shell', [Terminal, 'Shell', 'text-emerald-500']],
  ['txt', [FileText, 'Text', 'text-muted-foreground']],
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
        className={
          'inline-flex size-4 shrink-0 items-center justify-center rounded-[3px] font-sans text-[10px] font-bold leading-none ' +
          badge[2]
        }
      >
        {badge[1]}
      </span>
    );
  if (lang === 'python')
    return (
      <svg
        role="img"
        aria-label="Python"
        viewBox="0 0 20 20"
        className="size-4 shrink-0"
      >
        <title>Python</title>
        <path
          fill="#3776AB"
          d="M5 5V3Q5 0 10 0T15 3V7Q15 10 12 10H7Q4 10 4 14V15H3Q0 15 0 10T3 6H11V5Z"
        />
        <path
          fill="#F5C542"
          transform="rotate(180 10 10)"
          d="M5 5V3Q5 0 10 0T15 3V7Q15 10 12 10H7Q4 10 4 14V15H3Q0 15 0 10T3 6H11V5Z"
        />
        <circle cx="8" cy="2.8" r="1" fill="white" />
        <circle cx="12" cy="17.2" r="1" fill="white" />
      </svg>
    );
  const special = specials.get(lang);
  const [Icon, label, color] = special ?? [
    syncKindIcons[kind],
    ts(syncKindLabels[kind].singular),
    'text-muted-foreground',
  ];
  return (
    <Icon
      className={'size-4 shrink-0 ' + color}
      aria-label={label}
      role="img"
    />
  );
}
