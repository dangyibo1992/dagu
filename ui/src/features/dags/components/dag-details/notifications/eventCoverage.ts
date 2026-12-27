// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  NotificationEventType as Event,
  type NotificationRouteEventType,
} from '@/api/v1/schema';
import {
  type DraftChannel,
  type DraftSettings,
  EVENT_OPTIONS,
  isApprovalChannel,
} from './notificationDrafts';
import type { EffectiveNotificationRoute } from './useNotificationSettings';

// Mirror matchesConfiguredEvent in internal/notification/model.go.
export function matchesConfiguredEvent(
  events: readonly (Event | NotificationRouteEventType)[],
  event: Event | NotificationRouteEventType
) {
  return (
    events.includes(event) ||
    (event === Event.dag_run_partially_succeeded &&
      events.includes(Event.dag_run_succeeded))
  );
}

// Counts configured routes, not recipients or successful deliveries.
export function eventCoverage(
  draft: DraftSettings | null,
  channels: DraftChannel[],
  inherited: EffectiveNotificationRoute[]
) {
  const enabled = new Map(
    channels.filter((c) => c.enabled && c.id).map((c) => [c.id, c])
  );
  return EVENT_OPTIONS.map(({ value, label }) => {
    let count = 0;
    if (!draft) {
      count = inherited.filter(
        (route) =>
          route.enabled &&
          route.channelEnabled &&
          matchesConfiguredEvent(route.events, value)
      ).length;
    } else if (draft.enabled && matchesConfiguredEvent(draft.events, value)) {
      count = draft.targets.filter(
        (target) =>
          target.enabled &&
          (!target.events.length ||
            matchesConfiguredEvent(target.events, value))
      ).length;
      for (const sub of draft.subscriptions) {
        const channel = enabled.get(sub.channelId);
        if (
          !sub.enabled ||
          !channel ||
          (sub.events.length && !matchesConfiguredEvent(sub.events, value))
        )
          continue;
        if (
          isApprovalChannel(channel) &&
          (value !== Event.dag_run_waiting || !sub.approvalStep?.trim())
        )
          continue;
        count++;
      }
    }
    return { value, label, count };
  });
}

// A single-target test bypasses event filters. A test of the whole workflow
// follows the saved rules (testTargetsForDAGSettings and testTargetsForRoutes).
export function testDestinations(
  draft: DraftSettings | null,
  channels: DraftChannel[],
  inherited: EffectiveNotificationRoute[],
  event: Event,
  targetId?: string
): DraftChannel[] {
  const enabled = new Map(
    channels.filter((c) => c.id && c.enabled).map((c) => [c.id, c])
  );
  if (!draft) {
    return inherited.flatMap((route) => {
      const channel = enabled.get(route.channelId);
      return channel &&
        route.enabled &&
        matchesConfiguredEvent(route.events, event)
        ? [channel]
        : [];
    });
  }
  if (
    !targetId &&
    (!draft.enabled || !matchesConfiguredEvent(draft.events, event))
  )
    return [];
  const selected = (
    item:
      | DraftSettings['targets'][number]
      | DraftSettings['subscriptions'][number]
  ) =>
    targetId
      ? item.id === targetId ||
        ('channelId' in item && item.channelId === targetId)
      : item.enabled &&
        (!item.events.length || matchesConfiguredEvent(item.events, event));
  return [
    ...draft.targets.filter(selected),
    ...draft.subscriptions
      .filter(selected)
      .flatMap((sub) => enabled.get(sub.channelId) ?? []),
  ];
}
