// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TunnelStatusResponseStatus } from '@/api/v1/schema';
import { loadStaticMessages, translateStatic } from '@/i18n/translateStatic';
import ResourceChart from '../ResourceChart';
import ServiceCard from '../ServiceCard';
import TunnelStatusCard from '../TunnelStatusCard';

vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('recharts')>()),
  // jsdom has no element sizes for the SVG. The summary must stand alone.
  ResponsiveContainer: () => null,
}));

describe('system health', () => {
  it('distinguishes an empty history or a failed request from a measured zero', () => {
    const { rerender } = render(<ResourceChart title="CPU" data={[]} />);
    expect(screen.getByText('No samples yet')).toBeVisible();
    expect(screen.queryByText(/%/)).toBeNull();
    const data = [
      { timestamp: 1, value: 43.7 },
      { timestamp: 2, value: 0 },
    ];
    rerender(<ResourceChart title="CPU" data={data} />);
    expect(screen.getByText('0.0%')).toBeVisible();
    expect(screen.getByText('Peak 43.7%')).toBeVisible();
    rerender(<ResourceChart title="CPU" data={data} error="private error" />);
    expect(screen.getByText('Failed to load data')).toBeVisible();
    expect(screen.queryByText('private error')).toBeNull();
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it('formats load separately from percentages', () => {
    render(
      <ResourceChart
        title="Load average"
        data={[{ timestamp: 1234, value: 1.2 }]}
        unit=""
      />
    );
    expect(screen.getByText('1.2')).toBeVisible();
    expect(screen.getByText('Peak 1.2')).toBeVisible();
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it('describes every status in text and rejects malformed uptime', () => {
    const instances = (['active', 'inactive', 'unknown'] as const).map(
      (status) => ({
        instanceId: status,
        host: 'host',
        status,
        startedAt: 'invalid',
      })
    );
    render(
      <ServiceCard
        title="Scheduler Service"
        icon={null}
        instances={instances}
      />
    );
    for (const status of ['Active', 'Inactive', 'Unknown'])
      expect(screen.getByText(status)).toBeVisible();
    expect(screen.getByText('1/3 active')).toBeVisible();
    expect(screen.queryByText(/NaN/)).toBeNull();
  });

  it('keeps connection status and URL actions accessible', () => {
    render(
      <TunnelStatusCard
        isLoading={false}
        data={{
          status: TunnelStatusResponseStatus.reconnecting,
          enabled: true,
          publicUrl: 'https://example.test',
        }}
      />
    );
    expect(screen.getByText('Reconnecting…')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Copy URL' })).toBeEnabled();
    expect(
      screen.getByRole('button', { name: 'Open in new tab' })
    ).toBeEnabled();
  });

  it.each(['zh-CN', 'ja', 'de', 'fr'] as const)(
    'registers localized health labels in %s',
    async (locale) => {
      await loadStaticMessages(locale);
      expect(translateStatic(locale, 'Connecting…')).not.toBe('Connecting…');
      const peak = translateStatic(locale, 'Peak {value}', { value: '42%' });
      expect(peak).not.toBe('Peak 42%');
      expect(peak).toContain('42%');
      const copy = translateStatic(locale, 'Copy {label} path', {
        label: 'Git',
      });
      expect(copy).not.toBe('Copy Git path');
      expect(copy).toContain('Git');
    }
  );
});
