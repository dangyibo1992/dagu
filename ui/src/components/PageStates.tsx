// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { AlertTriangle, FileQuestion, RefreshCw, Search } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import LoadingIndicator from '@/components/ui/loading-indicator';
import { useI18n } from '@/i18n/I18nProvider';
import { getQueryErrorMessage, getQueryErrorStatus } from '@/lib/queryErrors';

/**
 * Placeholder shown while a page's primary resource is loading. It fills the
 * area left to it and shows a spinner in the middle only when the load is
 * slow, so that a fast load shows no flash of it.
 */
export function PageLoading(): ReactNode {
  const { ts } = useI18n();
  return (
    <div
      role="status"
      aria-label={ts('Loading...')}
      className="flex h-full min-h-48 flex-1 flex-col"
    >
      <LoadingIndicator fill delayed />
    </div>
  );
}

type NotFoundStateProps = {
  title: ReactNode;
  description: ReactNode;
  /** Primary way out, such as the parent list. */
  action?: { to: string; label: ReactNode };
  search?: boolean;
};

/** Explains that the requested resource does not exist. */
export function NotFoundState({
  title,
  description,
  action,
  search,
}: NotFoundStateProps): ReactNode {
  const { ts } = useI18n();
  return (
    <Empty className="mx-auto mt-6 w-full max-w-xl rounded-xl border bg-card">
      <EmptyHeader>
        <EmptyMedia>
          <FileQuestion />
        </EmptyMedia>
        <EmptyTitle asChild>
          <h1>{title}</h1>
        </EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {action && (
        <EmptyContent>
          <Button asChild variant="primary">
            <Link to={action.to}>{action.label}</Link>
          </Button>
          {search && (
            <Button asChild>
              <Link to="/search">
                <Search aria-hidden />
                {ts('Search')}
              </Link>
            </Button>
          )}
        </EmptyContent>
      )}
    </Empty>
  );
}

type LoadErrorStateProps = {
  title: ReactNode;
  error: unknown;
  onRetry?: () => void;
};

/** Reports a failed load with the server's message and an optional retry. */
export function LoadErrorState({
  title,
  error,
  onRetry,
}: LoadErrorStateProps): ReactNode {
  const { ts } = useI18n();
  const status = getQueryErrorStatus(error);
  return (
    <Empty
      role="alert"
      className="mx-auto my-4 w-full max-w-xl rounded-xl border bg-card"
    >
      <EmptyHeader>
        <EmptyMedia tone="error">
          <AlertTriangle />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {status &&
        Number.isInteger(status) &&
        status >= 400 &&
        status <= 599 ? (
          <span className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
            HTTP {status}
          </span>
        ) : null}
        <EmptyDescription>
          {getQueryErrorMessage(error, ts('The server did not respond.'))}
        </EmptyDescription>
      </EmptyHeader>
      {onRetry && (
        <EmptyContent>
          <Button type="button" onClick={onRetry}>
            <RefreshCw />
            {ts('Try again')}
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
}

type EmptyStateProps = {
  icon: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Next step, such as a create button or a link. */
  action?: ReactNode;
  /** Use 1 when the state replaces the whole page. */
  headingLevel?: 1 | 2;
  className?: string;
};

/** Explains that a collection or feature has nothing to show yet. */
export function EmptyState({
  icon,
  title,
  description,
  action,
  headingLevel = 2,
  className,
}: EmptyStateProps): ReactNode {
  const Heading = headingLevel === 1 ? 'h1' : 'h2';
  return (
    <Empty className={className}>
      <EmptyHeader>
        <EmptyMedia>{icon}</EmptyMedia>
        <EmptyTitle asChild>
          <Heading>{title}</Heading>
        </EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}

type InlineLoadErrorProps = {
  error: unknown;
  onRetry?: () => void;
};

/** Compact load failure for a region inside a page, such as a table body. */
export function InlineLoadError({
  error,
  onRetry,
}: InlineLoadErrorProps): ReactNode {
  const { ts } = useI18n();
  return (
    <div
      role="alert"
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-muted/40 px-3 py-2 text-sm text-foreground"
    >
      <AlertTriangle aria-hidden className="size-4 shrink-0 text-error" />
      <span className="min-w-0 flex-1 basis-32 [overflow-wrap:anywhere]">
        {getQueryErrorMessage(error, ts('The server did not respond.'))}
      </span>
      {onRetry && (
        <Button type="button" variant="outline" size="xs" onClick={onRetry}>
          {ts('Try again')}
        </Button>
      )}
    </div>
  );
}
