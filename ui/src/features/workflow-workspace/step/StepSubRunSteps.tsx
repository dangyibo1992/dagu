// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { NodeStatus, type components } from '@/api/v1/schema';
import { StatusDot } from '@/components/ui/status-dot';
import { useRemoteNode } from '@/contexts/RemoteNodeContext';
import { useStepProgress } from '@/features/dags/hooks/useStepProgress';
import { isRunActive } from '@/features/visual-editor/run/stepRunInfo';
import { useQuery } from '@/hooks/api';
import { whenEnabled } from '@/hooks/queryUtils';
import { useClock } from '@/hooks/useClock';
import { useI18n } from '@/i18n/I18nProvider';
import { formatElapsed } from '@/lib/dagRunTiming';
import { isActiveNodeStatus, nodeStatusText } from '@/lib/status-utils';
import {
  statusMarkText,
  statusTone,
  type StatusTone,
} from '@/lib/statusPalette';
import { cn } from '@/lib/utils';
import type { ApiDAGRunDetails, ApiNode } from '../contracts';
import { nodesByStep } from '../data/runFacts';

type Phase = components['schemas']['StepPhase'];

/** Only the expanded child fetches details. Share the query with the Console. */
export function useExpandedSubRun(holder: ApiDAGRunDetails, id?: string) {
  const remoteNode = useRemoteNode();
  const name = holder.rootDAGRunName || holder.name;
  const dagRunId = holder.rootDAGRunId || holder.dagRunId;
  const { data, error, mutate } = useQuery(
    '/dag-runs/{name}/{dagRunId}/sub-dag-runs/{subDAGRunId}',
    whenEnabled(!!id, {
      params: {
        path: { name, dagRunId, subDAGRunId: id ?? '' },
        query: { remoteNode },
      },
    }),
    {
      keepPreviousData: false,
      refreshInterval: (latest) =>
        isRunActive(latest?.dagRunDetails) ? 2000 : 0,
    }
  );
  const run = data?.dagRunDetails;
  // Never ask the root step-log endpoint for a child's progress, including
  // when a server leaves the root fields off its child response.
  const matches =
    run &&
    run.dagRunId === id &&
    (!run.rootDAGRunId || run.rootDAGRunId === dagRunId) &&
    (!run.rootDAGRunName || run.rootDAGRunName === name);
  return {
    run:
      matches && !error
        ? { ...run, rootDAGRunName: name, rootDAGRunId: dagRunId }
        : undefined,
    failed: !!error || (!!run && !matches),
    retry: () => void mutate(),
  };
}

const phaseStatuses: Record<Phase['status'], [string, StatusTone]> = {
  running: ['Running', 'running'],
  success: ['Succeeded', 'success'],
  skipped: ['Skipped', 'neutral'],
  failed: ['Failed', 'error'],
  interrupted: ['Interrupted', 'warning'],
  canceled: ['Canceled', 'aborted'],
};

function PhaseLine({ phase, duplicate }: { phase: Phase; duplicate: boolean }) {
  const { ts } = useI18n();
  const [label, tone] = phaseStatuses[phase.status] ?? ['Unknown', 'neutral'];
  const { current, total } = phase;
  const percent =
    current !== undefined && total !== undefined && total > 0
      ? Math.round((100 * current) / total)
      : null;
  const name = duplicate ? `${phase.name} #${phase.sequence}` : phase.name;
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 py-1 text-xs tabular-nums">
      <bdi className="max-w-[45%] truncate" title={name}>
        {name}
      </bdi>
      {percent !== null && (
        <>
          <span
            role="progressbar"
            aria-label={name}
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={current}
            className="h-1 min-w-8 flex-1 overflow-hidden rounded-full bg-border"
          >
            <span
              className={cn(
                'block h-full rounded-full bg-current',
                statusMarkText(tone)
              )}
              style={{ width: Math.min(percent, 100) + '%' }}
            />
          </span>
          <span>
            {current}/{total}
          </span>
          <span className="text-foreground">{percent}%</span>
        </>
      )}
      <span
        className={cn(
          'ml-auto',
          statusMarkText(tone),
          percent !== null && phase.status === 'running' && 'sr-only'
        )}
      >
        {ts(label)}
      </span>
    </li>
  );
}

function StepPhases({ run, node }: { run: ApiDAGRunDetails; node: ApiNode }) {
  const { ts } = useI18n();
  const [all, setAll] = useState(false);
  const { history, error, mutate } = useStepProgress(
    { run, stepName: node.step.name, revision: node.progressRevision },
    node
  );
  if (error)
    return (
      <div>
        {ts('Could not load progress.')}{' '}
        <button
          type="button"
          className="underline"
          onClick={() => void mutate()}
        >
          {ts('Retry')}
        </button>
      </div>
    );
  if (!history?.phases.length)
    return (
      <p>
        {history === undefined
          ? ts('Loading...')
          : ts('No phases reported for this attempt.')}
      </p>
    );
  const { phases } = history;
  const ordered = [
    ...phases.filter((p) => p.status === 'running'),
    ...phases.filter((p) => p.status === 'failed').reverse(),
    ...phases
      .filter((p) => p.status !== 'running' && p.status !== 'failed')
      .reverse(),
  ];
  const names = new Set<string>();
  const duplicates = new Set<string>();
  for (const phase of phases) {
    if (names.has(phase.name)) duplicates.add(phase.name);
    names.add(phase.name);
  }
  return (
    <div className="col-span-full ml-6 pl-1">
      <ul>
        {(all ? ordered : ordered.slice(0, 4)).map((phase) => (
          <PhaseLine
            key={phase.sequence}
            phase={phase}
            duplicate={duplicates.has(phase.name)}
          />
        ))}
      </ul>
      {!all && ordered.length > 4 && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="underline"
        >
          {ts('Show more')} (+{ordered.length - 4})
        </button>
      )}
      {history.truncated && <p>{ts('Some phases were omitted.')}</p>}
      {history.gap && (
        <p>
          {ts(
            'Some progress reports were missed. This gap does not indicate a step failure.'
          )}
        </p>
      )}
    </div>
  );
}

function Elapsed({ node }: { node: ApiNode }) {
  const live = isActiveNodeStatus(node.status);
  const elapsed = useClock(live ? 1000 : null, (now) =>
    formatElapsed(node.startedAt, node.finishedAt, { live, now })
  );
  return elapsed ? (
    <span className="justify-self-end whitespace-nowrap font-mono tabular-nums">
      {elapsed}
    </span>
  ) : null;
}

/** Renders every step in the run definition, even when it has no log or progress. */
export function StepSubRunSteps({
  result,
  onOpen,
}: {
  result: ReturnType<typeof useExpandedSubRun>;
  onOpen: (step: string, newTab: boolean) => void;
}) {
  const { ts } = useI18n();
  const [chosen, setChosen] = useState<string | null>();
  const { run, failed, retry } = result;
  if (failed)
    return (
      <div role="alert" className="col-span-full px-2">
        {ts('Error')}{' '}
        <button type="button" className="underline" onClick={retry}>
          {ts('Retry')}
        </button>
      </div>
    );
  if (!run) return <p className="col-span-full px-2">{ts('Loading...')}</p>;
  const nodes = [...nodesByStep(run).values()];
  if (!nodes.length)
    return <p className="col-span-full px-2">{ts('No steps')}</p>;
  // A single subscriber per child, even in a workflow with many parallel steps.
  const reported = nodes.filter((n) => n.progressRevision);
  const current =
    chosen === undefined
      ? (
          reported.find((n) => isActiveNodeStatus(n.status)) ??
          reported.find((n) => n.status === NodeStatus.Failed) ??
          reported[0]
        )?.step.name
      : chosen;
  // Share the right edges of durations and statuses across runs and steps.
  return (
    <ul
      aria-label={ts('Steps')}
      className="col-span-full ml-3 grid min-w-0 grid-cols-subgrid border-l border-border pl-2"
    >
      {nodes.map((node) => {
        const name = node.step.name;
        const expanded = !!node.progressRevision && name === current;
        const Icon = expanded ? ChevronDown : ChevronRight;
        return (
          <li key={name} className="col-span-full grid grid-cols-subgrid">
            <div
              className={cn(
                'relative col-span-full grid grid-cols-subgrid items-center rounded-sm hover:bg-muted',
                expanded && 'bg-muted/50'
              )}
            >
              {node.progressRevision && (
                <button
                  type="button"
                  className="absolute left-0 p-1.5 hover:text-foreground"
                  aria-expanded={expanded}
                  aria-label={ts('Progress') + ' · ' + name}
                  onClick={() => setChosen(expanded ? null : name)}
                >
                  <Icon aria-hidden className="size-3" />
                </button>
              )}
              <button
                type="button"
                className="col-span-full ml-6 grid min-w-0 grid-cols-subgrid items-center rounded-sm py-1.5 text-left hover:underline focus-visible:ring-1 focus-visible:ring-ring"
                onClick={(e) => onOpen(name, e.ctrlKey || e.metaKey)}
                title={ts('Open step') + ' · ' + name}
              >
                <bdi className="min-w-0 truncate font-medium text-foreground">
                  {name}
                </bdi>
                <Elapsed node={node} />
                <span
                  className={cn(
                    'col-start-3 inline-flex items-center justify-self-end gap-1 whitespace-nowrap',
                    statusMarkText(statusTone(node.status))
                  )}
                >
                  <StatusDot kind="step" status={node.status} decorative />
                  {ts(nodeStatusText(node.status))}
                </span>
              </button>
            </div>
            {expanded && <StepPhases run={run} node={node} />}
          </li>
        );
      })}
    </ul>
  );
}
