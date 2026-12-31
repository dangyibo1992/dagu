// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { getIconForFile } from '@yutengjing/vscode-icons';
import { useState } from 'react';
import type { ResolvedTheme } from '@/contexts/UserPreference';
import { cn } from '@/lib/utils';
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
    tf: 'hcl',
    ps1: 'powershell',
    rb: 'ruby',
  })
);

export function fileLanguage(path: string) {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return formats.get(ext) ?? ext;
}

declare const __webpack_public_path__: string;
declare const __LIGHT_FILE_ICONS__: string[];

const publicPath =
  typeof __webpack_public_path__ === 'string' ? __webpack_public_path__ : '/';
const lightIcons = new Set(
  typeof __LIGHT_FILE_ICONS__ === 'undefined' ? [] : __LIGHT_FILE_ICONS__
);

// Preserve the accessible names previously used for language badges.
const labels = new Map(
  Object.entries({
    js: 'JavaScript',
    typescript: 'TypeScript',
    reactts: 'TSX',
    reactjs: 'JSX',
    docker: 'Dockerfile',
    terraform: 'HCL',
    hashicorp: 'HCL',
    powershell: 'PowerShell',
    html: 'HTML',
    css: 'CSS',
    sql: 'SQL',
    json: 'JSON',
    yaml: 'YAML',
    awk: 'AWK',
  })
);

export function SyncFileIcon({
  path,
  kind,
  theme,
}: {
  path: string;
  kind: SyncKind;
  theme: ResolvedTheme;
}) {
  const { ts } = useI18n();
  const [failed, setFailed] = useState<string>();
  const basename = path.split('/').pop() ?? '';
  // The theme provides the Ansible SVG but does not associate .ansible files.
  const icon =
    getIconForFile(basename) ??
    (/\.ansible$/i.test(basename) ? 'file_type_ansible.svg' : undefined);
  if (typeof icon === 'string' && icon.startsWith('file_type_')) {
    const light = icon.replace('file_type_', 'file_type_light_');
    const filename = theme === 'light' && lightIcons.has(light) ? light : icon;
    const type = icon.slice('file_type_'.length, -4);
    const label =
      labels.get(type) ??
      type.charAt(0).toUpperCase() + type.slice(1).replace(/_/g, ' ');
    if (failed !== filename) {
      return (
        <img
          alt={label}
          title={label}
          className={cn(
            'size-4 shrink-0 scale-[1.125]',
            /^(ansible|awk|markdown)$/.test(type) && 'dark:invert',
            /^(shell|yaml)$/.test(type) &&
              'brightness-[.62] dark:brightness-100'
          )}
          src={publicPath + filename}
          loading="lazy"
          onError={() => setFailed(filename)}
        />
      );
    }
  }
  const Icon = syncKindIcons[kind];
  return (
    <Icon
      className="size-4 shrink-0 text-muted-foreground"
      aria-label={ts(syncKindLabels[kind].singular)}
      role="img"
    />
  );
}
