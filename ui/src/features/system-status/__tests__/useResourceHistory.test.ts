// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { mergeHistory, useResourceHistory } from '../useResourceHistory';

const client = vi.hoisted(() => ({ GET: vi.fn() }));
vi.mock('@/hooks/api', () => ({ useClient: () => client }));
vi.mock('@/contexts/ProjectContext', () => ({ useRequestProject: vi.fn() }));
const points = (...seconds: number[]) =>
  seconds.map((timestamp) => ({ timestamp, value: timestamp }));

describe('resource history updates', () => {
  it('isolates worker trends, cursors and sample requests from local data', async () => {
    client.GET.mockResolvedValueOnce({
      data: { cpu: points(10), workerIds: ['mac'] },
    })
      .mockResolvedValueOnce({ data: { cpu: points(20), workerIds: ['mac'] } })
      .mockResolvedValueOnce({ data: { cpu: points(19) } });
    const { result, rerender } = renderHook(
      (id: string) =>
        useResourceHistory('east', '1h', false, undefined, id || undefined),
      { initialProps: '' }
    );
    await waitFor(() => expect(result.current.data?.cpu).toEqual(points(10)));
    rerender('mac');
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(result.current.data?.cpu).toEqual(points(20)));
    expect(client.GET.mock.calls[1]?.[1].params.query).toMatchObject({
      remoteNode: 'east',
      workerId: 'mac',
      since: undefined,
      view: 'trend',
    });
    await result.current.read({ view: 'samples', limit: 12 });
    expect(client.GET.mock.calls[2]?.[1].params.query).toMatchObject({
      remoteNode: 'east',
      workerId: 'mac',
      view: 'samples',
    });
    rerender('');
    expect(result.current.data?.cpu).toEqual(points(10));
  });
  it('advances the cursor with sparse worker samples even when CPU is missing or stale', async () => {
    const workerIds = ['sparse'];
    client.GET.mockResolvedValueOnce({
      data: { workerIds, memory: points(10, 15), disk: points(12) },
    })
      .mockResolvedValueOnce({
        data: {
          workerIds,
          keepFrom: 10,
          replaceFrom: 15,
          memory: points(15),
          cpu: points(20),
          load: points(25),
        },
      })
      .mockResolvedValueOnce({
        data: { workerIds, keepFrom: 15, replaceFrom: 25, load: points(25) },
      });
    const { result } = renderHook(() =>
      useResourceHistory('east', '1h', false, undefined, 'sparse')
    );
    await waitFor(() =>
      expect(result.current.data?.memory).toEqual(points(10, 15))
    );
    for (const since of [15, 25]) {
      await act(async () => {
        await result.current.mutate();
      });
      expect(client.GET.mock.lastCall?.[1].params.query.since).toBe(since);
    }
    expect(result.current.data).toMatchObject({
      cpu: points(20),
      memory: points(15),
      disk: [],
      load: points(25),
    });
  });
  it('does not label a legacy remote server response as worker data', async () => {
    client.GET.mockResolvedValueOnce({ data: { cpu: points(1) } });
    const { result } = renderHook(() =>
      useResourceHistory('legacy', '1h', false, undefined, 'mac')
    );
    await waitFor(() => expect(result.current.data).toEqual({}));
  });
  it('evicts the expired head and replaces the previous unfinished bucket', () => {
    const before = { cpu: points(1, 2, 5, 8, 11, 12), load: points(2, 8, 12) };
    const next = mergeHistory(before, {
      cpu: points(3, 4, 11, 13),
      load: points(3, 13),
      keepFrom: 5,
      replaceFrom: 10,
    });
    expect(next.cpu).toEqual(points(3, 4, 5, 8, 11, 13));
    expect(next.load).toEqual(points(3, 8, 13));
    expect(before.cpu).toHaveLength(6);
  });
  it('handles raw overlap and a fresh full response after a long pause', () => {
    const raw = mergeHistory(
      { cpu: points(2, 3, 4) },
      { cpu: points(4, 5), keepFrom: 3, replaceFrom: 4 }
    );
    expect(raw.cpu).toEqual(points(3, 4, 5));
    expect(mergeHistory(raw, { cpu: points(20) }).cpu).toEqual(points(20));
  });
});
