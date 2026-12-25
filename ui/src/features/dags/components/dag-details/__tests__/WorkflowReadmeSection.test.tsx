// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen } from '@testing-library/react';
import userEvent from '@/test/userEvent';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppBarContext } from '@/contexts/AppBarContext';
import { ConfigContext, type Config } from '@/contexts/ConfigContext';
import { ProjectContext, type ProjectContextValue } from '@/contexts/ProjectContext';
import { RemoteNodeProvider } from '@/contexts/RemoteNodeContext';
import { defaultWorkspaceSelection } from '@/lib/workspace';
import { projectsOn } from '@/test/projects';

import { DAGContext } from '../../../contexts/DAGContext';
import { WorkflowReadmeSection } from '../WorkflowReadmeSection';

const config: Config = {
  apiURL: '/api/v1',
  basePath: '/',
  title: 'Dagu',
  navbarColor: '',
  tz: 'UTC',
  tzOffsetInSec: 0,
  version: 'test',
  maxDashboardPageLimit: 100,
  remoteNodes: 'local',
  initialWorkspaces: [],
  authMode: 'builtin',
  setupRequired: false,
  oidcEnabled: false,
  oidcButtonLabel: '',
  proxyEnabled: false,
  proxyButtonLabel: '',
  terminalEnabled: true,
  gitSyncEnabled: true,
  updateAvailable: false,
  latestVersion: '',
  upgradeCommand: '',
  installMethod: 'binary',
  restartRequired: false,
  restartCommand: '',
  restartStopsRuns: false,
  restartCanKeepRuns: false,
  webUpgradeAvailable: false,
  permissions: {
    writeDags: true,
    runDags: true,
  },
  license: {
    valid: true,
    plan: 'pro',
    expiry: '',
    features: [],
    gracePeriod: false,
    community: false,
    source: 'test',
    warningCode: '',
  },
  paths: {
    dagsDir: '',
    logDir: '',
    suspendFlagsDir: '',
    adminLogsDir: '',
    baseConfig: '',
    dagRunsDir: '',
    queueDir: '',
    procDir: '',
    serviceRegistryDir: '',
    configFileUsed: '',
  },
} as unknown as Config;

const fetchMock = vi.fn();

/** Project state with projects off, mirroring a workspace without them. */
const projectsOff: ProjectContextValue = {
  ...projectsOn,
  project: '',
};

function jsonResponse(data: unknown, status = 200): Promise<Response> {
  return Promise.resolve(
    new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  );
}

function sectionTree(fileName: string, withProjects: boolean): React.ReactElement {
  const section = (
    <DAGContext.Provider
      value={{ refresh: () => undefined, name: 'pipeline', fileName }}
    >
      <WorkflowReadmeSection />
    </DAGContext.Provider>
  );
  return (
    <MemoryRouter>
      <ConfigContext.Provider value={config}>
        <AppBarContext.Provider
          value={
            {
              selectedRemoteNode: 'local',
              workspaceSelection: defaultWorkspaceSelection(),
            } as never
          }
        >
          <RemoteNodeProvider remoteNode="local">
            {/* The project context stays mounted so a scope change refetches
                in place instead of remounting the section. */}
            <ProjectContext.Provider
              value={withProjects ? projectsOn : projectsOff}
            >
              {/* Each mount gets its own SWR cache so one test's fetched
                  README never leaks into the next test. */}
              <SWRConfig value={{ provider: () => new Map() }}>
                {section}
              </SWRConfig>
            </ProjectContext.Provider>
          </RemoteNodeProvider>
        </AppBarContext.Provider>
      </ConfigContext.Provider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe('WorkflowReadmeSection', () => {
  // parity:workflow-readme-lazy-fetch parity:workflow-readme-nested-path
  it('fetches the README only after the reader opens it and renders it', async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((url: string) => {
      if (url.startsWith('/api/v1/dags/team%2Fjobs%2Fpipeline.yaml/readme')) {
        return jsonResponse({
          path: 'team/jobs/README.md',
          content:
            '# Pipeline guide\n\nSee the [runbook](runbook.md) and the [docs](https://example.com).',
        });
      }
      return jsonResponse({ message: `unexpected ${url}` }, 500);
    });

    const { rerender } = render(sectionTree('team/jobs/pipeline.yaml', true));

    // Nothing has been fetched while the section is collapsed.
    expect(
      screen.getByRole('button', { name: 'Workflow README' })
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Workflow README' }));

    // The workflow file's real relative path identifies the README; the
    // request is scoped to the node and the project.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe(
      '/api/v1/dags/team%2Fjobs%2Fpipeline.yaml/readme?remoteNode=local&project=payments'
    );

    expect(await screen.findByText('Pipeline guide')).toBeInTheDocument();
    expect(screen.getByText('team/jobs/README.md')).toBeInTheDocument();
    rerender(sectionTree('team/jobs/pipeline.yaml', true));

    // External links navigate; in-repo relative links stay inert text.
    const external = screen.getByRole('link', { name: 'docs' });
    expect(external).toHaveAttribute('href', 'https://example.com');
    expect(external).toHaveAttribute('target', '_blank');
    expect(
      screen.queryByRole('link', { name: 'runbook' })
    ).not.toBeInTheDocument();
    expect(screen.getByText('runbook')).toBeInTheDocument();
  });

  // parity:workflow-readme-absent
  it('shows an honest empty state when no README exists next to the workflow', async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(() => jsonResponse({}, 404));

    render(sectionTree('team/jobs/pipeline.yaml', true));
    await user.click(screen.getByRole('button', { name: 'Workflow README' }));

    expect(
      await screen.findByText('No README.md next to this workflow.')
    ).toBeInTheDocument();
    expect(screen.queryByText('Pipeline guide')).not.toBeInTheDocument();
  });

  // parity:workflow-readme-forbidden
  it('reports a forbidden README without disturbing the tab', async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(() => jsonResponse({}, 403));

    render(sectionTree('team/jobs/pipeline.yaml', true));
    await user.click(screen.getByRole('button', { name: 'Workflow README' }));

    expect(
      await screen.findByText(
        'You do not have permission to read this workflow README.'
      )
    ).toBeInTheDocument();
  });

  // parity:workflow-readme-reload
  it('offers a reload after a failed load and recovers', async () => {
    const user = userEvent.setup();
    let calls = 0;
    fetchMock.mockImplementation(() => {
      calls += 1;
      if (calls === 1) {
        return Promise.reject(new TypeError('network down'));
      }
      return jsonResponse({
        path: 'README.md',
        content: '# Pipeline guide',
      });
    });

    render(sectionTree('pipeline.yaml', true));
    await user.click(screen.getByRole('button', { name: 'Workflow README' }));

    expect(
      await screen.findByText('Failed to load the workflow README.')
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reload' }));
    expect(await screen.findByText('Pipeline guide')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  // parity:workflow-readme-project-switch
  it('refetches when the project scope changes', async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/v1/dags/pipeline.yaml/readme?remoteNode=local&project=payments') {
        return jsonResponse({
          path: 'README.md',
          content: '# Payments pipeline',
        });
      }
      if (url === '/api/v1/dags/pipeline.yaml/readme?remoteNode=local') {
        return jsonResponse({
          path: 'README.md',
          content: '# Shared pipeline',
        });
      }
      return jsonResponse({ message: `unexpected ${url}` }, 500);
    });

    const { rerender } = render(sectionTree('pipeline.yaml', true));
    await user.click(screen.getByRole('button', { name: 'Workflow README' }));
    expect(await screen.findByText('Payments pipeline')).toBeInTheDocument();

    rerender(sectionTree('pipeline.yaml', false));

    expect(
      await screen.findByText('Shared pipeline')
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
