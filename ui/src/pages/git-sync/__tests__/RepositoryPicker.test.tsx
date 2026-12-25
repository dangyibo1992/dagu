// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { SyncSummary } from '@/api/v1/schema';
import {
  ProjectContext,
  type ProjectContextValue,
} from '@/contexts/ProjectContext';
import { render, screen } from '@testing-library/react';
import userEvent from '@/test/userEvent';
import { describe, expect, it, vi } from 'vitest';
import { RepositoryPicker } from '../RepositoryPicker';

const PROJECTS_OFF: ProjectContextValue = {
  enabled: false,
  projects: [],
  loaded: true,
  error: null,
  project: '',
  selectProject: vi.fn(),
  refresh: vi.fn(),
};

function projectContext(
  overrides: Partial<ProjectContextValue> = {}
): ProjectContextValue {
  return {
    ...PROJECTS_OFF,
    ...overrides,
    selectProject: overrides.selectProject ?? vi.fn(),
    refresh: vi.fn(),
  };
}

function renderPicker(
  repositories: Parameters<typeof RepositoryPicker>[0]['repositories'],
  projects: ProjectContextValue,
  error?: unknown,
  onRetry = vi.fn()
) {
  render(
    <ProjectContext.Provider value={projects}>
      <RepositoryPicker
        repositories={repositories}
        error={error}
        onRetry={onRetry}
      />
    </ProjectContext.Provider>
  );
  return { onRetry };
}

describe('RepositoryPicker', () => {
  it('lists visible repositories with safe labels and switches projects', async () => {
    const selectProject = vi.fn();
    const projects = projectContext({
      enabled: true,
      project: 'weather',
      projects: [
        { name: 'default', displayName: 'Default' },
        { name: 'weather', displayName: 'Weather' },
      ] as ProjectContextValue['projects'],
      selectProject,
    });
    const { container } = render(
      <ProjectContext.Provider value={projects}>
        <RepositoryPicker
          repositories={[
            {
              project: 'weather',
              displayName: 'Weather',
              enabled: true,
              repository: 'https://alice:s3cr3t@github.com/acme/weather.git',
              branch: 'main',
              summary: SyncSummary.synced,
              lastSyncAt: '2026-01-01T00:00:00Z',
            },
            {
              project: 'default',
              displayName: 'Default',
              enabled: true,
              repository: 'https://bob:hunter2@github.com/acme/default.git',
              branch: 'release',
              summary: SyncSummary.error,
              lastError:
                'fatal: Authorization: Bearer ghp_abcdefghijklmnop1234 failed for https://carol:topsecret@git.example.com/x.git',
            },
          ]}
          onRetry={vi.fn()}
        />
      </ProjectContext.Provider>
    );
    const user = userEvent.setup();

    expect(screen.getByText('github.com/acme/weather')).toBeVisible();
    expect(screen.getByText('github.com/acme/default')).toBeVisible();
    expect(screen.getByText('main')).toBeVisible();
    expect(screen.getByText('release')).toBeVisible();
    expect(screen.getByText('Synced')).toBeVisible();
    expect(screen.getByText('Failed')).toBeVisible();
    expect(screen.getByText('Last sync')).toBeVisible();
    expect(screen.getByText('Current project')).toBeVisible();
    expect(container.innerHTML).not.toMatch(
      /s3cr3t|hunter2|topsecret|ghp_abcdefghijklmnop1234/
    );
    expect(container.innerHTML).toContain('REDACTED');

    const defaultRow = screen.getByRole('button', { name: /Default/ });
    await user.click(defaultRow);
    expect(selectProject).toHaveBeenCalledWith('default');
    expect(selectProject).not.toHaveBeenCalledWith('weather');
  });

  it('shows single repository mode without switching controls', () => {
    renderPicker(
      [
        {
          project: 'default',
          enabled: true,
          repository: 'repo',
          branch: 'main',
          summary: SyncSummary.pending,
        },
      ],
      PROJECTS_OFF
    );

    expect(screen.getByText('Single repository')).toBeVisible();
    expect(screen.getByText('Pending')).toBeVisible();
    expect(screen.getByText('Never synced')).toBeVisible();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Choose a repository')
    ).not.toBeInTheDocument();
  });

  it('keeps a disabled project listed with its reason', () => {
    renderPicker(
      [
        {
          project: 'weather',
          displayName: 'Weather',
          enabled: false,
          summary: SyncSummary.synced,
        },
      ],
      projectContext({ enabled: true, project: 'weather' })
    );

    expect(screen.getByText('Off')).toBeVisible();
    expect(screen.getByText('Git sync is off for Weather')).toBeVisible();
    expect(screen.queryByText('Never synced')).not.toBeInTheDocument();
  });

  it('redacts a load error and retries', async () => {
    const onRetry = vi.fn();
    renderPicker(
      undefined,
      PROJECTS_OFF,
      new Error('GET https://user:secret@example.com failed'),
      onRetry
    );
    const user = userEvent.setup();

    expect(screen.getByRole('alert')).toHaveTextContent('REDACTED');
    expect(screen.getByRole('alert')).not.toHaveTextContent('secret');
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps rows for projects sharing a repository and branch', () => {
    renderPicker(
      [
        {
          project: 'alpha',
          enabled: true,
          repository: 'https://github.com/acme/dags.git',
          branch: 'main',
          summary: SyncSummary.synced,
        },
        {
          project: 'beta',
          enabled: true,
          repository: 'https://github.com/acme/dags.git',
          branch: 'main',
          summary: SyncSummary.synced,
        },
      ],
      projectContext({
        enabled: true,
        project: 'alpha',
        projects: [
          { name: 'alpha' },
          { name: 'beta' },
        ] as ProjectContextValue['projects'],
      })
    );

    expect(screen.getAllByText('github.com/acme/dags')).toHaveLength(2);
    expect(screen.getByText('alpha')).toBeVisible();
    expect(screen.getByText('beta')).toBeVisible();
    expect(
      screen.getAllByRole('button', { name: /github.com\/acme\/dags/ })
    ).toHaveLength(1);
  });
});
