// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  NotificationProviderType as Provider,
  NotificationRouteEventType as Event,
} from '@/api/v1/schema';
import { blankChannel } from '@/features/dags/components/dag-details/notifications/notificationDrafts';
import { RuleCoverage } from '../RuleCoverage';

const options = [
  { value: Event.dag_run_failed, label: 'Failed' },
  { value: Event.connection_restored, label: 'Connection restored' },
];
const ops = {
  ...blankChannel(Provider.email),
  id: 'ops',
  name: 'Operations',
  enabled: true,
};
const failure = {
  channelId: 'ops',
  enabled: true,
  events: [Event.dag_run_failed],
};

describe('RuleCoverage', () => {
  it('includes partial successes in a success route only once', () => {
    const routes = [
      { ...failure, events: [Event.dag_run_succeeded] },
      { ...failure, events: [Event.dag_run_partially_succeeded] },
      { ...failure, channelId: 'second', events: [Event.dag_run_succeeded] },
    ];
    render(
      <RuleCoverage
        options={[
          {
            value: Event.dag_run_partially_succeeded,
            label: 'Partially succeeded',
          },
        ]}
        draft={{ enabled: true, routes }}
        channels={[ops, { ...ops, id: 'second', name: 'Second' }]}
      />
    );
    expect(
      screen.getByTestId('coverage-dag.run.partially_succeeded')
    ).toHaveTextContent('2');
  });

  it('previews only enabled routes with a usable channel, without delivery details', () => {
    const approval = blankChannel(Provider.feishu);
    approval.feishu.format = 'approval';
    const channels = [
      { ...ops, email: { ...ops.email, to: 'private@example.com' } },
      { ...ops, id: 'off', enabled: false },
      { ...approval, id: 'approval', enabled: true },
      { ...ops, id: 'muted' },
    ];
    const routes = [
      failure,
      { ...failure, channelId: 'missing' },
      { ...failure, channelId: 'off' },
      { ...failure, channelId: 'approval' },
      { ...failure, channelId: 'muted', enabled: false },
    ];
    const { rerender } = render(
      <RuleCoverage
        options={options}
        draft={{ enabled: true, routes }}
        channels={channels}
      />
    );
    expect(screen.getByRole('button', { name: 'Failed 1' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByRole('status')).toHaveTextContent('Operations');
    expect(screen.getByRole('status')).not.toHaveTextContent(
      'private@example.com'
    );
    rerender(
      <RuleCoverage
        options={options}
        draft={{ enabled: false, routes }}
        channels={channels}
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent('No enabled channel');
  });

  it('updates the selected event when rules change and resets unavailable events', () => {
    const draft = { enabled: true, routes: [failure] };
    const { rerender } = render(
      <RuleCoverage options={options} draft={draft} channels={[ops]} />
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Connection restored 0' })
    );
    expect(screen.getByRole('status')).toHaveTextContent('No enabled channel');
    const updated = { ...failure, events: [Event.connection_restored] };
    rerender(
      <RuleCoverage
        options={options}
        draft={{ enabled: true, routes: [updated] }}
        channels={[ops]}
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent('Operations');
    rerender(
      <RuleCoverage
        options={options.slice(0, 1)}
        draft={draft}
        channels={[ops]}
      />
    );
    expect(screen.getByRole('button', { name: 'Failed 1' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });
});
