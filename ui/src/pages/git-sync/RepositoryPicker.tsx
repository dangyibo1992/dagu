// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { components, SyncSummary } from '@/api/v1/schema';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { RelativeTime } from '@/components/ui/relative-time';
import { Spinner } from '@/components/ui/spinner';
import { useProjects } from '@/contexts/ProjectContext';
import { useI18n } from '@/i18n/I18nProvider';
import { getQueryErrorMessage } from '@/lib/queryErrors';
import { cn } from '@/lib/utils';
import { FolderGit2, GitBranch, RefreshCw } from 'lucide-react';
import { repositoryLabel, redactGitText } from './repository';

type SyncRepository = components['schemas']['SyncRepository'];

type PickerState = {
  label: string;
  variant: 'default' | 'success' | 'error' | 'warning' | 'info';
};

function repositoryState(
  entry: SyncRepository,
  ts: (text: string, values?: Record<string, string | number>) => string
): PickerState {
  if (!entry.enabled) return { label: ts('Off'), variant: 'default' };
  if (entry.summary === SyncSummary.conflict) {
    return { label: ts('Conflict'), variant: 'error' };
  }
  if (entry.summary === SyncSummary.missing) {
    return { label: ts('Missing'), variant: 'warning' };
  }
  if (
    entry.summary === SyncSummary.error ||
    entry.lastSyncStatus === 'error' ||
    entry.lastError
  ) {
    return { label: ts('Failed'), variant: 'error' };
  }
  if (entry.summary === SyncSummary.pending) {
    return { label: ts('Pending'), variant: 'info' };
  }
  if (entry.summary === SyncSummary.synced) {
    return { label: ts('Synced'), variant: 'success' };
  }
  return { label: ts('Pending'), variant: 'info' };
}

function RepositoryRow({
  entry,
  active,
  selectable,
  onSelect,
}: {
  entry: SyncRepository;
  active: boolean;
  selectable: boolean;
  onSelect: (project: string) => void;
}) {
  const { ts } = useI18n();
  const projectName = entry.displayName || entry.project;
  const repo = repositoryLabel(entry.repository ?? '');
  const branch = redactGitText(entry.branch ?? '');
  const state = repositoryState(entry, ts);
  const error = entry.lastError ? redactGitText(entry.lastError) : '';
  const content = (
    <>
      <div className="flex min-w-0 items-center gap-2">
        <FolderGit2 className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate text-xs font-medium">{projectName}</span>
        <Badge variant={state.variant} size="sm">
          {state.label}
        </Badge>
        {active && (
          <Badge variant="primary" size="sm">
            {ts('Current project')}
          </Badge>
        )}
      </div>
      <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pl-5 text-[11px] text-muted-foreground">
        {entry.enabled ? (
          <>
            <span className="max-w-full truncate" title={repo.name}>
              {repo.name || ts('Not configured')}
            </span>
            {branch && (
              <span className="inline-flex min-w-0 items-center gap-1">
                <GitBranch className="size-3 shrink-0" />
                <span className="truncate">{branch}</span>
              </span>
            )}
            <span>
              {entry.lastSyncAt ? (
                <>
                  {ts('Last sync')}{' '}
                  <RelativeTime
                    timestamp={entry.lastSyncAt}
                    fallback={ts('Never synced')}
                    compact
                    ago
                  />
                </>
              ) : (
                ts('Never synced')
              )}
            </span>
          </>
        ) : (
          <span>{ts('Git sync is off for {project}', { project: projectName })}</span>
        )}
      </div>
      {error && (
        <p
          className="mt-1 line-clamp-2 pl-5 text-[11px] text-destructive"
          title={error}
        >
          {error}
        </p>
      )}
    </>
  );

  if (!selectable) {
    return (
      <div
        className={cn(
          'rounded-md border border-border bg-card px-2 py-1.5',
          active && 'border-primary/40 bg-primary/5'
        )}
        aria-current={active ? 'true' : undefined}
      >
        {content}
      </div>
    );
  }

  return (
    <button
      type="button"
      className={cn(
        'w-full cursor-pointer rounded-md border border-border bg-card px-2 py-1.5 text-left outline-none transition-colors hover:border-border-strong hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring',
        active && 'border-primary/40 bg-primary/5'
      )}
      aria-pressed={active}
      aria-current={active ? 'true' : undefined}
      title={ts('Switch to {project}', { project: projectName })}
      onClick={() => onSelect(entry.project)}
    >
      {content}
    </button>
  );
}

export function RepositoryPicker({
  repositories,
  error,
  onRetry,
}: {
  repositories?: SyncRepository[];
  error?: unknown;
  onRetry: () => void;
}) {
  const { ts } = useI18n();
  const { enabled: projectsOn, project, selectProject } = useProjects();
  const entries = repositories ?? [];
  const single = !projectsOn || entries.length <= 1;

  if (repositories === undefined && !error) {
    return (
      <section
        aria-label={ts('Repositories')}
        className="mb-4 flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground"
      >
        <Spinner className="size-3.5" />
        <span>{ts('Loading repositories...')}</span>
      </section>
    );
  }

  if (error) {
    return (
      <section
        aria-label={ts('Repositories')}
        className="mb-4 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="alert" className="min-w-0 text-xs text-destructive">
            <span className="font-medium">{ts("Couldn't load repositories")}</span>
            <span className="ml-1 break-words">
              {redactGitText(
                getQueryErrorMessage(error, ts('The request failed.'))
              )}
            </span>
          </div>
          <Button type="button" variant="ghost" size="xs" onClick={onRetry}>
            <RefreshCw />
            {ts('Retry')}
          </Button>
        </div>
      </section>
    );
  }

  if (entries.length === 0) return null;

  return (
    <section
      aria-label={ts('Repositories')}
      className="mb-4 rounded-lg border border-border bg-card p-2"
    >
      <div className="flex min-w-0 items-center gap-2 px-1 pb-1.5 text-xs font-medium text-muted-foreground">
        <FolderGit2 className="size-3.5 shrink-0" />
        <span>{ts('Repositories')}</span>
        {single ? (
          <Badge variant="outline" size="sm">
            {ts('Single repository')}
          </Badge>
        ) : (
          <span className="ml-auto text-[11px] font-normal">
            {ts('Choose a repository')}
          </span>
        )}
      </div>
      <div
        className={cn(
          'grid gap-1',
          !single && 'sm:grid-cols-2 xl:grid-cols-3'
        )}
      >
        {entries.map((entry) => {
          const key = `${entry.project}\u0000${redactGitText(
            entry.repository ?? ''
          )}\u0000${redactGitText(entry.branch ?? '')}\u0000${entry.path ?? ''}`;
          const active =
            entry.project === project ||
            (!projectsOn && entry.project === 'default');
          return (
            <RepositoryRow
              key={key}
              entry={entry}
              active={active}
              selectable={!single && !active}
              onSelect={(name) => {
                if (name !== project) selectProject(name);
              }}
            />
          );
        })}
      </div>
    </section>
  );
}
