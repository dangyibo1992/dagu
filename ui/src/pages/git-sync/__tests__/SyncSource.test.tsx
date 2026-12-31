// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { SyncStatus } from '@/api/v1/schema';
import { render, screen, fireEvent } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SyncFileIcon } from '../SyncFileIcon';
import { SyncDiff } from '../SyncDiff';

vi.mock('@/contexts/UserPreference', () => ({
  useUserPreferences: () => ({ preferences: { theme: 'light' } }),
  useResolvedTheme: () => 'light',
}));

it.each([
  ['run.PY', 'Python'],
  ['lib.mjs', 'JavaScript'],
  ['demo.js', 'JavaScript'],
  ['main.go', 'Go'],
  ['test.yaml', 'YAML'],
  ['src/Dockerfile.dev', 'Dockerfile'],
  ['config.tf', 'HCL'],
  ['check.PS1', 'PowerShell'],
  ['main.ts', 'TypeScript'],
  ['README.md', 'Markdown'],
])('identifies %s', (path, name) => {
  render(<SyncFileIcon path={path} kind="file" theme="light" />);
  expect(screen.getByRole('img', { name })).toBeInTheDocument();
});

it.each([
  ['build/Dockerfile', 'docker'],
  ['src/Dockerfile.dev', 'docker'],
  ['build/Containerfile', 'docker'],
  ['deploy/docker-compose.yml', 'docker'],
  ['scripts/progress.awk', 'awk'],
  ['windows/install.ansible', 'ansible'],
  ['scripts/check.PY', 'python'],
  ['project/package.json', 'npm'],
  ['src/.gitignore', 'git'],
])('shows a local VS Code icon for %s', (path, icon) => {
  render(<SyncFileIcon path={path} kind="file" theme="light" />);
  const image = screen.getByRole('img');
  expect(image.tagName).toBe('IMG');
  expect(image).toHaveAccessibleName();
  expect(image.getAttribute('src')).toMatch(
    new RegExp('file_type_' + icon + '[.]svg$')
  );
});

it('falls back to the sync kind for unrecognized names', () => {
  render(
    <SyncFileIcon path="build/unknown.customext" kind="file" theme="light" />
  );
  expect(screen.getByRole('img', { name: 'Supporting file' }).tagName).toBe(
    'svg'
  );
});

it('falls back if an icon fails to load and retries for a different file', () => {
  const { rerender } = render(
    <SyncFileIcon path="Dockerfile" kind="file" theme="dark" />
  );
  fireEvent.error(screen.getByRole('img', { name: 'Dockerfile' }));
  expect(
    screen.getByRole('img', { name: 'Supporting file' })
  ).toBeInTheDocument();
  rerender(<SyncFileIcon path="job.py" kind="file" theme="dark" />);
  expect(screen.getByRole('img', { name: 'Python' })).toHaveAttribute(
    'loading',
    'lazy'
  );
});

it('renders markdown as a document, opens local links and switches to source', () => {
  const openPath = vi.fn();
  const filePath = 'workflow/README.md';
  render(
    <SyncDiff
      view="split"
      openPath={openPath}
      diff={{
        itemId: filePath,
        filePath,
        status: SyncStatus.synced,
        localContent:
          '# 标题\n\n| 项 | 配置 |\n|---|---|\n| 1 | **值** |\n\n[脚本](src/run.py)\n\n![x](https://example.org/pixel)\n\n- a',
      }}
    />
  );
  expect(screen.getByRole('heading', { name: '标题' })).toBeVisible();
  expect(screen.getByRole('cell', { name: '值' })).toBeVisible();
  expect(screen.getByRole('listitem')).toBeVisible();
  expect(screen.queryByRole('img')).toBeNull();
  fireEvent.click(screen.getByText('脚本'));
  expect(openPath).toHaveBeenCalledWith('workflow/src/run.py');
  fireEvent.click(screen.getByRole('button', { name: 'Source' }));
  expect(screen.queryByRole('heading')).toBeNull();
  expect(screen.getByRole('table')).toHaveTextContent('# 标题');
});
it('shows the commit associated with the hovered line and dismisses it', async () => {
  const filePath = 'main.py';
  const commits = ['Alice', 'Bob'].map((author, i) => ({
    author,
    hash: '1234567' + i,
    subject: 'edit ' + i,
    committedAt: '2026-12-25T02:03:04Z',
  }));
  render(
    <SyncDiff
      view="split"
      diff={{
        filePath,
        itemId: filePath,
        status: SyncStatus.synced,
        localContent: 'first\nolder\nsecond\n',
        lineHistory: { commits, lines: [1, -1, 0] },
      }}
    />
  );
  fireEvent.mouseOver(screen.getByText('second'));
  expect(await screen.findByRole('tooltip')).toHaveTextContent('Alice');
  expect(screen.getByRole('tooltip')).toHaveTextContent('edit 0');
  fireEvent.mouseOver(screen.getByText('older'));
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.mouseOver(screen.getByText('first'));
  expect(await screen.findByRole('tooltip')).toHaveTextContent('Bob');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('tooltip')).toBeNull();
});
