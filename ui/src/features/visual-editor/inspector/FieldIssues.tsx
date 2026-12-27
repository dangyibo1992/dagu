// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { ReactElement } from 'react';
import { CircleAlert, Info, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ValidationIssue } from '../contracts';
import { plainIssueMessage } from './issues';

const severityClass: Record<string, string> = {
  error: 'text-destructive',
  warning: 'text-warning',
  notice: 'text-muted-foreground',
};

/**
 * Messages of the issues of one field, shown under the field. Errors have
 * the `alert` role. Renders nothing when the list is empty.
 */
export function FieldIssues({
  issues,
  className,
}: {
  issues?: ValidationIssue[];
  className?: string;
}): ReactElement | null {
  if (!issues || issues.length === 0) {
    return null;
  }
  return (
    <ul
      className={cn('mt-1 min-w-0 space-y-1 text-xs', className)}
      data-testid="ve-field-issues"
    >
      {issues.map((issue, index) => (
        <li
          key={`${index}-${issue.message}`}
          className={cn(
            'flex items-start gap-1.5 whitespace-normal leading-4 [overflow-wrap:anywhere]',
            severityClass[issue.severity]
          )}
        >
          {issue.severity === 'error' ? (
            <CircleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
          ) : issue.severity === 'warning' ? (
            <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
          ) : (
            <Info className="mt-0.5 size-3 shrink-0" aria-hidden />
          )}
          <span role={issue.severity === 'error' ? 'alert' : undefined}>
            {plainIssueMessage(issue.message)}
          </span>
        </li>
      ))}
    </ul>
  );
}
