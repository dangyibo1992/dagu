// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ChevronLeft, ChevronRight, ScrollText } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import type { components } from '@/api/v1/schema';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { useRequestProject } from '@/contexts/ProjectContext';
import { useRemoteNode } from '@/contexts/RemoteNodeContext';
import { isSubDAGRun } from '@/features/dags/hooks/useStepLogQuery';
import { useClient } from '@/hooks/api';
import { useClock } from '@/hooks/useClock';
import { usePageVisible } from '@/hooks/usePageVisible';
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

const ROOT = '/dag-runs/{name}/{dagRunId}/steps/{stepName}/log';
const SUB =
  '/dag-runs/{name}/{dagRunId}/sub-dag-runs/{subDAGRunId}/steps/{stepName}/log';

// A revision invalidates one snapshot. Keeping it out of the cache key prevents
// a long-running command from accumulating a history in the browser cache.
function useProgress({ run, node }: Props, progressAttempt?: number) {
  const client = useClient();
  const remoteNode = useRemoteNode();
  const project = useRequestProject();
  const visible = usePageVisible();
  const sub = isSubDAGRun(run);
  const path = {
    name: sub ? run.rootDAGRunName : run.name,
    dagRunId: sub ? run.rootDAGRunId : run.dagRunId,
    stepName: node.step.name,
  };
  const query = { remoteNode, progress: true, progressAttempt };
  const execution = node.retryCount + '/' + node.doneCount;
  const { data, error, isValidating, mutate } = useSWR(
    [
      'step-progress',
      sub ? SUB : ROOT,
      {
        project,
        path,
        query,
        id: run.dagRunId,
        attempt: run.attemptId,
      },
    ],
    async () => {
      const result = sub
        ? await client.GET(SUB, {
            params: { path: { ...path, subDAGRunId: run.dagRunId }, query },
          })
        : await client.GET(ROOT, { params: { path, query } });
      if (result.error) throw result.error;
      return { execution, history: result.data?.progress ?? null };
    },
    { refreshInterval: 0, shouldRetryOnError: false, dedupingInterval: 0 }
  );

  // While one request is in flight, coalesce run updates into a single read of
  // the newest revision. A terminal transition can close a phase after a crash.
  const revision = [
    execution,
    node.status,
    progressAttempt ?? node.progressRevision,
  ].join('/');
  const seen = useRef({ revision, progressAttempt });
  useEffect(() => {
    // Selecting another attempt changes the SWR key and triggers its own read.
    if (seen.current.progressAttempt !== progressAttempt) {
      seen.current = { revision, progressAttempt };
      return;
    }
    if (!visible || isValidating || seen.current.revision === revision) return;
    seen.current = { revision, progressAttempt };
    void mutate();
  }, [visible, isValidating, progressAttempt, revision, mutate]);
  // A retry clears the previous snapshot immediately, even with a slow read.
  const history =
    !error && (progressAttempt || data?.execution === execution)
      ? data?.history
      : undefined;
  return { history, error, mutate };
}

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
    <li className="flex items-start gap-2 py-2">
      <span className="mt-0.5 min-w-5 shrink-0 text-right font-mono text-[11px] text-muted-foreground">
        #{phase.sequence}
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <bdi className="break-words font-medium text-foreground [overflow-wrap:anywhere]">
            {phase.name}
          </bdi>
          <span className={cn('font-medium', readableToneText(tone))}>
            {ts(label)}
          </span>
          <span
            className="ml-auto whitespace-nowrap font-mono tabular-nums text-muted-foreground"
            title={formatAbsoluteTime(phase.startedAt) ?? undefined}
          >
            {duration}
          </span>
        </div>
        {phase.message && (
          <p
            dir="auto"
            className="whitespace-pre-wrap break-words text-muted-foreground [overflow-wrap:anywhere]"
          >
            {phase.message}
          </p>
        )}
        {percent !== null && (
          <div className="flex flex-wrap items-center gap-x-2 tabular-nums">
            <div
              role="progressbar"
              aria-label={phase.name}
              aria-valuenow={current}
              aria-valuemin={0}
              aria-valuemax={total}
              className="h-1.5 min-w-12 flex-1 overflow-hidden rounded-full bg-muted"
            >
              <div
                className={cn('h-full rounded-full', toneClasses(tone).dot)}
                style={{ width: percent + '%' }}
              />
            </div>
            <span className="text-muted-foreground">
              {current}/{total}
            </span>
            <span className="font-medium">{percent}%</span>
          </div>
        )}
      </div>
    </li>
  );
});

/** Only mounted for a selected step with recorded progress. */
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
  if (!node.progressRevision) return null;
  return <Progress key={key} {...props} />;
}

function Progress(props: Props) {
  const { ts } = useI18n();
  const [selected, setSelected] = useState<number>();
  const { history, error, mutate } = useProgress(props, selected);
  if (history === null && !selected) return null;
  const latest = history?.latestAttempt;
  const earliest = history?.earliestAttempt ?? 1;
  const attempt = history?.attempt;
  const newest = history?.phases[history.phases.length - 1];

  return (
    <section
      data-testid="step-progress"
      aria-label={ts('Progress')}
      className="space-y-1.5 text-xs"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <h3 className="font-medium">{ts('Progress')}</h3>
        <span className="text-muted-foreground">
          {ts('Reported by the program')}
        </span>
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
      {error ? (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          {ts('Could not load progress.')}
          <Button type="button" size="xs" onClick={() => void mutate()}>
            {ts('Retry')}
          </Button>
        </div>
      ) : history === undefined ? (
        <p role="status">{ts('Loading...')}</p>
      ) : !history || !newest ? (
        <p className="text-muted-foreground">
          {ts('No phases reported for this attempt.')}
        </p>
      ) : (
        <>
          <span className="sr-only" role="status">
            {newest.name} {ts(statuses[newest.status]?.[0] ?? 'Unknown')}
          </span>
          <ol className="divide-y divide-border border-y border-border">
            {history.phases
              .slice()
              .reverse()
              .map((phase) => (
                <PhaseRow key={phase.sequence} {...phase} />
              ))}
          </ol>
          {history.truncated && (
            <p className="text-muted-foreground">
              {ts('Earlier phases were trimmed.')}
            </p>
          )}
        </>
      )}
    </section>
  );
}
