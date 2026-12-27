// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@/test/userEvent';
import { expect, it, vi } from 'vitest';
import { TunnelStatusResponseStatus as Status } from '@/api/v1/schema';
import { copyText } from '@/lib/clipboard';
import ServiceCard from '../ServiceCard';
import TunnelStatusCard from '../TunnelStatusCard';

vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn(async () => true) }));

const instance = {
  instanceId: 'coord-42',
  status: 'active' as const,
  host: '2001:db8::1',
  port: 50055,
  startedAt: '2025-01-15T11:22:33Z',
};
const card = { title: 'Coordinator Service', icon: null };

it('shows the full address, exact start and copy feedback in the details', async () => {
  const user = userEvent.setup();
  render(<ServiceCard {...card} instances={[instance]} />);
  expect(screen.getByText('[2001:db8::1]:50055')).toBeVisible();
  await user.click(screen.getByText('Details'));
  expect(screen.getByText(instance.instanceId)).toBeVisible();
  const details = screen.getByTestId('service-instance-details');
  expect(details.querySelector('time')).toHaveAttribute(
    'datetime',
    instance.startedAt
  );
  await user.click(screen.getByRole('button', { name: 'Copy instance ID' }));
  await waitFor(() =>
    expect(copyText).toHaveBeenCalledWith(instance.instanceId)
  );
  expect(await screen.findByText('Copied!')).toBeInTheDocument();
});

it('separates an empty list, loading, unavailable and stale data', () => {
  const { rerender } = render(
    <ServiceCard {...card} isLoading instances={[]} />
  );
  expect(screen.getByText('Loading...')).toBeVisible();
  rerender(<ServiceCard {...card} instances={[]} />);
  expect(screen.getByText('No instances')).toBeVisible();
  rerender(
    <ServiceCard {...card} isLoading error="private error" instances={[]} />
  );
  expect(screen.getByRole('alert')).toHaveTextContent('Failed to load data');
  expect(screen.queryByText('Loading...')).toBeNull();
  rerender(
    <ServiceCard {...card} error="private error" instances={[instance]} />
  );
  expect(screen.getByRole('alert')).toHaveTextContent(
    'last reported instances'
  );
  expect(screen.getByText('Unknown')).toBeVisible();
  expect(screen.queryByText(/active|private error|running for/i)).toBeNull();
});

it.each([
  'javascript:alert(1)',
  'https://admin:secret@example.test',
  'https://example.test/?token=secret',
  'https://example.test/#secret',
  'invalid',
])(
  'keeps a sensitive or invalid address out of the tunnel controls (%s)',
  (publicUrl) => {
    render(
      <TunnelStatusCard
        isLoading={false}
        data={{ enabled: true, publicUrl, status: Status.connected }}
      />
    );
    expect(screen.queryByText('Private')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Tunnel address hidden'
    );
    expect(document.body).not.toHaveTextContent(publicUrl);
  }
);

it('distinguishes a disabled tunnel from a failed refresh and stale connection', () => {
  const data = {
    enabled: true,
    status: Status.connected,
    publicUrl: 'https://example.test',
  };
  const { rerender } = render(
    <TunnelStatusCard isLoading={false} data={undefined} />
  );
  expect(screen.getByText('Tunnel status unavailable')).toBeVisible();
  rerender(
    <TunnelStatusCard
      isLoading={false}
      data={{ ...data, enabled: false, status: Status.disabled }}
    />
  );
  expect(screen.getByText('Disabled')).toBeVisible();
  expect(screen.queryByRole('button')).toBeNull();
  rerender(
    <TunnelStatusCard isLoading={false} data={data} error="private error" />
  );
  expect(screen.getByRole('alert')).toHaveTextContent('Failed to load data');
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByText(/connected|private error/i)).toBeNull();
});
