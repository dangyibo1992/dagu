import { describe, expect, it, vi } from 'vitest';
import {
  classify,
  exception,
  loadSchedule,
  rangeOf,
  type Entry,
} from '../schedule';
import { Status } from '@/api/v1/schema';
describe('schedule calendar', () => {
  it('uses server midnight for leap months and DST weeks', () => {
    const month = rangeOf('2028-02-12', false, 'Asia/Shanghai');
    expect(month.dates).toHaveLength(29);
    expect(new Date(month.from * 1000).toISOString()).toBe(
      '2028-01-31T16:00:00.000Z'
    );
    const week = rangeOf('2027-03-14', true, 'America/New_York');
    expect(week.dates[0]).toBe('2027-03-08');
    expect(week.until - week.from).toBe(167 * 3600);
  });
  it('distinguishes timed-out decisions from manual rejections', () => {
    const state = classify({
      status: Status.Rejected,
      approvals: [{ outcome: 'expired' }],
    } as Parameters<typeof classify>[0]);
    expect(state).toBe('expired');
    expect(exception({ state } as Entry)).toBe(true);
    expect(exception({ state: 'waiting' } as Entry)).toBe(false);
  });
  it('merges paginated runs and projections, excludes cross-project runs and flags incomplete periods', async () => {
    const scope = { remoteNode: 'local', project: 'alpha', workspace: 'all' };
    const run = {
      name: 'job',
      startedAt: '2025-01-01T01:00:00Z',
      dagRunId: 'a',
      status: Status.Success,
    };
    const { from, until } = rangeOf('2025-01-01', false, 'UTC');
    const GET = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          pagination: { hasNextPage: false },
          dags: [
            {
              fileName: 'file',
              dag: { name: 'job' },
              missedStarts: [from + 10],
              plannedStarts: [from + 8000],
              scheduleIncomplete: true,
            },
          ],
        },
      })
      .mockResolvedValueOnce({ data: { dagRuns: [run], nextCursor: 'b' } })
      .mockResolvedValueOnce({
        data: { dagRuns: [run, { ...run, project: 'beta', dagRunId: 'c' }] },
      });
    const result = await loadSchedule(
      { GET } as unknown as Parameters<typeof loadSchedule>[0],
      scope,
      from,
      until,
      new AbortController().signal
    );
    expect(result.partial).toBe(true);
    expect(result.events.map((x) => x.state)).toEqual([
      'missed',
      'success',
      'planned',
    ]);
    expect(GET.mock.calls[2]?.[1].params.query).toMatchObject({
      ...scope,
      cursor: 'b',
    });
  });
});
