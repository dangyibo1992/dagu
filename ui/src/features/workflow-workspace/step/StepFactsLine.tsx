// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { useMemo } from 'react';
import { NodeStatus } from '@/api/v1/schema';
import { ELAPSED_SLOT, useStepElapsed } from '@/hooks/useStepElapsed';
import { useI18n } from '@/i18n/I18nProvider';
import { RepeatBadge } from '@/components/ui/repeat-badge';
import { readRepeatPolicy } from '@/components/ui/repeat-summary';
import { RetryCount } from '@/components/ui/retry-count';
import { StatusGlyph } from '@/components/ui/status-dot';
import { nodeStatusText } from '@/lib/status-utils';
import { statusClasses } from '@/lib/statusPalette';
import { cn } from '@/lib/utils';
import type { ApiNode } from '../contracts';
import { RepeatRule } from './RepeatRule';

/**
 * The exit code of a failed step. The API has no field for it: the error
 * text of the node ends with "exit status N" when a command exited.
 */
export function exitCodeOf(node: ApiNode): number | null {
  if (node.status !== NodeStatus.Failed || !node.error) return null;
  // The stderr tail can mention a different command or an earlier retry.
  const summary = node.error.trim().split(/[\r\n]/, 1)[0] ?? '';
  const found = /\bexit status (\d+)\s*$/.exec(summary);
  const code = Number(found?.[1]);
  return Number.isSafeInteger(code) ? code : null;
}

/**
 * One line above the tabs of the OUTPUT column: the status of the step in
 * the run, its duration, its retries and its exit code. Nothing when the
 * step has no node in the run.
 */
export function StepFactsLine({
  node,
  testRun = false,
  inline = false,
}: {
  node: ApiNode | null | undefined;
  /** The run is a test run of an unsaved draft, which the server drops. */
  testRun?: boolean;
  inline?: boolean;
}) {
  if (!node) return null;
  return <FactsLine node={node} testRun={testRun} inline={inline} />;
}

function FactsLine({
  node,
  testRun,
  inline,
}: {
  node: ApiNode;
  testRun: boolean;
  inline: boolean;
}) {
  const { ts } = useI18n();
  const duration = useStepElapsed(node);
  const exitCode = exitCodeOf(node);
  const repeat = useMemo(
    () => readRepeatPolicy(node.step.repeatPolicy),
    [node.step.repeatPolicy]
  );
  return (
    <div
      data-testid="ww-step-facts-line"
      className={cn(
        'flex items-center whitespace-nowrap text-xs text-muted-foreground',
        inline
          ? 'max-w-[72%] flex-wrap justify-end gap-x-2 gap-y-1'
          : 'h-8 shrink-0 gap-3 overflow-hidden border-b border-border px-2'
      )}
    >
      <span
        data-testid="ww-step-facts-status"
        className={cn(
          'inline-flex items-center gap-1.5 font-medium',
          statusClasses(node.status).text
        )}
      >
        <StatusGlyph kind="step" status={node.status} className="size-3.5" />
        {ts(nodeStatusText(node.status))}
      </span>
      {duration && (
        <span
          data-testid="ww-step-duration"
          className={cn(ELAPSED_SLOT, inline && 'text-right')}
        >
          {duration}
        </span>
      )}
      {node.retryCount > 0 && (
        <span data-testid="ww-step-retries">
          <RetryCount count={node.retryCount} />
        </span>
      )}
      {exitCode !== null && (
        <span data-testid="ww-step-exit" className="font-mono">
          {ts('Exit code {code}', { code: exitCode })}
        </span>
      )}
      {repeat && (
        <>
          <span data-testid="ww-step-repeat" className="inline-flex shrink-0">
            <RepeatBadge
              policy={repeat}
              count={node.doneCount}
              running={node.status === NodeStatus.Running}
            />
          </span>
          <RepeatRule policy={repeat} />
        </>
      )}
      {testRun && (
        <span
          data-testid="ww-step-test-run"
          className={cn('shrink-0', !inline && 'ml-auto')}
        >
          {ts('Test run, not kept')}
        </span>
      )}
    </div>
  );
}
