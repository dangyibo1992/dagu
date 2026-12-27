// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ChevronLeft, ChevronRight, ScrollText } from 'lucide-react';
import { memo, useState, type ReactNode } from 'react';
import { hasStepProgress } from '@/features/dags/lib/hasStepProgress';
import { NodeStatus, type components } from '@/api/v1/schema';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { useRequestProject } from '@/contexts/ProjectContext';
import { useRemoteNode } from '@/contexts/RemoteNodeContext';
import { useStepProgress } from '@/features/dags/hooks/useStepProgress';
import { useClock } from '@/hooks/useClock';
import { useI18n } from '@/i18n/I18nProvider';
import { formatAbsoluteTime, formatElapsed } from '@/lib/dagRunTiming';
import {
  readableToneText,
  toneClasses,
  type StatusTone,
} from '@/lib/statusPalette';
import { cn } from '@/lib/utils';

type Phase = components['schemas']['StepPhase'];
type Props = {
  run: components['schemas']['DAGRunDetails'];
  node: components['schemas']['Node'];
  onViewLog?: () => void;
};

const statuses: Record<Phase['status'], [string, StatusTone]> = {
  running: ['Running', 'running'],
  success: ['Succeeded', 'success'],
  failed: ['Failed', 'error'],
  skipped: ['Skipped', 'neutral'],
  canceled: ['Canceled', 'aborted'],
  interrupted: ['Interrupted', 'warning'],
};

const PhaseRow = memo(function PhaseRow(phase: Phase) {
  const { ts } = useI18n();
  const [label, tone] = statuses[phase.status] ?? ['Unknown', 'neutral'];
  const live = phase.status === 'running';
  const duration = useClock(live ? 1000 : null, (now) =>
    formatElapsed(phase.startedAt, phase.finishedAt, { live, now })
  );
  const { current, total } = phase;
  const percent =
    current !== undefined && total && total > 0
      ? Math.round((current / total) * 100)
      : null;
  return (
    <li
      className={cn(
        'flex items-start gap-2 px-2.5 py-2.5',
        phase.status === 'failed' && 'bg-muted/50'
      )}
    >
      <span className="mt-0.5 min-w-5 shrink-0 text-right font-mono text-[11px] text-muted-foreground">
        #{phase.sequence}
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <bdi className="min-w-0 break-words text-[13px] font-medium text-foreground [overflow-wrap:anywhere]">
            {phase.name}
          </bdi>
          {phase.id && (
            <bdi className="min-w-0 rounded border border-border px-1 font-mono text-[11px] text-muted-foreground [overflow-wrap:anywhere]">
              {phase.id}
            </bdi>
          )}
          <span
            className={cn(
              'ml-auto inline-flex items-center gap-1.5 font-medium',
              readableToneText(tone)
            )}
          >
            <span
              aria-hidden="true"
              className={cn('size-1.5 rounded-full', toneClasses(tone).dot)}
            />
            {ts(label)}
          </span>
          <span
            className="min-w-10 whitespace-nowrap text-right font-mono tabular-nums text-muted-foreground"
            title={formatAbsoluteTime(phase.startedAt) ?? undefined}
          >
            {duration}
          </span>
        </div>
        {phase.message && (
          <p
            dir="auto"
            className={cn(
              'whitespace-pre-wrap break-words leading-5 [overflow-wrap:anywhere]',
              phase.status === 'failed'
                ? 'text-foreground'
                : 'text-muted-foreground'
            )}
          >
            {phase.message}
          </p>
        )}
        {percent !== null && (
          <div className="flex flex-wrap items-center gap-x-2 pt-0.5 tabular-nums">
            <div
              role="progressbar"
              aria-label={
                phase.id
                  ? `${phase.name} (${phase.id}) #${phase.sequence}`
                  : phase.name
              }
              aria-valuenow={current}
              aria-valuemin={0}
              aria-valuemax={total}
              className="h-1 min-w-12 flex-1 overflow-hidden rounded-full bg-border"
            >
              <div
                className={cn(
                  'h-full rounded-full',
                  phase.status === 'failed'
                    ? toneClasses(tone).dot
                    : live
                      ? 'bg-foreground'
                      : 'bg-muted-foreground/60'
                )}
                style={{ width: percent + '%' }}
              />
            </div>
            <span className="min-w-10 text-right text-muted-foreground">
              {current}/{total}
            </span>
            <span className="min-w-9 text-right font-medium">{percent}%</span>
          </div>
        )}
      </div>
    </li>
  );
});

function PhaseList({ phases }: { phases: Phase[] }) {
  const { ts } = useI18n();
  const [filter, setFilter] = useState<Phase['status'] | null>(null);
  const parallel = phases.some((phase) => phase.id);
  const running: Phase[] = [];
  const failed: Phase[] = [];
  const finished: Phase[] = [];
  const counts = new Map<Phase['status'], number>();
  for (const phase of phases) {
    if (phase.status === 'running') running.push(phase);
    else if (parallel && phase.status === 'failed') failed.push(phase);
    else finished.push(phase);
    counts.set(phase.status, (counts.get(phase.status) ?? 0) + 1);
  }
  const newest = phases[phases.length - 1];
  if (!newest) return null;
  // Never leave the list empty when the last running phase completes.
  if (filter && !counts.has(filter)) setFilter(null);
  const rows = [...running, ...failed.reverse(), ...finished.reverse()];
  return (
    <>
      {parallel ? (
        <div
          role="group"
          aria-live="polite"
          aria-atomic="true"
          aria-label={ts('Filter phases by status')}
          className="flex flex-wrap items-center gap-1 tabular-nums"
        >
          <Button
            type="button"
            variant={filter === null ? 'default' : 'ghost'}
            size="xs"
            aria-pressed={filter === null}
            onClick={() => setFilter(null)}
          >
            {ts('All')} {phases.length}
          </Button>
          {Object.entries(statuses).map(([status, [label, tone]]) => {
            const value = status as Phase['status'];
            const count = counts.get(value);
            return count ? (
              <Button
                key={status}
                type="button"
                size="xs"
                variant={filter === value ? 'default' : 'ghost'}
                aria-pressed={filter === value}
                onClick={() => setFilter(filter === value ? null : value)}
              >
                <span
                  aria-hidden="true"
                  className={cn('size-1.5 rounded-full', toneClasses(tone).dot)}
                />
                {ts(label)} {count}
              </Button>
            ) : null;
          })}
        </div>
      ) : (
        <span className="sr-only" role="status">
          {newest.name} {ts(statuses[newest.status]?.[0] ?? 'Unknown')}
        </span>
      )}
      <ol className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
        {rows
          .filter((phase) => !filter || phase.status === filter)
          .map((phase) => (
            <PhaseRow key={phase.sequence} {...phase} />
          ))}
      </ol>
    </>
  );
}

function ProgressFrame(props: Props & { children?: ReactNode }) {
  const { ts } = useI18n();
  const worker = props.run.workerId !== 'local' && props.run.workerId;
  return (
    <section
      data-testid="step-progress"
      aria-label={ts('Progress')}
      className="space-y-2 text-xs"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <h3 className="text-sm font-semibold">{ts('Progress')}</h3>
        {worker ? (
          <bdi className="min-w-0 break-all rounded border px-1 font-mono text-muted-foreground">
            {worker}
          </bdi>
        ) : (
          <span className="text-muted-foreground">
            {ts('Reported by the program')}
          </span>
        )}
        {props.onViewLog && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="ml-auto"
            onClick={props.onViewLog}
          >
            <ScrollText aria-hidden="true" />
            {ts('View log')}
          </Button>
        )}
      </div>
      {props.children ?? (
        <p className="rounded-md border bg-muted/30 px-2 py-1.5 text-muted-foreground">
          {worker && !props.run.stepProgressSupported
            ? ts(
                'This worker has not advertised progress support. Older workers cannot send phase reports.'
              )
            : ts('No progress reported yet.')}
        </p>
      )}
    </section>
  );
}

function LastReport({
  reportedAt,
  live,
}: {
  reportedAt: string;
  live: boolean;
}) {
  const { ts } = useI18n();
  const time = formatAbsoluteTime(reportedAt);
  const elapsed = useClock(live && time ? 1000 : null, (now) =>
    live ? formatElapsed(reportedAt, undefined, { live, now }) : null
  );
  if (!time) return null;
  return (
    <p className="flex flex-wrap gap-x-1.5 text-muted-foreground tabular-nums">
      {ts('Last progress report')}
      <time dateTime={reportedAt} data-testid="step-last-report">
        {time}
      </time>
      {elapsed && <span>{ts('{elapsed} ago', { elapsed })}</span>}
    </p>
  );
}

/** A step with no saved phases can explain the absence without reading any logs. */
export function StepProgressPanel(props: Props) {
  const { run, node } = props;
  // A choice of an older attempt belongs to one step in one run.
  const key = JSON.stringify([
    useRequestProject(),
    useRemoteNode(),
    run.name,
    run.dagRunId,
    run.attemptId,
    node.step.name,
  ]);
  if (!hasStepProgress(node)) return null;
  if (!node.progressRevision) return <ProgressFrame {...props} />;
  return <Progress key={key} {...props} />;
}

function Progress(props: Props) {
  const { ts } = useI18n();
  const [selected, setSelected] = useState<number>();
  const { history, error, mutate } = useStepProgress(
    {
      run: props.run,
      stepName: props.node.step.name,
      revision: props.node.progressRevision,
    },
    props.node,
    selected
  );
  if (history === null && !selected)
    return props.node.progressEnabled ? <ProgressFrame {...props} /> : null;
  const latest = history?.latestAttempt;
  const earliest = history?.earliestAttempt ?? 1;
  const attempt = history?.attempt;

  return (
    <ProgressFrame {...props}>
      {latest && latest > 1 && attempt && (
        <div className="flex flex-wrap items-center gap-1">
          <IconButton
            label={ts('Previous attempt')}
            size="sm"
            icon={ChevronLeft}
            disabled={attempt <= earliest}
            onClick={() => setSelected(attempt - 1)}
          />
          <span className="tabular-nums">
            {ts('Attempt {attempt} of {latest}', { attempt, latest })}
          </span>
          <IconButton
            label={ts('Next attempt')}
            size="sm"
            icon={ChevronRight}
            disabled={attempt >= latest}
            onClick={() =>
              setSelected(attempt + 1 === latest ? undefined : attempt + 1)
            }
          />
        </div>
      )}
      {earliest > 1 && (
        <p className="text-muted-foreground">
          {ts('Earlier attempts were trimmed.')}
        </p>
      )}
      {selected && (
        <Button
          type="button"
          size="xs"
          variant="link"
          onClick={() => setSelected(undefined)}
        >
          {ts('Latest attempt')}
        </Button>
      )}
      {history?.reportedAt && (
        <LastReport
          reportedAt={history.reportedAt}
          live={attempt === latest && props.node.status === NodeStatus.Running}
        />
      )}
      {history?.gap && (
        <p className="rounded-md border bg-muted/30 px-2 py-1.5">
          {ts(
            'Some progress reports were missed. This gap does not indicate a step failure.'
          )}
        </p>
      )}
      {error ? (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          {ts('Could not load progress.')}
          <Button type="button" size="xs" onClick={() => void mutate()}>
            {ts('Retry')}
          </Button>
        </div>
      ) : history === undefined ? (
        <p role="status">{ts('Loading...')}</p>
      ) : !history?.phases.length ? (
        <p className="text-muted-foreground">
          {ts('No phases reported for this attempt.')}
        </p>
      ) : (
        <>
          <PhaseList key={attempt} phases={history.phases} />
          {history.truncated && (
            <p className="text-muted-foreground">
              {ts('Some phases were omitted.')}
            </p>
          )}
        </>
      )}
    </ProgressFrame>
  );
}
