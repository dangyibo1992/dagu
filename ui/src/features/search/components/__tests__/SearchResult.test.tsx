// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@/test/userEvent';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SearchResult from '../SearchResult';

const { getMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
}));

vi.mock('@/hooks/api', () => ({
  useClient: () => ({
    GET: getMock,
  }),
}));

describe('SearchResult', () => {
  beforeEach(() => {
    getMock.mockReset();
    getMock.mockResolvedValue({
      data: {
        matches: [],
        hasMore: false,
      },
    });
  });

  it('shows only the matching source line in compact mode and escapes URL delimiters', () => {
    render(
      <MemoryRouter>
        <SearchResult
          type="dag"
          compact
          query="a[0]"
          results={[
            {
              fileName: 'build#1',
              name: 'Build',
              project: 'infra',
              workspace: 'ops',
              matches: [
                {
                  line: 'steps:\n  - run: echo a[0]\n    name: next',
                  startLine: 4,
                  lineNumber: 5,
                },
              ],
              hasMoreMatches: false,
            },
          ]}
        />
      </MemoryRouter>
    );
    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      '/dags/build%231/spec?workspace=ops&project=infra'
    );
    expect(screen.getByText('a[0]').tagName).toBe('MARK');
    expect(screen.getByText('5')).toBeVisible();
    expect(screen.queryByText(/steps:|name: next/)).toBeNull();
  });

  it('keeps the project and cursor on retry without echoing the server error', async () => {
    getMock.mockResolvedValueOnce({
      error: { message: 'private failure details' },
    });
    render(
      <MemoryRouter>
        <SearchResult
          type="dag"
          query="test"
          results={[
            {
              fileName: 'build',
              name: 'Build',
              project: 'infra',
              matches: [],
              nextMatchesCursor: 'next',
              hasMoreMatches: true,
            },
          ]}
        />
      </MemoryRouter>
    );
    const more = screen.getByRole('button', { name: 'Show more matches' });
    await userEvent.click(more);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Failed to load more matches'
    );
    expect(screen.queryByText(/private failure/)).toBeNull();
    await userEvent.click(more);
    expect(getMock.mock.calls[1]?.[1].params.query).toMatchObject({
      project: 'infra',
      cursor: 'next',
      remoteNode: 'local',
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('loads more DAG matches without workspace query params when omitted', async () => {
    render(
      <MemoryRouter>
        <SearchResult
          type="dag"
          query="needle"
          results={[
            {
              fileName: 'build',
              name: 'build',
              matches: [
                {
                  line: 'needle',
                  lineNumber: 3,
                  startLine: 3,
                },
              ],
              hasMoreMatches: true,
              nextMatchesCursor: 'cursor-1',
            },
          ]}
        />
      </MemoryRouter>
    );

    await userEvent.click(
      screen.getByRole('button', { name: 'Show more matches' })
    );

    await waitFor(() => {
      expect(getMock).toHaveBeenCalledTimes(1);
    });

    expect(getMock).toHaveBeenCalledWith('/search/dags/{fileName}/matches', {
      params: {
        path: { fileName: 'build' },
        query: {
          remoteNode: 'local',
          q: 'needle',
          cursor: 'cursor-1',
        },
      },
    });
  });

  it('loads more DAG matches with the feed workspace query', async () => {
    render(
      <MemoryRouter>
        <SearchResult
          type="dag"
          query="needle"
          workspaceQuery={{
            workspace: 'team-a',
          }}
          results={[
            {
              fileName: 'build',
              name: 'build',
              workspace: 'team-a',
              matches: [
                {
                  line: 'needle',
                  lineNumber: 3,
                  startLine: 3,
                },
              ],
              hasMoreMatches: true,
              nextMatchesCursor: 'cursor-1',
            },
          ]}
        />
      </MemoryRouter>
    );

    await userEvent.click(
      screen.getByRole('button', { name: 'Show more matches' })
    );

    await waitFor(() => {
      expect(getMock).toHaveBeenCalledTimes(1);
    });

    expect(getMock).toHaveBeenCalledWith('/search/dags/{fileName}/matches', {
      params: {
        path: { fileName: 'build' },
        query: {
          remoteNode: 'local',
          q: 'needle',
          cursor: 'cursor-1',
          workspace: 'team-a',
        },
      },
    });
  });

  it('links DAG results to the result workspace', () => {
    render(
      <MemoryRouter>
        <SearchResult
          type="dag"
          query="needle"
          results={[
            {
              fileName: 'build',
              name: 'build',
              workspace: 'team-a',
              matches: [
                {
                  line: 'needle',
                  lineNumber: 3,
                  startLine: 3,
                },
              ],
              hasMoreMatches: false,
            },
          ]}
        />
      </MemoryRouter>
    );

    const link = screen.getByRole('link', { name: /build/i });
    expect(link.getAttribute('href')).toBe('/dags/build/spec?workspace=team-a');
  });

  it('loads more Wiki page matches with the page workspace query', async () => {
    render(
      <MemoryRouter>
        <SearchResult
          type="wiki"
          query="needle"
          results={[
            {
              id: 'team-a/runbooks/deploy',
              title: 'deploy',
              description: '',
              workspace: 'team-a',
              matches: [
                {
                  line: 'needle',
                  lineNumber: 3,
                  startLine: 3,
                },
              ],
              hasMoreMatches: true,
              nextMatchesCursor: 'cursor-1',
            },
          ]}
        />
      </MemoryRouter>
    );

    await userEvent.click(
      screen.getByRole('button', { name: 'Show more matches' })
    );

    await waitFor(() => {
      expect(getMock).toHaveBeenCalledTimes(1);
    });

    expect(getMock).toHaveBeenCalledWith('/search/wiki/matches', {
      params: {
        query: {
          remoteNode: 'local',
          path: 'runbooks/deploy',
          q: 'needle',
          cursor: 'cursor-1',
          workspace: 'team-a',
        },
      },
    });
  });
});
