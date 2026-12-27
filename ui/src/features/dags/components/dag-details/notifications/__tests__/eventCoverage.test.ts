// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, it } from 'vitest';
import {
  NotificationEventType as Event,
  NotificationProviderType as Provider,
} from '@/api/v1/schema';
import { testDestinations } from '../eventCoverage';
import { blankChannel, blankTarget, defaultDraft } from '../notificationDrafts';

it('previews only matching destinations and respects disabled channels', () => {
  const channel = {
    ...blankChannel(Provider.command),
    id: 'ops',
    enabled: true,
  };
  const draft = defaultDraft();
  draft.events = [Event.dag_run_succeeded];
  draft.subscriptions = [
    { id: 'sub', channelId: 'ops', enabled: true, events: [] },
  ];
  const preview = () =>
    testDestinations(draft, [channel], [], Event.dag_run_partially_succeeded);
  expect(preview()).toEqual([channel]);
  channel.enabled = false;
  expect(preview()).toEqual([]);
  expect(
    testDestinations(draft, [channel], [], Event.dag_run_failed, 'sub')
  ).toEqual([]);
});

it('shows a disabled local target only for an explicit single-target test', () => {
  const target = { ...blankTarget(Provider.email), id: 'mail', enabled: false };
  const draft = { ...defaultDraft(), targets: [target] };
  expect(testDestinations(draft, [], [], Event.dag_run_failed)).toEqual([]);
  expect(testDestinations(draft, [], [], Event.dag_run_failed, 'mail')).toEqual(
    [target]
  );
});
