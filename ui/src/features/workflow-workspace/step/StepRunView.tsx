// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { useState } from 'react';
import { StepProgressPanel } from '@/features/dags/components/step-details/StepProgressPanel';
import { hasStepProgress } from '@/features/dags/lib/hasStepProgress';
import DAGPagination from '@/features/dags/components/common/DAGPagination';
import { NODE_RUNS_PER_PAGE, useNodeRuns } from '../nodes/nodeRuns';
import { useDockHidden } from '../dock/FreezeWhenHidden';
import { NodeStatus } from '@/api/v1/schema';
import { useRemoteNode } from '@/contexts/RemoteNodeContext';
import {
  ChatHistoryTab,
  hasChatHistory,
} from '@/features/dags/components/chat-history/ChatHistoryTab';
import {
  findRunNode,
  isRunActive,
} from '@/features/visual-editor/run/stepRunInfo';
import { useQuery } from '@/hooks/api';
import { whenEnabled } from '@/hooks/queryUtils';
import { useI18n } from '@/i18n/I18nProvider';
import type { ApiDAGRunDetails, ApiNode } from '../contracts';
import { useWorkspaceData } from '../data/context';
import { StepDeclared } from './StepDeclared';
import { StepFacts } from './StepFacts';
import { StepLogPane } from './StepLogPane';
import { StepManualActions } from './StepManualActions';

export interface StepRunTarget {
  /** Server step name in the selected run. */
  step: string;
  stream?: 'stdout' | 'stderr';
  /** -> ForeachBodyStepLog with { stepName: step, item } */
  foreach?: { item: string; bodyStep: string };
  /** The step belongs to this sub run of the selected root run. */
  subRun?: { dagName: string; subDAGRunId: string };
}

export interface StepRunViewProps {
  target: StepRunTarget;
  /** Only 'logs' mounts StepLog or ForeachBodyStepLog. */
  variant: 'facts' | 'logs';
  onOpenLogs?(t: StepRunTarget): void;
}

const ACTIVE_SUB_RUN_REFRESH_MS = 2000;

/**
 * The run that holds the target step, the step's node in it, and, for a sub
 * run, a way to read it again after an action on it: a finished sub run is
 * not polled.
 */
function useTargetRun(target: StepRunTarget): {
  holder: ApiDAGRunDetails | null;
  node: ApiNode | undefined;
  reread?: () => void;
} {
  const { run } = useWorkspaceData('StepRunView');
  const remoteNode = useRemoteNode();
  const subDAGRunId = target.subRun?.subDAGRunId;
  const { data, mutate } = useQuery(
    '/dag-runs/{name}/{dagRunId}/sub-dag-runs/{subDAGRunId}',
    whenEnabled(!!subDAGRunId && !!run.ref, {
      params: {
        path: {
          name: run.ref?.name ?? '',
          dagRunId: run.ref?.runId ?? '',
          subDAGRunId: subDAGRunId ?? '',
        },
        query: { remoteNode },
      },
    }),
    {
      refreshInterval: (latest) =>
        isRunActive(latest?.dagRunDetails) ? ACTIVE_SUB_RUN_REFRESH_MS : 0,
    }
  );
  if (subDAGRunId) {
    const details = data?.dagRunDetails ?? null;
    return {
      holder: details,
      node: findRunNode(details ?? undefined, target.step),
      reread: () => void mutate(),
    };
  }
  return { holder: run.details, node: run.nodeByStep.get(target.step) };
}

/** The transcript of a chat or agent step that started. */
function StepChat({
  holder,
  node,
}: {
  holder: ApiDAGRunDetails | null;
  node: ApiNode | undefined;
}) {
  const { ts } = useI18n();
  if (!holder || !node || !hasChatHistory(node)) return null;
  if (node.status === NodeStatus.NotStarted) return null;
  return (
    <section className="space-y-1" aria-label={ts('Chat')}>
      <div className="text-xs font-medium text-muted-foreground">
        {ts('Chat')}
      </div>
      <ChatHistoryTab dagRun={holder} stepName={node.step.name} />
    </section>
  );
}

/**
 * Every run fact and action of one step. 'facts' goes in the OUTPUT column
 * of the step view, as a region named '<step> run'; 'logs' goes in the dock
 * and is the only one with a log.
 */
export function StepRunView({ target, variant, onOpenLogs }: StepRunViewProps) {
  const { ts } = useI18n();
  const { holder, node, reread } = useTargetRun(target);
  return (
    <div
      role={variant === 'facts' ? 'region' : undefined}
      aria-label={
        variant === 'facts'
          ? ts('{step} run', { step: target.step })
          : undefined
      }
      data-testid="ww-step-run"
      data-step={target.step}
      data-variant={variant}
      className={variant === 'logs' ? 'h-full min-h-0' : undefined}
    >
      {variant === 'logs' ? (
        <ParentLogs target={target} holder={holder} node={node} />
      ) : (
        <div className="space-y-3">
          {/* What waits for a person comes before what the step is. */}
          <StepManualActions
            holder={holder}
            node={node}
            inSubRun={!!target.subRun}
            onChanged={reread}
          />
          <StepDeclared step={target.step} node={node} />
          <StepFacts
            target={target}
            holder={holder}
            node={node}
            onOpenLogs={onOpenLogs}
            onRunChanged={reread}
          />
          <StepChat holder={holder} node={node} />
        </div>
      )}
    </div>
  );
}

type LogProps = {
  target: StepRunTarget;
  holder: ApiDAGRunDetails;
  node: ApiNode;
};
type Source = { id: string; name: string; label: string };

function ParentLogs({
  target,
  holder,
  node,
}: {
  target: StepRunTarget;
  holder: ApiDAGRunDetails | null;
  node?: ApiNode;
}) {
  const hidden = useDockHidden();
  if (!holder || !node || target.subRun || target.foreach || hidden)
    return <StepLogPane target={target} holder={holder} node={node} />;
  const props = { target, holder, node };
  if (node.nodeRuns?.total) return <NodeLogs {...props} />;
  const children = [...(node.subRuns ?? []), ...(node.subRunsRepeated ?? [])];
  if (!children.length) return <StepLogPane {...props} />;
  return (
    <SourceLogs
      {...props}
      sources={children.map((c) => ({
        id: c.dagRunId,
        name: c.dagName ?? node.step.call ?? '',
        label: (c.dagName ?? node.step.call ?? '') + ' · ' + c.dagRunId,
      }))}
    />
  );
}

function NodeLogs(props: LogProps) {
  const [page, setPage] = useState(1);
  const { data } = useNodeRuns(props.holder, { failedOnly: false, page });
  const sources: Source[] = [];
  for (const row of data?.items ?? []) {
    const run = row.runs.find((r) => r.step === props.target.step);
    if (run?.dagRunId)
      sources.push({
        id: run.dagRunId,
        name: run.dagName ?? '',
        label: row.node,
      });
  }
  const pages = data?.pagination?.totalPages ?? 1;
  return (
    <div className="flex h-full min-h-0 flex-col">
      {pages > 1 && (
        <DAGPagination
          page={page}
          totalPages={pages}
          pageLimit={NODE_RUNS_PER_PAGE}
          pageChange={setPage}
        />
      )}
      <div className="min-h-0 flex-1">
        <SourceLogs key={page} {...props} sources={sources} />
      </div>
    </div>
  );
}

const selectClass =
  'h-6 min-w-0 max-w-[45%] rounded border border-input bg-background px-1 text-xs';
function SourceLogs({ sources, ...props }: LogProps & { sources: Source[] }) {
  const { ts } = useI18n();
  const [selection, setSelection] = useState<string>();
  const [pinned, setPinned] = useState('');
  const source =
    selection === undefined
      ? sources[0]
      : sources.find((s) => s.id === selection);
  const { holder: child } = useTargetRun({
    step: pinned,
    subRun: source
      ? { dagName: source.name, subDAGRunId: source.id }
      : undefined,
  });
  const steps =
    source && child?.dagRunId === source.id ? (child.nodes ?? []) : [];
  const automatic =
    steps.find((n) => n.status === NodeStatus.Running) ??
    steps.find((n) => n.status === NodeStatus.Failed) ??
    [...steps].reverse().find((n) => n.stdout || n.stderr);
  const current = steps.find((n) => n.step.name === pinned) ?? automatic;
  if (!sources.length) return <StepLogPane {...props} />;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 px-3 py-1">
        <select
          className={selectClass}
          aria-label={ts('Run')}
          value={source?.id ?? ''}
          onChange={(e) => {
            setSelection(e.target.value);
            setPinned('');
          }}
        >
          <option value="">
            {ts('Parent:')} {props.target.step}
          </option>
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        {source && (
          <select
            className={selectClass}
            aria-label={ts('Step')}
            value={pinned}
            onChange={(e) => setPinned(e.target.value)}
          >
            <option value="">
              {ts('Auto')} · {automatic?.step.name}
            </option>
            {steps.map((n) => (
              <option key={n.step.name} value={n.step.name}>
                {n.step.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {source && child && current && hasStepProgress(current) && (
        <div className="max-h-[35%] overflow-auto px-3">
          <StepProgressPanel run={child} node={current} />
        </div>
      )}
      <div className="min-h-0 flex-1">
        {source && child && current ? (
          <StepLogPane
            key={source.id + ':' + current.step.name}
            holder={child}
            node={current}
            target={{
              step: current.step.name,
              subRun: { dagName: child.name, subDAGRunId: source.id },
              stream: props.target.stream,
            }}
          />
        ) : (
          <StepLogPane {...props} />
        )}
      </div>
    </div>
  );
}
