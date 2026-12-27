import React, { useMemo } from 'react';
import { motion } from 'framer-motion';
import { Archive, Clock3, Timer } from 'lucide-react';
import { components, Status } from '@/api/v1/schema';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import AutoRetryBadge from '@/features/dag-runs/components/common/AutoRetryBadge';
import { formatAbsoluteTime, formatElapsed } from '@/lib/dagRunTiming';
import { useI18n } from '@/i18n/I18nProvider';
import { RunStatusChip } from '@/features/dag-runs/components/common/RunStatusChip';
import { useClock } from '@/hooks/useClock';
import { I18nText } from '@/i18n/I18nText';

type DAGRunSummary = components['schemas']['DAGRunSummary'];

interface Props {
  run: DAGRunSummary;
  onClick: (event?: React.MouseEvent) => void;
  onArtifactsClick?: () => void;
}

function truncateParams(params: string | undefined, maxLen = 60): string {
  if (!params) return '';
  const clean =
    params.length > maxLen ? params.slice(0, maxLen) + '...' : params;
  return clean;
}

export function KanbanCard({
  run,
  onClick,
  onArtifactsClick,
}: Props): React.ReactElement {
  const params = useMemo(() => truncateParams(run.params), [run.params]);
  const { ts } = useI18n();
  const scheduleTime = formatAbsoluteTime(run.scheduleTime);
  const started = formatAbsoluteTime(run.startedAt);
  const queued = formatAbsoluteTime(run.queuedAt);
  const timestamp = started ?? queued;
  const live = run.status === Status.Running;
  const elapsed = useClock(live && started ? 1000 : null, (now) =>
    formatElapsed(run.startedAt, live ? null : run.finishedAt, { live, now })
  );
  const showArtifacts = run.artifactsAvailable && !!onArtifactsClick;

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) {
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onClick();
    }
  };

  return (
    <motion.div
      layoutId={JSON.stringify([run.name, run.dagRunId])}
      layout
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
    >
      <div
        className={`relative rounded-md border border-border bg-card transition-colors hover:border-foreground/40 focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring ${showArtifacts ? 'min-h-20' : ''}`}
      >
        <div
          role="button"
          tabIndex={0}
          onClick={onClick}
          onKeyDown={handleKeyDown}
          className="w-full cursor-pointer rounded-md p-2.5 text-left focus:outline-none"
        >
          <div className="flex min-w-0 items-center justify-between gap-1.5">
            <span
              className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-5 text-foreground"
              title={run.name}
            >
              {run.name}
            </span>
            <RunStatusChip
              name={run.name}
              dagRunId={run.dagRunId}
              status={run.status}
              size="xs"
            >
              {run.statusLabel}
            </RunStatusChip>
          </div>
          <div
            className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground"
            title={run.dagRunId}
          >
            <span className="sr-only">{ts('Run ID:')} </span>
            {run.dagRunId}
          </div>
          <AutoRetryBadge
            status={run.status}
            count={run.autoRetryCount}
            limit={run.autoRetryLimit}
            className="mt-1 text-[11px]"
          />
          <div className={showArtifacts ? 'mt-2 pr-9' : 'mt-2'}>
            {timestamp && (
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] tabular-nums text-muted-foreground">
                <span
                  className="inline-flex items-center gap-1"
                  title={timestamp}
                >
                  <Clock3 aria-hidden="true" className="size-3" />
                  <span className="sr-only">
                    {ts(started ? 'Started:' : 'Queued:')}{' '}
                  </span>
                  {timestamp.slice(-8)}
                </span>
                {started && elapsed && (
                  <span className="inline-flex items-center gap-1 font-medium text-foreground">
                    <Timer
                      aria-hidden="true"
                      className="size-3 text-muted-foreground"
                    />
                    <span className="sr-only">{ts('Duration:')} </span>
                    {elapsed}
                  </span>
                )}
              </div>
            )}
            {scheduleTime && (
              <div className="mt-1 text-[11px] text-muted-foreground">
                <I18nText text={'Scheduled'} /> {scheduleTime}
              </div>
            )}
            {params && (
              <div className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
                {params}
              </div>
            )}
          </div>
        </div>
        {showArtifacts && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={ts('View artifacts for {name}', { name: run.name })}
                className="absolute bottom-2 right-2 inline-flex size-7 items-center justify-center rounded-md border border-border bg-background/80 text-muted-foreground shadow-sm transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary focus:outline-none focus:ring-2 focus:ring-primary/40"
                onClick={() => onArtifactsClick?.()}
              >
                <Archive className="h-4 w-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent>
              <I18nText text={'View artifacts'} />
            </TooltipContent>
          </Tooltip>
        )}
      </div>
    </motion.div>
  );
}
