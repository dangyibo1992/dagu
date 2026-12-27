// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@/test/userEvent';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useInfinite } from '@/hooks/api';
import { ProjectContext } from '@/contexts/ProjectContext';
import { SearchStateProvider } from '@/contexts/SearchStateContext';
import SearchPage from '../index';

vi.mock('@/hooks/api', () => ({
  useInfinite: vi.fn(),
}));

vi.mock('@/features/search/components/SearchResult', () => ({
  __esModule: true,
  default: ({
    results,
    compact,
  }: {
    results: unknown[];
    compact?: boolean;
  }) => (
    <div data-testid="dag-results" data-compact={compact}>
      {results.length}
      {results.map((_item, index) => (
        <a href="/test" data-search-result="" key={index}>
          Link {index}
        </a>
      ))}
    </div>
  ),
}));

class IntersectionObserverMock {
  observe() {
    return;
  }

  disconnect() {
    return;
  }

  unobserve() {
    return;
  }
}

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.stubGlobal('IntersectionObserver', IntersectionObserverMock);
  window.sessionStorage.clear();
});

const mockUseInfinite = useInfinite as unknown as {
  mockReturnValue(value: unknown): void;
};

function renderSearchPage(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <SearchStateProvider>
        <SearchPage />
      </SearchStateProvider>
    </MemoryRouter>
  );
}

describe('SearchPage', () => {
  it('keeps existing results visible when loading more fails and allows retry', async () => {
    const mutate = vi.fn();

    mockUseInfinite.mockReturnValue({
      data: [
        {
          results: [
            {
              fileName: 'build',
              name: 'build',
              hasMoreMatches: false,
              matches: [],
            },
          ],
          hasMore: true,
          nextCursor: 'cursor-1',
        },
      ],
      error: { message: 'load failed' },
      isLoading: false,
      isValidating: false,
      setSize: vi.fn(),
      mutate,
    } as never);

    renderSearchPage('/search?q=needle');

    expect(screen.getByTestId('dag-results')).toHaveTextContent('1');
    expect(screen.getByText('load failed')).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Retry load more' })
    );

    expect(mutate).toHaveBeenCalled();
  });

  it('allows clearing a previously submitted search', async () => {
    mockUseInfinite.mockReturnValue({
      data: [],
      error: undefined,
      isLoading: false,
      isValidating: false,
      setSize: vi.fn(),
      mutate: vi.fn(),
    } as never);

    renderSearchPage('/search?q=needle');

    const input = screen.getByRole('searchbox');
    await userEvent.clear(input);
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));

    expect(
      screen.getByText('Enter a search term and press Enter or click Search')
    ).toBeInTheDocument();
  });

  it('navigates hits with arrows, toggles context and clears with Escape', async () => {
    mockUseInfinite.mockReturnValue({
      data: [{ results: [{ name: 'one' }, { name: 'two' }] }],
    });
    renderSearchPage('/search?q=needle');
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByText('Link 0')).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByText('Link 1')).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(screen.getByText('Link 0')).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('searchbox')).toHaveFocus();
    await userEvent.click(
      screen.getByRole('button', { name: 'Matching lines only' })
    );
    expect(screen.getByTestId('dag-results')).toHaveAttribute(
      'data-compact',
      'true'
    );
    await userEvent.keyboard('{Escape}{Escape}');
    expect(screen.getByRole('searchbox')).toHaveValue('');
  });

  it('retries the initial page after an unavailable Wiki feed', async () => {
    const mutate = vi.fn();
    mockUseInfinite.mockReturnValue({ error: { status: 403 }, mutate });
    renderSearchPage('/search?q=test&scope=wiki');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Wiki page management is not available on this server.'
    );
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it('searches the selected project without falling back to another project', () => {
    mockUseInfinite.mockReturnValue({
      data: [
        {
          results: [
            { name: 'infra-flow', project: 'Infra' },
            { name: 'private', project: 'other' },
            { name: 'unscoped' },
          ],
        },
      ],
      error: { message: 'server does not take the project parameter' },
      isLoading: false,
      isValidating: false,
      setSize: vi.fn(),
      mutate: vi.fn(),
    } as never);

    render(
      <ProjectContext.Provider
        value={{
          enabled: true,
          projects: [],
          loaded: true,
          error: null,
          project: 'infra',
          selectProject: () => undefined,
          refresh: () => undefined,
        }}
      >
        <MemoryRouter initialEntries={['/search?q=needle']}>
          <SearchStateProvider>
            <SearchPage />
          </SearchStateProvider>
        </MemoryRouter>
      </ProjectContext.Provider>
    );

    const calls = (useInfinite as unknown as { mock: { calls: unknown[][] } })
      .mock.calls;
    const getKey = calls[calls.length - 1]![1] as (
      index: number,
      previous: null
    ) => { params: { query: { project?: string } } };
    expect(getKey(0, null).params.query.project).toBe('infra');
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'This server cannot search the selected project.'
    );
    expect(window.sessionStorage.getItem('dagu.searchState')).toContain(
      'infra'
    );
  });

  it('treats the legacy docs scope as Wiki search', () => {
    mockUseInfinite.mockReturnValue({
      data: [],
      error: undefined,
      isLoading: false,
      isValidating: false,
      setSize: vi.fn(),
      mutate: vi.fn(),
    } as never);

    renderSearchPage('/search?q=needle&scope=docs');

    expect(mockUseInfinite).toHaveBeenCalledWith(
      '/search/wiki',
      expect.any(Function),
      expect.any(Object)
    );
    expect(screen.getByRole('button', { name: 'Wiki' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });
});
