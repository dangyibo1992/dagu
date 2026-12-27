// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ArrowRight, CalendarClock, Webhook } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useRequestProject } from '@/contexts/ProjectContext';
import { buildDAGPageURL } from '@/features/dag-runs/lib/dagRunUrls';
import { projectLink } from '@/lib/project';
import { Badge } from '@/components/ui/badge';
import RelativeTime from '@/components/ui/relative-time';
import Ticker from '@/components/ui/ticker';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { useCanManageWebhooks } from '@/contexts/AuthContext';
import { useConfig } from '@/contexts/ConfigContext';
import { useRemoteNode } from '@/contexts/RemoteNodeContext';
import { useQuery } from '@/hooks/api';
import { whenEnabled } from '@/hooks/queryUtils';
import { useI18n } from '@/i18n/I18nProvider';
import { formatAbsoluteTime } from '@/lib/dagRunTiming';
import { cn } from '@/lib/utils';
import type { components } from '@/api/v1/schema';
import { isServiceDAG, parseNextRun } from '../../../../lib/dagSchedule';
import {
  summarizeSchedules,
  type ScheduleEntry,
  type ScheduleSummary,
  type ScheduleWording,
} from '../../lib/scheduleSummary';

type DAGFile = components['schemas']['DAGFile'];

type Translate = ReturnType<typeof useI18n>['ts'];

const REFRESH_MS = 15_000;

/**
 * The webhook marker of one workflow; nothing without a webhook, and nothing
 * when the instance gives no webhook list (no webhook store, a lower role or
 * a remote node). The list is one request that every row shares.
 */
export function WebhookIndicator({ fileName }: { fileName: string }) {
  const { ts } = useI18n();
  const canManage = useCanManageWebhooks();
  const remoteNode = useRemoteNode();
  // The gate reads the local server only: a remote node can refuse the read
  // with a 401, which signs the user out of the local server.
  const enabled = canManage && remoteNode === 'local';
  const init = useMemo(
    () => whenEnabled(enabled, { params: { query: { remoteNode } } }),
    [enabled, remoteNode]
  );
  const { data } = useQuery('/webhooks', init);
  if (!enabled || !Array.isArray(data?.webhooks)) return null;
  const webhook = data.webhooks.find((item) => item.dagName === fileName);
  if (!webhook) return null;

  const label = ts(webhook.enabled ? 'Webhook enabled' : 'Webhook disabled');
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      data-testid="webhook-indicator"
      className={cn(
        'inline-flex size-5 shrink-0 items-center justify-center',
        webhook.enabled ? 'text-foreground/80' : 'text-muted-foreground/50'
      )}
    >
      <Webhook className="size-3.5" aria-hidden="true" />
    </span>
  );
}

function wordingText(ts: Translate, entry: ScheduleEntry): string {
  const wording: ScheduleWording | null = entry.wording;
  return wording ? ts(wording.key, wording.values) : entry.expression;
}

function ScheduleList({
  summary,
  ts,
}: {
  summary: ScheduleSummary;
  ts: Translate;
}) {
  return (
    <ul
      className="min-w-0 divide-y divide-border text-xs"
      data-testid="schedule-list"
    >
      {summary.entries.map((entry) => {
        const next =
          summary.nextRun && formatAbsoluteTime(entry.next, { seconds: false });
        const soonest =
          next && entry.next?.getTime() === summary.nextRun?.getTime();
        return (
          <li
            key={entry.id}
            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2.5"
          >
            <div className="min-w-0 flex-1 basis-36 space-y-1 [overflow-wrap:anywhere]">
              <span
                className={cn('font-medium', !entry.wording && 'font-mono')}
              >
                {wordingText(ts, entry)}
              </span>
              {entry.profile && (
                <span className="ml-1.5 text-muted-foreground">
                  {ts('profile {name}', { name: entry.profile })}
                </span>
              )}
              {entry.wording && (
                <code
                  className="block text-[11px] text-muted-foreground"
                  dir="ltr"
                >
                  {entry.expression}
                </code>
              )}
            </div>
            <span className="flex flex-wrap items-center gap-1.5 tabular-nums">
              {soonest && (
                <Badge size="sm" className="bg-foreground text-background">
                  {ts('Next')}
                </Badge>
              )}
              {next ??
                (summary.suspended ? ts('Suspended') : ts('No upcoming run'))}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function ScheduleSettingsLink({ fileName }: { fileName: string }) {
  const { ts } = useI18n();
  const remoteNode = useRemoteNode();
  const project = useRequestProject();
  const { search } = useLocation();
  const workspace = new URLSearchParams(search).get('workspace') ?? undefined;
  const url = buildDAGPageURL({ fileName, remoteNode, workspace });
  return (
    <Button asChild size="sm" className="justify-self-end">
      <Link to={projectLink(url + '&panel=cron', project)}>
        {ts('Open schedule settings')}
        <ArrowRight aria-hidden="true" />
      </Link>
    </Button>
  );
}

function ScheduleText({
  summary,
  ts,
  now,
}: {
  summary: ScheduleSummary;
  ts: Translate;
  now: Date;
}) {
  const { lead, nextRun, suspended } = summary;
  const wording = lead ? wordingText(ts, lead) : '';
  const wordingNode = lead ? (
    <span
      title={lead.expression}
      className={cn(!lead.wording && 'font-mono text-[11px]')}
    >
      {wording}
    </span>
  ) : null;

  let head: ReactNode;
  if (suspended) {
    head = <span>{ts('Suspended')}</span>;
  } else if (nextRun && nextRun.getTime() <= now.getTime()) {
    head = <span>{ts('Due now')}</span>;
  } else if (nextRun) {
    head = (
      <RelativeTime
        timestamp={nextRun.toISOString()}
        absolute={formatAbsoluteTime(nextRun)}
        compact
        until
        className="text-foreground/80"
      />
    );
  } else {
    head = <span>{ts('No upcoming run')}</span>;
  }

  return (
    <span
      className={cn('min-w-0 truncate', suspended && 'text-muted-foreground')}
    >
      {suspended ? (
        <>
          {wordingNode}
          {wordingNode && ' · '}
          {head}
        </>
      ) : (
        <>
          {head}
          {wordingNode && ' · '}
          {wordingNode}
        </>
      )}
    </span>
  );
}

function ScheduleBody({ dag }: { dag: DAGFile }) {
  const { ts } = useI18n();
  const { tz } = useConfig();
  const [open, setOpen] = useState(false);
  const now = new Date();
  const summary = summarizeSchedules(dag.dag.schedule ?? [], now, {
    suspended: dag.suspended,
    serverNextRun: parseNextRun(dag.nextRun),
    timeZone: tz,
  });
  return (
    <span className="flex min-w-0 items-center gap-1">
      <ScheduleText summary={summary} ts={ts} now={now} />
      {summary.extra > 0 && (
        <Dialog open={open} onOpenChange={setOpen}>
          <Tooltip>
            <DialogTrigger asChild>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={ts('Show all {count} schedules', {
                    count: summary.entries.length,
                  })}
                  className="shrink-0 rounded-md hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={(event) => event.stopPropagation()}
                >
                  <Badge size="sm">+{summary.extra}</Badge>
                </button>
              </TooltipTrigger>
            </DialogTrigger>
            {!open && (
              <TooltipContent
                side="bottom"
                align="start"
                className="w-[min(25rem,calc(100vw-2rem))] max-h-[50vh] overflow-y-auto px-3"
                onClick={(event) => event.stopPropagation()}
              >
                <ScheduleList summary={summary} ts={ts} />
              </TooltipContent>
            )}
          </Tooltip>
          <DialogContent
            className="max-h-[85dvh] max-w-[min(34rem,calc(100vw-1.5rem))] grid-rows-[auto_minmax(0,1fr)_auto] gap-3 rounded-xl p-5"
            onClick={(event) => event.stopPropagation()}
          >
            <DialogHeader className="min-w-0 pr-6">
              <DialogTitle className="flex min-w-0 items-center gap-2">
                <CalendarClock className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{dag.dag.name || dag.fileName}</span>
              </DialogTitle>
              <DialogDescription>
                {ts('All schedules')} ·{' '}
                {ts('Preview times in {zone}', {
                  zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                })}
              </DialogDescription>
            </DialogHeader>
            <div className="min-h-0 overflow-y-auto rounded-lg border border-border px-3">
              <ScheduleList summary={summary} ts={ts} />
            </div>
            <ScheduleSettingsLink fileName={dag.fileName} />
          </DialogContent>
        </Dialog>
      )}
    </span>
  );
}

function ServiceText({ ts }: { ts: Translate }) {
  return <span className="min-w-0 truncate">{ts('Service')}</span>;
}

/**
 * The schedule of a workflow on one line: when it runs next and which
 * schedule fires then, a "+N" marker with the list of all schedules, and the
 * webhook marker. A service DAG says that it is a service instead.
 * `emptyLabel` false hides the "No schedule" text.
 */
export function ScheduleLine({
  dag,
  emptyLabel = true,
  indicator = true,
}: {
  dag: DAGFile;
  emptyLabel?: boolean;
  /** False leaves out the webhook marker, for a row that has its switch. */
  indicator?: boolean;
}) {
  const { ts } = useI18n();
  const hasSchedule = (dag.dag.schedule ?? []).length > 0;
  return (
    <div
      data-testid="schedule-line"
      className="flex h-6 min-w-0 items-center gap-1 text-xs font-normal text-muted-foreground"
    >
      {hasSchedule ? (
        <Ticker intervalMs={REFRESH_MS}>
          {() => <ScheduleBody dag={dag} />}
        </Ticker>
      ) : isServiceDAG(dag.dag) ? (
        <ServiceText ts={ts} />
      ) : (
        emptyLabel && <span className="truncate">{ts('No schedule')}</span>
      )}
      {indicator && <WebhookIndicator fileName={dag.fileName} />}
    </div>
  );
}
