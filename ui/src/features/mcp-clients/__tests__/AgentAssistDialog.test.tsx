// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { chooseOption } from '@/test/chooseOption';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import { NodeStatus, Status, type components } from '@/api/v1/schema';
import { ProjectContext } from '@/contexts/ProjectContext';
import { RemoteNodeProvider } from '@/contexts/RemoteNodeContext';
import { copyText } from '@/lib/clipboard';
import AgentAssistDialog from '../AgentAssistDialog';
import { runSnapshot } from '../agentAssist';

vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn(async () => true) }));

const run = {
  dagRunId: 'private-id',
  name: 'private-name',
  params: 'private-param',
  status: Status.Failed,
  statusLabel: 'private-label',
  project: 'private-project',
  nodes: [
    { status: NodeStatus.Success },
    {
      status: NodeStatus.Failed,
      error: 'private error',
      step: { name: 'private-step' },
      stdout: 'private-log',
    },
    { status: NodeStatus.Aborted },
    { status: 'private-label' },
  ],
} as unknown as components['schemas']['DAGRunDetails'];

function preview() {
  return (
    screen.getByRole('textbox', {
      name: 'Agent request',
    }) as HTMLTextAreaElement
  ).value;
}
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('Agent assistant', () => {
  it('previews and copies only on demand without network activity', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    render(<AgentAssistDialog onClose={vi.fn()} />);
    expect(preview()).toContain('depends: [step-2]');
    fireEvent.click(screen.getByRole('button', { name: 'Parallel steps' }));
    await chooseOption(
      screen.getByRole('combobox', { name: 'Starter steps' }),
      '5'
    );
    expect(preview()).not.toContain('depends:');
    expect(copyText).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Copy YAML' }));
    expect(await screen.findByText('Copied')).toBeVisible();
    const text = vi.mocked(copyText).mock.calls[0]![0];
    const dag = parse(text);
    expect(dag.type).toBe('graph');
    expect(dag.steps).toHaveLength(5);
    expect(dag.steps[4]).toEqual({ name: 'step-5', run: 'echo "step 5"' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('uses anonymous status counts and read-only placeholders for a failed run', async () => {
    render(
      <ProjectContext.Provider
        value={{ enabled: true, project: 'private-project' } as never}
      >
        <AgentAssistDialog run={run} onClose={vi.fn()} />
      </ProjectContext.Provider>
    );
    const request = preview();
    expect(request).toContain('"target":"diagnose"');
    expect(request).toContain('"project":"<project>"');
    expect(request).toContain('"firstIssueStepNumbers":[2]');
    expect(request).toContain('"Unknown":1');
    expect(request).not.toMatch(/private|dagu_change|dagu_execute/);
    fireEvent.click(screen.getByRole('button', { name: 'Check a run' }));
    expect(preview()).toContain('"target":"run"');
    expect(preview()).not.toMatch(/private|diagnose/);
    fireEvent.click(screen.getByRole('button', { name: 'Copy request' }));
    expect(await screen.findByText('Copied')).toBeVisible();
    expect(copyText).toHaveBeenCalledWith(preview());
  });

  it('does not suggest a local MCP read for remote runs', () => {
    render(
      <RemoteNodeProvider remoteNode="private-remote">
        <AgentAssistDialog run={run} onClose={vi.fn()} />
      </RemoteNodeProvider>
    );
    expect(preview()).not.toMatch(/dagu_read|private/);
    expect(preview()).toContain('Do not call MCP');
  });

  it('bounds the issue list and freezes the snapshot during live updates', () => {
    const many = { ...run, nodes: Array(1000).fill(run.nodes[1]) };
    expect(JSON.parse(runSnapshot(many))).toEqual({
      runStatus: 'Failed',
      stepCounts: { Failed: 1000 },
      firstIssueStepNumbers: [1, 2, 3, 4, 5, 6, 7, 8],
    });
    const view = render(<AgentAssistDialog run={run} onClose={vi.fn()} />);
    const before = preview();
    view.rerender(<AgentAssistDialog run={many} onClose={vi.fn()} />);
    expect(preview()).toBe(before);
  });

  it('preserves a selectable preview when copying fails', async () => {
    vi.mocked(copyText).mockResolvedValueOnce(false);
    render(<AgentAssistDialog onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy request' }));
    expect(await screen.findByText(/Copy failed/)).toBeVisible();
    expect(screen.getByRole('textbox')).toHaveAttribute('readonly');
  });
});
