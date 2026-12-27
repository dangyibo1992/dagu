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
    const trigger = screen.getByRole('button', { name: 'Inspect CPU samples' });
    trigger.focus();
    await user.keyboard('{Enter}');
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
});
