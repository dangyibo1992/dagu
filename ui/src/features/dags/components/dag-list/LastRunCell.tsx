// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Status, type ServiceDAGState, type components } from '@/api/v1/schema';
import RelativeTime from '@/components/ui/relative-time';
import StatusChip from '@/components/ui/status-chip';
import { StatusDot } from '@/components/ui/status-dot';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { SERVICE_STATE_CHIP } from '@/features/service-dags/components/ServiceDAGState';
import { useClock } from '@/hooks/useClock';
import { useI18n } from '@/i18n/I18nProvider';
import {
  formatAbsoluteTime,
  formatElapsed,
  isUnsetTime,
} from '@/lib/dagRunTiming';
import { runStatusText } from '@/lib/status-utils';

type DAGFile = components['schemas']['DAGFile'];

/** The chip of the Runs page for the state of a service DAG. */
export function ServiceStateChip({ state }: { state: ServiceDAGState }) {
  const [status, label] = SERVICE_STATE_CHIP[state];
  return (
    <StatusChip status={status} size="xs">
      {label}
    </StatusChip>
  );
}

/** A running row shares the clock of RelativeTime. Finished rows never tick here. */
export function RunDuration({ run }: { run: DAGFile['latestDAGRun'] }) {
  const { ts } = useI18n();
  const live = run.status === Status.Running && isUnsetTime(run.finishedAt);
  const duration = useClock(live ? 1000 : null, (now) =>
    formatElapsed(run.startedAt, run.finishedAt, { live, now })
  );
  if (!duration) return null;
  return (
    <span className="shrink-0 tabular-nums">
      <span aria-hidden="true" className="mx-1 text-muted-foreground/60">
        ·
      </span>
      <span className="sr-only">{ts('Duration')} </span>
      {duration}
    </span>
  );
}

/** Service workflows keep their service state across restarts. */
export function LastRunCell({
  dag,
  serviceState,
  onOpenRun,
}: {
  dag: DAGFile;
  serviceState?: ServiceDAGState;
  onOpenRun?: (
    fileName: string,
    runId: string,
    event: React.MouseEvent
  ) => void;
}) {
  const { ts } = useI18n();
  const run = dag.latestDAGRun;
  if (serviceState) {
    return (
      <span
        data-testid="dag-last-run"
        data-service-state={serviceState}
        className="flex min-w-0 items-center text-xs"
      >
        <ServiceStateChip state={serviceState} />
      </span>
    );
  }
  const started = formatAbsoluteTime(run?.startedAt);
  if (!run || (!started && !run.dagRunId)) {
    return <span className="font-normal text-muted-foreground">-</span>;
  }
  const finished = formatAbsoluteTime(run.finishedAt);
  const status = ts(runStatusText(run.status));
  const content = (
    <span
      data-testid="dag-last-run"
      className="block min-w-0 text-xs leading-4"
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <StatusDot kind="run" status={run.status} decorative={!started} />
        <span
          aria-hidden={!!started}
          className="truncate font-medium text-foreground"
        >
          {status}
        </span>
      </span>
      {started && (
        <span className="flex items-baseline text-muted-foreground tabular-nums">
          <RelativeTime
            className="truncate"
            timestamp={run.startedAt}
            absolute=""
            compact
            ago
          />
          <RunDuration run={run} />
        </span>
      )}
    </span>
  );
  if (!onOpenRun || !run.dagRunId) return content;
  return (
    <Tooltip delayDuration={300}>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="block w-full cursor-pointer rounded-sm text-left hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          onClick={(event) => {
            event.stopPropagation();
            onOpenRun(dag.fileName, run.dagRunId, event);
          }}
        >
          <span className="sr-only">
            {ts('Open run')} · {dag.dag.name}{' '}
          </span>
          {content}
        </button>
      </TooltipTrigger>
      <TooltipContent
        side="bottom"
        sideOffset={4}
        className="max-w-xs space-y-1 tabular-nums"
      >
        <div className="font-medium">{status}</div>
        {started && (
          <div>
            {ts('Started')} · {started}
          </div>
        )}
        {finished && (
          <div>
            {ts('Finished')} · {finished}
          </div>
        )}
        <div className="text-muted-foreground [overflow-wrap:anywhere]">
          {ts('Run ID')} · <bdi className="font-mono">{run.dagRunId}</bdi>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}
