// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { AlertTriangle, ScrollText, SquareTerminal } from 'lucide-react';
import { NodeStatus } from '@/api/v1/schema';
import { Button } from '@/components/ui/button';
import { FieldSelect } from '@/components/ui/field-select';
import { useI18n } from '@/i18n/I18nProvider';
import { nodeStatusText } from '@/lib/status-utils';
import type { ApiDAGRunDetails, ApiNode } from '../contracts';
import { useWorkspaceUrl } from '../state/workspaceUrl';
import { exitCodeOf } from '../step/StepFactsLine';

/** Switch between logs of this run, including runs opened from a parent DAG. */
export function LogSources({
  run,
  step,
}: {
  run: ApiDAGRunDetails;
  step: string | null;
}) {
  const { ts } = useI18n();
  const [url, setUrl] = useWorkspaceUrl();
  const nodes = run.nodes ?? [];
  if (!nodes.length) return null;
  const current = nodes.find((n) => n.step.name === step);
  const failed = nodes.find(
    (n) => n.status === NodeStatus.Failed && n !== current
  );
  const code = current && exitCodeOf(current);
  const consoleOpen = !step && url.dock === 'console';
  const choose = (node?: ApiNode, showConsole = false) => {
    const sub = run.rootDAGRunId && run.rootDAGRunId !== run.dagRunId;
    setUrl({
      dock: showConsole ? 'console' : null,
      popout: {
        kind: node ? 'step' : 'run',
        dagRunName:
          (sub ? run.rootDAGRunName : run.name) || url.popout?.dagRunName,
        dagRunId: (sub && run.rootDAGRunId) || run.dagRunId,
        subDAGRunId: sub ? run.dagRunId : undefined,
      },
      step: node?.step.name ?? null,
      stream: node?.status === NodeStatus.Failed ? 'stderr' : null,
      sub: null,
      item: null,
      body: null,
    });
  };
  return (
    <div
      data-testid="log-sources"
      className="flex min-w-0 flex-wrap items-center gap-2 text-xs"
    >
      <Button
        type="button"
        size="xs"
        variant={consoleOpen ? 'default' : 'outline'}
        aria-pressed={consoleOpen}
        onClick={() => choose(undefined, true)}
      >
        <SquareTerminal aria-hidden="true" />
        {ts('Console')}
      </Button>
      <Button
        type="button"
        size="xs"
        variant={step || consoleOpen ? 'outline' : 'default'}
        aria-pressed={!step && !consoleOpen}
        onClick={() => choose()}
      >
        <ScrollText aria-hidden="true" />
        {ts('Scheduler log')}
      </Button>
      <FieldSelect
        aria-label={ts('Select step log')}
        className="h-7 w-auto min-w-0 max-w-full bg-card text-xs sm:max-w-80"
        value={current?.step.name ?? ''}
        onValueChange={(name) => {
          const target = nodes.find((n) => n.step.name === name);
          if (target) choose(target);
        }}
        options={[
          { value: '', label: ts('Select step log'), disabled: true },
          ...nodes.map((n) => ({
            value: n.step.name,
            label: `${n.step.name} · ${ts(nodeStatusText(n.status))}`,
          })),
        ]}
      />
      {code != null && (
        <span className="rounded bg-muted px-2 py-1 font-mono tabular-nums">
          {ts('Exit code {code}', { code })}
        </span>
      )}
      {failed && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="min-w-0 max-w-full"
          onClick={() => choose(failed)}
        >
          <AlertTriangle aria-hidden="true" />
          <span className="truncate">
            {ts('Failed at {step}', { step: failed.step.name })}
          </span>
        </Button>
      )}
    </div>
  );
}
