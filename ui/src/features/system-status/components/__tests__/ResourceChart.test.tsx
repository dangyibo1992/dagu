// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen, within } from '@testing-library/react';
import userEvent from '@/test/userEvent';
import { describe, expect, it, vi } from 'vitest';
import ResourceChart from '../ResourceChart';

vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('recharts')>()),
  ResponsiveContainer: () => null,
}));

describe('resource measurements', () => {
  it('sorts by time, skips malformed readings and shows the percentage point change', () => {
    const data = [
      { timestamp: 90, value: 23 },
      { timestamp: 80, value: 48 },
      { timestamp: 100, value: NaN },
      { timestamp: Number.MAX_VALUE, value: 98 },
      { timestamp: 120, value: -1 },
    ];
    render(<ResourceChart data={data} title="CPU" />);
    expect(screen.getByText('23.0%')).toBeVisible();
    expect(screen.getByText('Peak 48.0%')).toBeVisible();
    expect(screen.getByText('Average 35.5%')).toBeVisible();
    expect(screen.getByText('-25.0 pp')).toBeVisible();
    expect(screen.getByText('Invalid samples omitted: 3')).toBeVisible();
    expect(data[0]?.timestamp).toBe(90);
  });

  it('represents a single load reading without a trend or a percentage', () => {
    const { rerender } = render(
      <ResourceChart
        title="Load"
        data={[{ timestamp: 10, value: 0 }]}
        unit=""
      />
    );
    expect(screen.getByText('0.0')).toBeVisible();
    expect(screen.queryByText(/Change since|%| pp/)).toBeNull();
    rerender(
      <ResourceChart
        title="Load"
        data={[
          { timestamp: 10, value: 0 },
          { timestamp: 14, value: 2.4 },
        ]}
        unit=""
      />
    );
    expect(screen.getByText('+2.4')).toBeVisible();
    expect(screen.queryByText(/%| pp/)).toBeNull();
  });

  it('keeps the open table stable during refreshes and restores focus on Escape', async () => {
    const user = userEvent.setup();
    const data = Array.from({ length: 13 }, (_, value) => ({
      timestamp: value + 1,
      value,
    }));
    const { rerender } = render(<ResourceChart title="CPU" data={data} />);
    const trigger = screen.getByRole('button', { name: 'View CPU details' });
    trigger.focus();
    await user.keyboard('{Enter}');
    await user.click(
      await screen.findByRole('button', { name: 'Sample details' })
    );
    const table = within(await screen.findByRole('table', { name: 'CPU' }));
    expect(table.getAllByRole('row')).toHaveLength(13);
    expect(table.getAllByRole('row')[1]).toHaveTextContent('12.0%');
    rerender(
      <ResourceChart
        title="CPU"
        data={[...data, { timestamp: 15, value: 80 }]}
      />
    );
    expect(table.queryByText('80.0%')).toBeNull();
    const next = screen.getByRole('button', { name: 'Next page' });
    await user.click(next);
    expect(table.getByText('0.0%')).toBeVisible();
    expect(next).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
    await user.keyboard('{Enter}');
    await user.click(
      await screen.findByRole('button', { name: 'Sample details' })
    );
    expect(
      within(await screen.findByRole('table')).getByText('80.0%')
    ).toBeVisible();
  });

  it('distinguishes invalid data from measured zero and hides unavailable actions', () => {
    render(
      <ResourceChart title="CPU" data={[{ timestamp: Infinity, value: 0 }]} />
    );
    expect(screen.getByText('No samples yet')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText(/%|Invalid Date/)).toBeNull();
  });
  it('opens on the latest reading, jumps to the correct page for a peak and returns to the chosen time', async () => {
    const user = userEvent.setup();
    const data = Array.from({ length: 25 }, (_, i) => ({
      timestamp: 100 + i,
      value: i === 12 ? 94 : i,
    }));
    const metrics = [
      { title: 'CPU', label: 'CPU', data },
      {
        title: 'Load average',
        label: 'Load',
        unit: '',
        data: [
          { timestamp: 113, value: 4.6 },
          { timestamp: 112, value: 3.2 },
          { timestamp: 111, value: 0 },
          { timestamp: 124, value: NaN },
        ],
      },
    ];
    render(<ResourceChart title="CPU" data={data} metrics={metrics} />);
    await user.click(screen.getByRole('button', { name: 'View CPU details' }));
    const dialog = within(await screen.findByRole('dialog'));
    const button = (name: string) => dialog.getByRole('button', { name });
    expect(dialog.queryByRole('table')).toBeNull();
    expect(button('CPU 24.0%')).toHaveAttribute('aria-pressed', 'true');
    expect(button('Load —')).toBeVisible();
    await user.click(button('Locate peak'));
    expect(button('Load 3.2')).toBeVisible();
    await user.click(button('Sample details'));
    expect(dialog.getByRole('status')).toHaveTextContent('13–24 / 25');
    const rows = dialog.getAllByRole('row');
    expect(rows[1]).toHaveAttribute('aria-current', 'true');
    expect(rows[1]).toHaveTextContent('94.0%');
    expect(rows[1]).toHaveTextContent('3.2');
    await user.click(within(rows[2]!).getByRole('button'));
    expect(button('Load 0.0')).toBeVisible();
    await user.click(button('Next sample'));
    await user.click(button('Load 3.2'));
    expect(dialog.getByRole('heading')).toHaveTextContent('Load average');
    await user.click(button('Locate peak'));
    expect(button('Load 4.6')).toHaveAttribute('aria-pressed', 'true');
    expect(button('CPU 13.0%')).toBeVisible();
    await user.click(button('Previous sample'));
    expect(button('CPU 94.0%')).toBeVisible();
  });

  it('keeps samples with the same timestamp and never fills missing measurements with zero', async () => {
    const user = userEvent.setup();
    const data = [
      { timestamp: 10, value: 2 },
      { timestamp: 10, value: 9 },
    ];
    render(
      <ResourceChart
        title="CPU"
        data={data}
        metrics={[
          { title: 'CPU', label: 'CPU', data },
          {
            title: 'Memory',
            label: 'Memory',
            data: [
              { timestamp: 10, value: -1 },
              { timestamp: 10, value: 15 },
            ],
          },
          { title: 'Disk', label: 'Disk', data: undefined },
        ]}
      />
    );
    await user.click(screen.getByRole('button', { name: 'View CPU details' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByRole('button', { name: 'Disk —' })).toBeDisabled();
    expect(dialog.getByRole('button', { name: 'Memory 15.0%' })).toBeVisible();
    await user.click(dialog.getByRole('button', { name: 'Previous sample' }));
    expect(dialog.getByRole('button', { name: 'CPU 2.0%' })).toBeVisible();
    expect(dialog.getByRole('button', { name: 'Memory —' })).toBeVisible();
    await user.click(dialog.getByRole('button', { name: 'Sample details' }));
    expect(dialog.getAllByRole('row')).toHaveLength(3);
  });
  it('reads the raw page around a peak and restores one-second precision for a point between extrema', async () => {
    const user = userEvent.setup();
    const data = [
      { timestamp: 100, value: 10 },
      { timestamp: 5000, value: 98 },
      { timestamp: 7200, value: 20 },
    ];
    const raw = [
      { timestamp: 4999, value: 37 },
      { timestamp: 5000, value: 98 },
    ];
    const readHistory = vi
      .fn()
      .mockResolvedValueOnce({ cpu: raw, sampleCount: 7101, pageOffset: 2196 })
      .mockResolvedValueOnce({ cpu: raw, sampleCount: 2, bucketSeconds: 0 });
    render(
      <ResourceChart
        title="CPU"
        data={data}
        history={{
          cpu: data,
          sampleCount: 7101,
          bucketSeconds: 5,
          averages: [44],
        }}
        readHistory={readHistory}
      />
    );
    expect(screen.getByText('Average 44.0%')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'View CPU details' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'Locate peak' }));
    await user.click(dialog.getByRole('button', { name: 'Sample details' }));
    const table = within(await dialog.findByRole('table'));
    expect(readHistory.mock.calls[0]?.[0]).toMatchObject({
      view: 'samples',
      from: 100,
      to: 7200,
      limit: 12,
      anchor: 5000,
    });
    expect(table.getAllByRole('row')[1]).toHaveAttribute(
      'aria-current',
      'true'
    );
    await user.click(within(table.getAllByRole('row')[2]!).getByRole('button'));
    expect(
      await dialog.findByRole('button', { name: 'CPU 37.0%' })
    ).toBeVisible();
    expect(readHistory.mock.calls[1]?.[0]).toEqual({
      view: 'trend',
      from: 4549,
      to: 5449,
    });
    await user.click(dialog.getByRole('button', { name: 'Full range' }));
    expect(dialog.getByText(/7101 samples/)).toBeVisible();
  });
});
