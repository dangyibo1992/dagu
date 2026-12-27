// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ChevronRight, Layers, Radio } from 'lucide-react';
import React from 'react';
import { Link } from 'react-router-dom';
import { components } from '@/api/v1/schema';
import {
  ServiceDAGStateBadge,
  ServiceDAGStatusText,
} from '@/features/service-dags/components/ServiceDAGState';
import { cn } from '@/lib/utils';
import { I18nText } from '@/i18n/I18nText';

import { useI18n } from '@/i18n/I18nProvider';
import { hiddenRuns, usedSlots } from '../lib/hiddenRuns';

/** Include shared slots without using a hidden run as a visible activity. */
export function queueLoad(
  queue: components['schemas']['Queue']
): number | null {
  return queue.maxConcurrency && queue.maxConcurrency > 0
    ? usedSlots(queue) / queue.maxConcurrency
    : null;
}

const cardStyle =
  'group flex h-full min-w-0 flex-col gap-3 rounded-lg border bg-card p-4 transition-colors hover:border-border-strong hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset';
interface QueueCardProps {
  queue: components['schemas']['Queue'];
  /**
   * The service DAG that owns the queue. A service DAG restarts without end, so
   * its counts only flip between zero and one; its state says more.
   */
  dag?: components['schemas']['ServiceDAG'];
}

/** A queue that a service DAG owns, shown as the service DAG rather than as counts. */
function ServiceDAGQueueCard({
  queue,
  dag,
}: {
  queue: components['schemas']['Queue'];
  dag: components['schemas']['ServiceDAG'];
}) {
  return (
    <Link
      to={`/queues/${encodeURIComponent(queue.name)}`}
      className={cardStyle}
    >
      <div className="flex items-start justify-between gap-3">
        <Radio aria-hidden className="mt-1 size-4 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <h3 className="[overflow-wrap:anywhere] text-sm font-semibold text-foreground">
            {queue.name}
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            <I18nText text={'Service DAG'} />
          </p>
        </div>
        <ChevronRight className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5" />
      </div>
      <div className="flex items-center justify-between gap-3">
        <ServiceDAGStatusText
          dag={dag}
          className="min-w-0 truncate text-sm text-muted-foreground"
        />
        <ServiceDAGStateBadge state={dag.state} />
      </div>
    </Link>
  );
}

function QueueCard({ queue, dag }: QueueCardProps) {
  if (dag) {
    return <ServiceDAGQueueCard queue={queue} dag={dag} />;
  }
  return (
    <Link
      to={`/queues/${encodeURIComponent(queue.name)}`}
      className={cardStyle}
    >
      <div className="flex items-center gap-2">
        <Layers aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <h3 className="min-w-0 flex-1 text-sm font-semibold [overflow-wrap:anywhere]">
          {queue.name}
        </h3>
        <ChevronRight
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
        />
      </div>
      <QueueStats queue={queue} />
    </Link>
  );
}

/** Capacity is shared across projects. Running and queued counts are scoped. */
export function QueueStats({
  queue,
  service = false,
  detail = false,
}: {
  queue: components['schemas']['Queue'];
  service?: boolean;
  detail?: boolean;
}) {
  const { t, ts } = useI18n();
  const slots = usedSlots(queue);
  const hidden = hiddenRuns(queue);
  const limit = queue.maxConcurrency;
  const load = service ? null : queueLoad(queue);
  // A queue with an unused slot must not appear full after rounding.
  const utilization =
    load === null
      ? null
      : load < 1
        ? Math.min(99, Math.round(load * 100))
        : Math.round(load * 100);
  return (
    <div
      className={cn(
        'grid min-w-0 grid-cols-2 items-center gap-x-4 gap-y-3',
        detail &&
          'rounded-lg border bg-card px-4 py-3 @xl:grid-cols-[1fr_1fr_2fr]'
      )}
    >
      <SummaryStat label={ts('Running')} value={queue.runningCount || 0} />
      <SummaryStat
        label={ts('Queued')}
        value={formatQueuedCount(
          queue.queuedCount || 0,
          queue.queuedCountCapped === true
        )}
        emphasized={queue.queuedCount > 0}
      />
      {!service && utilization === null && (
        <span
          className={cn(
            'col-span-2 text-xs text-muted-foreground',
            detail && '@xl:col-span-1'
          )}
        >
          {ts('Capacity unknown')}
        </span>
      )}
      {utilization !== null && limit !== undefined && (
        <div
          className={cn(
            'col-span-2 min-w-0 space-y-1.5',
            detail && '@xl:col-span-1'
          )}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span>{ts('Capacity')}</span>
            <span className="tabular-nums">
              {slots}/{limit} {ts('in use')} · {utilization}%
            </span>
          </div>
          <div
            aria-hidden
            className="h-1.5 overflow-hidden rounded-full bg-border"
          >
            <div
              className="h-full rounded-full bg-foreground transition-[width] motion-reduce:transition-none"
              style={{ width: Math.min(100, (slots / limit) * 100) + '%' }}
            />
          </div>
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            {slots >= limit ? (
              <span className="rounded bg-foreground px-1.5 py-0.5 font-medium text-background">
                {ts('At capacity')}
              </span>
            ) : (
              <>
                <span>{ts('Free slots')}</span>
                <span className="font-medium tabular-nums text-foreground">
                  {limit - slots}
                </span>
              </>
            )}
          </div>
        </div>
      )}
      {hidden > 0 && (
        <p className="col-span-full text-xs text-muted-foreground">
          {t('common.runsInOtherProjects', { count: hidden })}
        </p>
      )}
    </div>
  );
}

// formatQueuedCount renders a capped count as a lower bound, e.g. "500+",
// so a truncated server-side scan is never shown as an exact total.
export function formatQueuedCount(count: number, capped: boolean): string {
  return capped ? `${count}+` : `${count}`;
}

function SummaryStat({
  label,
  value,
  emphasized = false,
}: {
  label: string;
  value: React.ReactNode;
  emphasized?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-md bg-muted/50 px-2.5 py-1.5',
        emphasized && 'bg-muted ring-1 ring-inset ring-foreground/25'
      )}
    >
      <span className="text-xl font-semibold tabular-nums leading-6 text-foreground [overflow-wrap:anywhere]">
        {value}
      </span>
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {emphasized && (
          <span aria-hidden className="size-1.5 rounded-full bg-foreground" />
        )}
        {label}
      </span>
    </div>
  );
}

export default QueueCard;
