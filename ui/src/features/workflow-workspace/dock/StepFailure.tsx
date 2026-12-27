// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { AlertTriangle, Ban, PanelRightOpen, ScrollText } from 'lucide-react';
import { NodeStatus } from '@/api/v1/schema';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/I18nProvider';
import { RetryCount } from '@/components/ui/retry-count';
import { nodeStatusText } from '@/lib/status-utils';
import { statusClasses } from '@/lib/statusPalette';
import {
  FailureDescription,
  isStepFailure,
  stepFailureReason,
} from '../step/FailureDescription';
import { exitCodeOf } from '../step/StepFactsLine';
import { cn } from '@/lib/utils';
import { useWorkspaceRun } from '../data';
import { useWorkspaceUrl } from '../state/workspaceUrl';
import type { StepRunTarget } from '../step/StepRunView';
import { useDockCommands } from './DockContext';

export { stepFailureReason };

/** Show the recorded outcome next to its logs, even without a reason. */
export function StepFailureBanner({
  step,
  stream,
  className,
}: {
  step: string;
  /** The stream that the log below shows: no way to stderr from stderr. */
  stream?: StepRunTarget['stream'];
  className?: string;
}) {
  const { ts } = useI18n();
  const run = useWorkspaceRun();
  const dock = useDockCommands();
  const [, setUrl] = useWorkspaceUrl();
  const node = run.nodeByStep.get(step);
  if (!node || !isStepFailure(node.status)) return null;
  const reason = stepFailureReason(node);
  const code = exitCodeOf(node);
  const Icon = node.status === NodeStatus.Aborted ? Ban : AlertTriangle;
  return (
    <div
      role="alert"
      data-testid="ww-step-failure"
      className={cn(
        'flex max-h-[45%] flex-wrap items-start gap-x-3 gap-y-1.5 overflow-y-auto border-y border-border bg-muted/35 px-3 py-2 text-xs',
        className
      )}
    >
      <div className="min-w-[min(100%,14rem)] flex-1 basis-56 space-y-0.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span
            className={cn(
              'inline-flex items-center gap-1 font-medium',
              statusClasses(node.status).text
            )}
          >
            <Icon aria-hidden="true" className="size-3.5 shrink-0" />
            {ts(nodeStatusText(node.status))}
          </span>
          <bdi
            className="max-w-full truncate font-mono font-medium text-foreground"
            title={step}
          >
            {step}
          </bdi>
          {code !== null && (
            <span className="rounded border border-border bg-card px-1.5 font-mono tabular-nums">
              {ts('Exit code {code}', { code })}
            </span>
          )}
          {node.retryCount > 0 && <RetryCount count={node.retryCount} />}
        </div>
        <FailureDescription
          key={JSON.stringify([run.ref?.runId, step])}
          reason={reason}
        />
      </div>
      <div className="flex max-w-full flex-wrap gap-1.5">
        {stream !== 'stderr' && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="shrink-0"
            onClick={() => dock.openStep({ step, stream: 'stderr' })}
          >
            <ScrollText aria-hidden="true" />
            {ts('View stderr')}
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="shrink-0"
          onClick={() => setUrl({ step, ndv: 'expanded' }, { replace: true })}
        >
          <PanelRightOpen aria-hidden="true" />
          {ts('Open step')}
        </Button>
      </div>
    </div>
  );
}
