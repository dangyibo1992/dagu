// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { AlertTriangle, ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { NotificationRouteEventType as Event } from '@/api/v1/schema';
import {
  type DraftChannel,
  isApprovalChannel,
  providerLabel,
} from '@/features/dags/components/dag-details/notifications/notificationDrafts';
import { matchesConfiguredEvent } from '@/features/dags/components/dag-details/notifications/eventCoverage';
import { useI18n } from '@/i18n/I18nProvider';
import { cn } from '@/lib/utils';

type CoverageProps = {
  title?: string;
  options: { value: Event; label: string }[];
  draft: {
    enabled: boolean;
    routes: { enabled: boolean; channelId: string; events: Event[] }[];
  };
  channels: DraftChannel[];
};

/** Preview routing choices only. Delivery credentials are not checked here. */
export function RuleCoverage({
  title,
  options,
  draft,
  channels,
}: CoverageProps) {
  const { ts } = useI18n();
  const [selected, setSelected] = useState(Event.dag_run_failed);
  const active = new Map(
    channels
      .filter(
        (channel) =>
          channel.id && channel.enabled && !isApprovalChannel(channel)
      )
      .map((channel) => [channel.id, channel])
  );
  const events = options.map(({ value, label }) => {
    const targets = new Set<DraftChannel>();
    if (draft.enabled) {
      for (const route of draft.routes) {
        const channel = active.get(route.channelId);
        if (
          channel &&
          route.enabled &&
          matchesConfiguredEvent(route.events, value)
        ) {
          targets.add(channel);
        }
      }
    }
    return { value, label: ts(label), targets: [...targets] };
  });
  const current = events.find((event) => event.value === selected) ?? events[0];
  if (!current) return null;

  return (
    <section
      data-testid="notification-coverage"
      aria-label={title ?? ts('Rule preview')}
      className="space-y-2 rounded-lg border border-border bg-card p-3 text-xs"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <h3 className="text-sm font-semibold">{title ?? ts('Rule preview')}</h3>
        <span className="text-muted-foreground">
          {ts('Enabled channels per event')}
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {events.map(({ value, label, targets }) => (
          <button
            key={value}
            data-testid={`coverage-${value}`}
            type="button"
            aria-pressed={current.value === value}
            className={cn(
              'flex min-h-8 items-center gap-2 rounded-md border border-border px-2 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background',
              !targets.length && 'border-dashed text-muted-foreground'
            )}
            onClick={() => setSelected(value)}
          >
            {label}{' '}
            <span className="font-semibold tabular-nums">{targets.length}</span>
          </button>
        ))}
      </div>
      <div role="status" className="flex flex-wrap items-center gap-1.5">
        <span className="font-medium">{current.label}</span>
        <ArrowRight aria-hidden className="size-3.5 text-muted-foreground" />
        {current.targets.length ? (
          current.targets.map((target) => (
            <span
              key={target.id}
              className="max-w-full rounded bg-muted px-2 py-1 [overflow-wrap:anywhere]"
            >
              {target.name || ts(providerLabel(target.type))}
            </span>
          ))
        ) : (
          <span className="flex items-center gap-1.5 py-1">
            <AlertTriangle aria-hidden className="size-3.5 shrink-0" />
            {ts('No enabled channel for this event in these rules.')}
          </span>
        )}
      </div>
    </section>
  );
}
