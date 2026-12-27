// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ChevronRight } from 'lucide-react';
import { NodeStatus } from '@/api/v1/schema';
import { useI18n } from '@/i18n/I18nProvider';
import type { ApiNode } from '../contracts';

export function isStepFailure(status: NodeStatus) {
  return (
    status === NodeStatus.Failed ||
    status === NodeStatus.Aborted ||
    status === NodeStatus.Rejected
  );
}

/** Rejections can have a reason without having a command error. */
export function stepFailureReason(
  node: Pick<ApiNode, 'status' | 'error' | 'rejectionReason'> | undefined
): string | null {
  if (!node || !isStepFailure(node.status)) return null;
  if (node.status === NodeStatus.Rejected && node.rejectionReason?.trim()) {
    return node.rejectionReason.trim();
  }
  return node.error?.trim() || null;
}

/** Keep the first line in view even when the recorded stderr tail is long. */
export function FailureDescription({ reason }: { reason: string | null }) {
  const { ts } = useI18n();
  if (!reason) {
    return (
      <span className="text-muted-foreground">
        {ts('No reason was recorded.')}
      </span>
    );
  }
  const newline = reason.search(/[\r\n]/);
  const summary = newline < 0 ? reason : reason.slice(0, newline);
  const detail =
    newline < 0 ? '' : reason.slice(newline).replace(/^\r?\n|^\r/, '');
  return (
    <div className="flex min-w-0 flex-wrap items-start gap-x-2 text-xs leading-5 text-foreground">
      <p
        dir="auto"
        className="max-h-16 min-w-0 overflow-y-auto whitespace-pre-wrap font-mono [overflow-wrap:anywhere]"
      >
        {summary}
      </p>
      {detail && (
        <details className="group min-w-0 open:w-full">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-1 rounded px-1 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <ChevronRight
              aria-hidden="true"
              className="size-3.5 group-open:rotate-90"
            />
            {ts('Failure details')}
          </summary>
          <pre
            dir="auto"
            className="my-1 max-h-32 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-background px-2 py-1.5 font-mono leading-5 [overflow-wrap:anywhere]"
          >
            {detail}
          </pre>
        </details>
      )}
    </div>
  );
}
