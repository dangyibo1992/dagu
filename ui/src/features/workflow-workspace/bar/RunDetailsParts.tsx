// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ChevronDown, ChevronRight, FlaskConical, Logs } from 'lucide-react';
import {
  useId,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { NodeStatus } from '@/api/v1/schema';
import { Button } from '@/components/ui/button';
import {
  PreconditionErrors,
  RunNodeProgress,
  RunStatusMessage,
  RuntimeConditions,
} from '@/features/dags/components/common/RunSummaryBlocks';
import {
  isEphemeralRun,
  outputsFromRunId,
  reusedTimeMs,
} from '@/features/visual-editor/run/inputProvenance';
import { useRunLinks } from '@/features/visual-editor/references/RunLinks';
import { useI18n } from '@/i18n/I18nProvider';
import dayjs from '@/lib/dayjs';
import { formatStepSpan } from '@/lib/formatStepSpan';
import { runDisplayStatus } from '@/lib/runDisplayStatus';
import { shortRunId } from '@/lib/shortRunId';
import { recoveryAdvice } from '@/features/dags/lib/runSafety';
import { nodeStatusText } from '@/lib/status-utils';
import { toneClasses } from '@/lib/statusPalette';
import { cn, FOCUS_RING } from '@/lib/utils';
import type { ApiDAGRunDetails, ApiNode } from '../contracts';
import { TEST_RUN_TTL_MINUTES, testRunExpiry } from '../data/testRun';
import { useIsServiceDag } from '../data/useServiceDag';
import { InputsUsed, useInputsUsed } from '../step/InputsUsed';

// The pieces of the run details popover. Each one shows only when it applies
// and can be used alone; RunDetailsPopover puts them in order.

/** One labelled row of the definition list: a muted label and its value. */
export function DetailRow({
  label,
  testId,
  children,
}: {
  label: string;
  testId?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <dl
      data-testid={testId}
      className="m-0 grid min-w-0 grid-cols-[4.5rem_minmax(0,1fr)] gap-x-2 text-xs [overflow-wrap:anywhere]"
    >
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="m-0 min-w-0 space-y-1">{children}</dd>
    </dl>
  );
}

/** A chevron button that folds a block, closed by default. */
export function Disclosure({
  label,
  testId,
  children,
}: {
  label: string;
  testId: string;
  children: ReactNode;
}): ReactElement {
  const id = useId();
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <div className="min-w-0 text-xs">
      <button
        type="button"
        data-testid={`${testId}-toggle`}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        className={cn(
          'inline-flex items-center gap-1 rounded-sm font-medium text-muted-foreground hover:text-foreground',
          FOCUS_RING
        )}
        onClick={() => setOpen((value) => !value)}
      >
        <Chevron aria-hidden="true" className="size-3.5 shrink-0" />
        {label}
      </button>
      {open && (
        <div id={id} data-testid={testId} className="mt-1 min-w-0">
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * The status text, the status message of the run and, when the run failed,
 * its error. The Show log button opens the Log tab of the dock.
 */
export function RunStatusSection({
  details,
  onShowLog,
}: {
  details: ApiDAGRunDetails;
  onShowLog: () => void;
}): ReactElement {
  const { ts } = useI18n();
  const service = useIsServiceDag();
  const display = runDisplayStatus(details, { service });
  const advice = recoveryAdvice(details);
  const colours = toneClasses(display.tone);
  return (
    <DetailRow label={ts('Status')} testId="ww-run-details-status">
      <div className="flex min-w-0 items-center gap-1.5">
        <span
          aria-hidden="true"
          className={cn('size-2 shrink-0 rounded-full', colours.dot)}
        />
        <span className={cn('font-medium', colours.text)}>
          {ts(display.text)}
        </span>
        <Button
          type="button"
          variant="link"
          size="xs"
          className="ml-auto h-auto shrink-0 p-0"
          data-testid="ww-run-details-log"
          onClick={onShowLog}
        >
          {ts('Show log')}
        </Button>
      </div>
      <RunStatusMessage status={details.status} />
      {advice && (
        <p
          data-testid="ww-recovery-advice"
          className="mt-1.5 rounded border bg-muted/40 px-2 py-1.5 text-xs text-muted-foreground"
        >
          {ts(advice)}
        </p>
      )}
      {details.error && (
        <p
          data-testid="ww-run-details-error"
          className="m-0 whitespace-pre-wrap break-words font-mono text-destructive"
        >
          {details.error}
        </p>
      )}
    </DetailRow>
  );
}

/** The steps that succeeded, as a thin bar, while the run is active. */
export function RunProgressSection({
  details,
}: {
  details: ApiDAGRunDetails;
}): ReactElement | null {
  const { ts } = useI18n();
  const nodes = details.nodes ?? [];
  if (nodes.length === 0) return null;
  const done = nodes.filter((n) => n.status === NodeStatus.Success).length;
  return (
    <DetailRow label={ts('Progress')} testId="ww-run-details-progress">
      <div
        role="progressbar"
        aria-label={ts('Run progress')}
        aria-valuemin={0}
        aria-valuemax={nodes.length}
        aria-valuenow={done}
        aria-valuetext={ts('{done} of {total} succeeded', {
          done,
          total: nodes.length,
        })}
        className="flex items-center gap-2"
      >
        <RunNodeProgress nodes={nodes} />
      </div>
    </DetailRow>
  );
}

const STATUS_ORDER = [
  NodeStatus.Failed,
  NodeStatus.Rejected,
  NodeStatus.Aborted,
  NodeStatus.PartialSuccess,
  NodeStatus.Retrying,
  NodeStatus.Waiting,
  NodeStatus.Running,
  NodeStatus.Success,
  NodeStatus.Skipped,
  NodeStatus.NotStarted,
];

/** Group the recorded steps without inferring an overall run result. */
export function RunVitals({
  details,
  onStep,
}: {
  details: ApiDAGRunDetails;
  onStep: (name: string) => void;
}) {
  const { ts } = useI18n();
  const [selected, setSelected] = useState<NodeStatus | null>(null);
  const [limit, setLimit] = useState(4);
  const groups = useMemo(() => {
    const byStatus = new Map<NodeStatus, ApiNode[]>();
    for (const node of details.nodes ?? []) {
      const group = byStatus.get(node.status);
      if (group) group.push(node);
      else byStatus.set(node.status, [node]);
    }
    return [...byStatus].sort(
      ([a], [b]) => STATUS_ORDER.indexOf(a) - STATUS_ORDER.indexOf(b)
    );
  }, [details.nodes]);
  if (!groups.length) return null;
  const active = groups.find(([status]) => status === selected);
  const total = details.nodes?.length ?? 0;
  const count = active ? active[1].length : total;
  const rows: ApiNode[] = [];
  for (const [, nodes] of active ? [active] : groups) {
    for (const node of nodes) {
      if (rows.length >= limit) break;
      rows.push(node);
    }
  }
  const label = ts('Step statuses');
  return (
    <section
      data-testid="ww-run-vitals"
      aria-label={label}
      className="min-w-0 space-y-2 rounded-lg border border-border bg-muted/20 p-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground tabular-nums">
          {count} / {total}
        </span>
      </div>
      <div className="flex flex-wrap gap-1">
        {groups.map(([status, nodes]) => (
          <button
            key={status}
            type="button"
            data-testid={`ww-run-vitals-filter-${status}`}
            aria-pressed={active?.[0] === status}
            onClick={() => {
              setSelected(status === selected ? null : status);
              setLimit(4);
            }}
            className={cn(
              'flex min-h-7 max-w-full items-center gap-1.5 rounded-md border bg-background px-2 text-left text-xs hover:bg-muted aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background',
              FOCUS_RING
            )}
          >
            {ts(nodeStatusText(status))}{' '}
            <span className="font-semibold tabular-nums">{nodes.length}</span>
          </button>
        ))}
      </div>
      <div className="max-h-48 divide-y divide-border overflow-y-auto">
        {rows.map(({ step, status, startedAt, finishedAt }) => {
          const duration =
            status === NodeStatus.Skipped || status === NodeStatus.NotStarted
              ? null
              : formatStepSpan(startedAt, finishedAt, {
                  belowSecond: ts('<1s'),
                });
          const action = ts('Open step log for {step}', { step: step.name });
          const state = ts(nodeStatusText(status));
          return (
            <button
              type="button"
              key={step.name}
              data-testid="ww-run-vitals-step"
              title={action}
              aria-label={[action, state, duration].filter(Boolean).join(', ')}
              onClick={() => onStep(step.name)}
              className="flex min-h-8 w-full items-center gap-2 rounded-sm px-1 py-1 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <span className="min-w-0 flex-1 truncate font-mono">
                {step.name}
              </span>
              <span className="max-w-[42%] text-right text-muted-foreground [overflow-wrap:anywhere]">
                {state}
              </span>
              {duration && <span className="tabular-nums">{duration}</span>}
              <Logs
                aria-hidden
                className="size-3.5 shrink-0 text-muted-foreground"
              />
            </button>
          );
        })}
        {count > limit && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="w-full"
            onClick={() => setLimit(limit + 20)}
          >
            {ts('Show more steps ({count} remaining)', {
              count: count - limit,
            })}
          </Button>
        )}
      </div>
    </section>
  );
}

/** The note of a test run: the server drops it a short time after its end. */
export function TestRunNote({
  details,
}: {
  details: ApiDAGRunDetails;
}): ReactElement | null {
  const { ts } = useI18n();
  if (!isEphemeralRun(details)) return null;
  const expiry = testRunExpiry(details);
  const text =
    expiry === null
      ? ts(
          'Test run, not kept: it disappears {minutes} minutes after it ends',
          {
            minutes: TEST_RUN_TTL_MINUTES,
          }
        )
      : ts('Test run, not kept: it disappears at {time}', {
          time: dayjs(expiry).format('HH:mm:ss'),
        });
  return (
    <p
      data-testid="ww-run-details-test"
      className="m-0 flex items-start gap-1.5 text-xs text-muted-foreground"
    >
      <FlaskConical aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      {text}
    </p>
  );
}

/**
 * What the run took from other runs: the time that its reused steps took,
 * the run that fed its inputs with a link, and the inputs used, folded.
 */
export function ReusedSection({
  details,
  onShowRun,
}: {
  details: ApiDAGRunDetails;
  /** Selects a run: the run that fed the inputs. */
  onShowRun: (runId: string) => void;
}): ReactElement | null {
  const { ts } = useI18n();
  const links = useRunLinks();
  const records = useInputsUsed(details);
  const reusedMs = useMemo(() => reusedTimeMs(details), [details]);
  const labelled = outputsFromRunId(details.labels);
  if (reusedMs === null && labelled === null && records.length === 0) {
    return null;
  }
  const reusedText =
    reusedMs === null
      ? ''
      : (formatStepSpan(
          new Date(0).toISOString(),
          new Date(reusedMs).toISOString(),
          { belowSecond: ts('<1s'), wholeSecond: true }
        ) ?? '');
  // The server stores labels in lower case, but run IDs are case sensitive:
  // the history or the record of the reused inputs gives the real ID.
  const inputsFrom =
    labelled === null
      ? null
      : (links?.resolve(labelled) ??
        details.reusedInputs?.find(
          (input) => input.runId.toLowerCase() === labelled.toLowerCase()
        )?.runId ??
        labelled);
  return (
    <DetailRow label={ts('Reused')} testId="ww-run-details-reused">
      {reusedMs !== null && (
        <p
          data-testid="ww-run-reused-time"
          className="m-0"
          title={ts(
            'Time that the reused steps took in their source runs. It is not part of the duration of this run.'
          )}
        >
          {ts('Reused time: {time}', { time: reusedText })}
        </p>
      )}
      {inputsFrom && (
        <div
          data-testid="ww-run-inputs-from"
          className="flex min-w-0 items-center gap-1.5"
        >
          <span className="min-w-0 truncate font-mono" title={inputsFrom}>
            {ts('Inputs from run {id}', { id: shortRunId(inputsFrom) })}
          </span>
          <Button
            type="button"
            variant="link"
            size="xs"
            className="h-auto shrink-0 p-0"
            onClick={() => onShowRun(inputsFrom)}
          >
            {ts('Show run')}
          </Button>
        </div>
      )}
      {records.length > 0 && (
        <Disclosure
          label={ts('Inputs used ({count})', { count: records.length })}
          testId="ww-run-details-inputs"
        >
          <InputsUsed details={details} heading={false} />
        </Disclosure>
      )}
    </DetailRow>
  );
}

/** The runtime conditions that are not true and the unmet preconditions. */
export function ConditionsSection({
  details,
}: {
  details: ApiDAGRunDetails;
}): ReactElement {
  return (
    <div className="min-w-0 space-y-2 text-xs empty:hidden">
      <RuntimeConditions conditions={details.conditions} />
      <PreconditionErrors preconditions={details.preconditions} />
    </div>
  );
}

/** The parameters of the run, folded. */
export function ParamsSection({
  details,
}: {
  details: ApiDAGRunDetails;
}): ReactElement | null {
  const { ts } = useI18n();
  if (!details.params) return null;
  return (
    <Disclosure label={ts('Parameters')} testId="ww-run-details-params">
      <div
        data-testid="ww-run-params"
        className="max-h-[120px] overflow-y-auto whitespace-pre-wrap break-all rounded-md border bg-accent px-3 py-1.5 font-mono text-xs text-foreground"
      >
        {details.params}
      </div>
    </Disclosure>
  );
}
