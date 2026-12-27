// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppBarContext } from '@/contexts/AppBarContext';
import { ProjectContext } from '@/contexts/ProjectContext';
import { UserPreferencesProvider } from '@/contexts/UserPreference';
import { buildDAGPageURL } from '@/features/dag-runs/lib/dagRunUrls';
import { useQuery } from '@/hooks/api';
import { I18nProvider } from '@/i18n/I18nProvider';
import { WorkspaceKind } from '@/lib/workspace';
import { CommandPaletteProvider } from '../CommandPaletteProvider';
import { loadLazy } from '@/test/loadLazy';

vi.mock('@/hooks/api', () => ({ useQuery: vi.fn() }));

vi.mock('@/hooks/useNavigationSections', () => ({
  useNavigationSections: () => ({
    mainItems: [{ to: '/dag-runs', text: 'Executions', icon: null }],
    sections: [
      {
        key: 'monitor',
        label: 'Monitor',
        items: [
          {
            to: '/event-logs',
            text: 'Events',
            icon: null,
            subpages: [{ to: '/audit-logs', text: 'Audit Logs', icon: null }],
          },
        ],
      },
    ],
  }),
}));

const useQueryMock = useQuery as unknown as ReturnType<typeof vi.fn>;

function CurrentLocation() {
  const location = useLocation();
  return (
    <output aria-label="location">{location.pathname + location.search}</output>
  );
}

function palette(project = '') {
  return (
    <ProjectContext.Provider value={{ enabled: !!project, project } as never}>
      <UserPreferencesProvider>
        <I18nProvider>
          <MemoryRouter initialEntries={['/dags']}>
            <AppBarContext.Provider
              value={
                {
                  selectedRemoteNode: 'local',
                  workspaceSelection: { kind: WorkspaceKind.all },
                } as never
              }
            >
              <CommandPaletteProvider>
                <Routes>
                  <Route path="*" element={<CurrentLocation />} />
                </Routes>
              </CommandPaletteProvider>
            </AppBarContext.Provider>
          </MemoryRouter>
        </I18nProvider>
      </UserPreferencesProvider>
    </ProjectContext.Provider>
  );
}

function renderPalette() {
  return render(palette());
}

async function openPalette() {
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  await loadLazy(() => import('../CommandPaletteDialog'));
  return screen.getByRole('combobox', { name: 'Command palette' });
}

beforeEach(() => {
  useQueryMock.mockReset();
  useQueryMock.mockReturnValue({
    data: {
      dags: [
        {
          fileName: 'etl-daily.yaml',
          dag: { name: 'etl-daily', description: 'Load the warehouse' },
        },
      ],
    },
    isLoading: false,
  });
});

describe('CommandPalette', () => {
  it('keeps the keyboard target when results arrive and resets the search across projects', async () => {
    const { rerender } = render(palette('one'));
    const input = await openPalette();
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    useQueryMock.mockReturnValue({
      data: { dags: [] },
      isLoading: false,
    });
    rerender(palette('one'));
    expect(screen.getByRole('option', { name: /Executions/ })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    fireEvent.change(input, { target: { value: 'private' } });
    rerender(palette('two'));
    expect(screen.getByRole('combobox')).toHaveValue('');
    expect(screen.queryByText(/private/)).toBeNull();
  });

  it('keeps the selection and the palette open while composing', async () => {
    renderPalette();
    const input = await openPalette();
    fireEvent.keyDown(input, { key: 'ArrowDown', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(input).toBeVisible();
    expect(screen.getByRole('option', { name: /etl-daily/ })).toHaveAttribute(
      'aria-selected',
      'true'
    );
  });

  it('filters pages by section and title, and can clear without closing', async () => {
    renderPalette();
    const input = await openPalette();
    fireEvent.change(input, { target: { value: 'events aud' } });
    fireEvent.click(screen.getByRole('button', { name: 'Pages' }));
    expect(input).toHaveFocus();
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('option', { name: /Audit Logs/ })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Workflows' }));
    expect(
      await screen.findByText('No results for "events aud"')
    ).toBeVisible();
    expect(input).not.toHaveAttribute('aria-activedescendant');
    fireEvent.click(
      screen.getByRole('button', { name: 'Clear palette search' })
    );
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
    expect(screen.getByRole('option', { name: /etl-daily/ })).toBeVisible();
    expect(screen.queryByRole('option', { name: /Audit Logs/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(input).not.toBeInTheDocument();
  });

  it('hides stale workflows on failure without hiding local commands', async () => {
    const mutate = vi.fn();
    useQueryMock.mockReturnValue({
      data: { dags: [{ fileName: 'stale', dag: { name: 'stale' } }] },
      isLoading: false,
      error: new Error('private details'),
      mutate,
    });
    renderPalette();
    await openPalette();
    expect(screen.queryByText(/private details|stale/)).toBeNull();
    expect(screen.getByRole('option', { name: /Executions/ })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(mutate).toHaveBeenCalledOnce();
  });

  it('uses the desktop binding instead of Cmd+K after a remap', async () => {
    vi.stubGlobal('daguDesktop', {
      openEventSource: vi.fn(),
      openWebSocket: vi.fn(),
      paletteShortcut: {
        keys: 'Meta+P',
        label: '⌘P',
        matches: (event: KeyboardEvent) => event.metaKey && event.key === 'p',
      },
    });
    try {
      renderPalette();
      fireEvent.keyDown(window, { key: 'k', metaKey: true });
      await loadLazy(() => import('../CommandPaletteDialog'));
      expect(screen.queryByRole('combobox')).toBeNull();
      fireEvent.keyDown(window, { key: 'p', metaKey: true });
      expect(
        await screen.findByRole('combobox', { name: 'Command palette' })
      ).toBeVisible();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('opens with Ctrl+K and jumps to a workflow', async () => {
    renderPalette();

    const input = await openPalette();
    expect(screen.getByRole('option', { name: /etl-daily/ })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(screen.getByRole('status', { name: 'location' })).toHaveTextContent(
      '/dags/etl-daily.yaml'
    );
    expect(screen.getByRole('status', { name: 'location' }).textContent).toBe(
      buildDAGPageURL({ fileName: 'etl-daily.yaml', remoteNode: 'local' })
    );
  });

  // A page that the sidebar leaves to its hub page is still listed.
  it('filters pages and offers a content search for the query', async () => {
    renderPalette();

    const input = await openPalette();
    fireEvent.change(input, { target: { value: 'audit' } });

    expect(screen.getByRole('option', { name: /Audit Logs/ })).toBeVisible();
    expect(
      screen.queryByRole('option', { name: /Executions/ })
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('option', {
        name: 'Search workflow contents for "audit"',
      })
    );

    expect(screen.getByRole('status', { name: 'location' })).toHaveTextContent(
      '/search?q=audit'
    );
  });

  // The workflows found for the text before stay listed while the server
  // searches the new text, narrowed to it at once, so the list does not
  // empty and refill as the text changes.
  it('narrows the workflows it has to the text typed', async () => {
    useQueryMock.mockReturnValue({
      data: {
        dags: [
          { fileName: 'etl-daily.yaml', dag: { name: 'etl-daily' } },
          { fileName: 'weekly-report.yaml', dag: { name: 'Weekly Report' } },
        ],
      },
      isLoading: false,
    });
    renderPalette();

    const input = await openPalette();
    fireEvent.change(input, { target: { value: 'REP' } });

    expect(screen.getByRole('option', { name: /Weekly Report/ })).toBeVisible();
    expect(
      screen.queryByRole('option', { name: /etl-daily/ })
    ).not.toBeInTheDocument();
  });

  it('leaves Ctrl+K to the code editor when it has focus', () => {
    renderPalette();
    const editor = document.createElement('div');
    editor.className = 'monaco-editor';
    const textarea = document.createElement('textarea');
    editor.appendChild(textarea);
    document.body.appendChild(editor);

    fireEvent.keyDown(textarea, { key: 'k', ctrlKey: true });

    expect(
      screen.queryByRole('combobox', { name: 'Command palette' })
    ).not.toBeInTheDocument();
    editor.remove();
  });
});
