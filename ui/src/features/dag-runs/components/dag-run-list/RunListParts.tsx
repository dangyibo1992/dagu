// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { SearchX } from 'lucide-react';
import type { components } from '@/api/v1/schema';
import { Checkbox } from '@/components/ui/checkbox';
import { CopyButton } from '@/components/ui/copy-button';
import { PeekLink } from '@/features/peek/PeekLink';
import { useI18n } from '@/i18n/I18nProvider';
import { cn } from '@/lib/utils';
import type { DAGRunSelectionItem } from '../../hooks/useBulkDAGRunSelection';
import AutoRetryBadge from '../common/AutoRetryBadge';
import { RunStatusChip } from '../common/RunStatusChip';
import { StepDetailsTooltip } from './StepDetailsTooltip';

type Run = components['schemas']['DAGRunSummary'];

export function EmptyRunList({ loading }: { loading: boolean }) {
  const { ts } = useI18n();
  if (loading)
    return (
      <div
        role="status"
        className="py-12 text-center text-sm text-muted-foreground"
      >
        {ts('Loading runs...')}
      </div>
    );
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border bg-card px-4 py-12 text-center">
      <SearchX className="size-5 text-muted-foreground" aria-hidden="true" />
      <h3 className="text-sm font-medium">{ts('No runs found')}</h3>
      <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
        {ts(
          'No runs in the selected time range. Adjust the date range or filters, or start a workflow from the Workflows page.'
        )}
      </p>
    </div>
  );
}

export function RunCheckbox({
  run,
  checked,
  onToggle,
}: {
  run: DAGRunSelectionItem;
  checked: boolean;
  onToggle: (run: DAGRunSelectionItem) => void;
}) {
  const { ts } = useI18n();
  const { name, dagRunId: id } = run;
  const toggle = () => onToggle({ name, dagRunId: id });
  return (
    <div
      className="flex size-8 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-muted focus-within:ring-2 focus-within:ring-ring"
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) toggle();
      }}
    >
      <Checkbox
        aria-label={ts('Select DAG run {name} {id}', { name, id })}
        checked={checked}
        onCheckedChange={toggle}
        className="pointer-events-none pointer-coarse:size-5"
      />
    </div>
  );
}

export function RunState({
  run,
  alignEnd = false,
}: {
  run: Run;
  alignEnd?: boolean;
}) {
  return (
    <StepDetailsTooltip dagRun={run}>
      <div
        className={cn(
          'flex w-fit max-w-full flex-col items-start gap-1',
          alignEnd && 'items-end text-right'
        )}
      >
        <RunStatusChip
          name={run.name}
          dagRunId={run.dagRunId}
          status={run.status}
          size="xs"
        >
          {run.statusLabel}
        </RunStatusChip>
        <AutoRetryBadge
          status={run.status}
          count={run.autoRetryCount}
          limit={run.autoRetryLimit}
          className="text-[10px]"
        />
      </div>
    </StepDetailsTooltip>
  );
}

export function RunId({
  run,
  linked = false,
}: {
  run: DAGRunSelectionItem;
  linked?: boolean;
}) {
  const { ts } = useI18n();
  const { name, dagRunId: id } = run;
  return (
    <div className="flex min-w-0 items-center gap-1 text-muted-foreground">
      {linked ? (
        <PeekLink
          peek={{ dag: name, run: id }}
          title={id}
          className="truncate font-mono text-xs text-foreground hover:underline"
          onClick={(e) => e.stopPropagation()}
        >
          {id}
        </PeekLink>
      ) : (
        <span title={id} className="truncate font-mono text-[11px]">
          {id}
        </span>
      )}
      <span
        onClick={(e) => e.stopPropagation()}
        className="flex shrink-0 pointer-fine:-my-1 pointer-fine:opacity-0 pointer-fine:group-hover/run:opacity-100 pointer-fine:focus-within:opacity-100"
      >
        <CopyButton label={ts('Copy run ID')} text={id} size="sm" />
      </span>
    </div>
  );
}
