// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Check, ChevronDown, Copy, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { useCopyFeedback } from '@/hooks/useCopyFeedback';
import { useI18n } from '@/i18n/I18nProvider';
import { isUnsetTime } from '@/lib/dagRunTiming';
import { cn } from '@/lib/utils';
import { ServiceUptime } from './ServiceUptime';

interface ServiceInstance {
  instanceId: string;
  host: string;
  status: 'active' | 'inactive' | 'unknown';
  startedAt: string;
  port?: number;
  /** Shown under the instance's line. */
  detail?: ReactNode;
}

interface ServiceCardProps {
  title: string;
  instances: ServiceInstance[];
  icon: ReactNode;
  isLoading?: boolean;
  error?: string;
}

function InstanceRow({
  instance,
  stale,
}: {
  instance: ServiceInstance;
  stale: boolean;
}) {
  const { locale, ts } = useI18n();
  const { copied, copy } = useCopyFeedback();
  const { instanceId, host, port, startedAt } = instance;
  const address = !host
    ? ts('Unknown')
    : !port
      ? host
      : host.includes(':') && !host.startsWith('[')
        ? `[${host}]:${port}`
        : `${host}:${port}`;
  const start = isUnsetTime(startedAt) ? NaN : Date.parse(startedAt);
  const status = stale ? 'unknown' : instance.status;
  return (
    <li className="px-3 py-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <bdi className="min-w-0 font-mono font-medium">{address}</bdi>
        <span className="inline-flex items-center gap-1.5 rounded border bg-muted/40 px-1.5 py-0.5 text-[11px] font-medium">
          <span
            aria-hidden
            className={cn(
              'size-1.5 shrink-0 rounded-full',
              status === 'active'
                ? 'bg-success'
                : status === 'inactive'
                  ? 'bg-warning'
                  : 'bg-muted-foreground'
            )}
          />
          {ts(
            status === 'active'
              ? 'Active'
              : status === 'inactive'
                ? 'Inactive'
                : 'Unknown'
          )}
        </span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        {status === 'active' && <ServiceUptime startedAt={startedAt} />}
        <details
          data-testid="service-instance-details"
          className="group min-w-0 open:w-full"
        >
          <summary
            aria-label={ts('Instance details for {host}', { host: address })}
            className="flex w-fit cursor-pointer list-none items-center gap-1 rounded py-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {ts('Details')}
            <ChevronDown
              aria-hidden
              className="size-3.5 group-open:rotate-180"
            />
          </summary>
          <dl className="mt-1.5 space-y-2 rounded-md border bg-muted/30 p-2">
            <div>
              <dt className="text-muted-foreground">{ts('Instance ID')}</dt>
              <dd className="flex items-center justify-between gap-1">
                <code className="min-w-0 select-all">{instanceId || '—'}</code>
                {instanceId && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={ts('Copy instance ID')}
                    title={ts('Copy instance ID')}
                    data-testid="service-instance-copy"
                    onClick={() => void copy(instanceId)}
                  >
                    {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                    <span className="sr-only" role="status">
                      {copied ? ts('Copied!') : ''}
                    </span>
                  </Button>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{ts('Started At')}</dt>
              <dd className="mt-0.5 tabular-nums">
                {Number.isFinite(start) ? (
                  <time dateTime={startedAt}>
                    {new Date(start).toLocaleString(locale, {
                      timeZoneName: 'short',
                    })}
                  </time>
                ) : (
                  '—'
                )}
              </dd>
            </div>
          </dl>
        </details>
      </div>
      {instance.detail}
    </li>
  );
}

function ServiceCard({
  title,
  instances,
  icon,
  isLoading,
  error,
}: ServiceCardProps) {
  const { ts } = useI18n();
  const activeCount = instances.filter((i) => i.status === 'active').length;
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border border-border bg-card [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b bg-muted/40 px-3 py-2.5">
        <div aria-hidden className="text-muted-foreground">
          {icon}
        </div>
        <h2 className="text-sm font-semibold">{title}</h2>
        {instances.length > 0 && !error && (
          <span className="ml-auto rounded bg-background px-1.5 py-0.5 text-xs tabular-nums text-foreground">
            {activeCount}/{instances.length} {ts('active')}
          </span>
        )}
      </div>
      {error ? (
        <div role="alert" className="flex items-start gap-2 px-3 py-3 text-xs">
          <TriangleAlert aria-hidden className="size-4 shrink-0" />
          <span>
            {ts(
              instances.length
                ? 'Refresh failed. Showing the last reported instances.'
                : 'Failed to load data'
            )}
          </span>
        </div>
      ) : (
        !instances.length && (
          <div
            role="status"
            className="px-3 py-3 text-xs text-muted-foreground"
          >
            {ts(isLoading ? 'Loading...' : 'No instances')}
          </div>
        )
      )}
      {instances.length > 0 && (
        <ul aria-label={title} className="max-h-80 divide-y overflow-y-auto">
          {instances.map((instance) => (
            <InstanceRow
              key={instance.instanceId}
              instance={instance}
              stale={!!error}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

export default ServiceCard;
