// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { History, RefreshCw, Search } from 'lucide-react';
import { useContext, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ComponentsParametersEventLogPaginationMode } from '@/api/v1/schema';
import { EmptyState, PageLoading } from '@/components/PageStates';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FieldSelect } from '@/components/ui/field-select';
import { Input } from '@/components/ui/input';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useRequestProject } from '@/contexts/ProjectContext';
import { buildDAGPageURL } from '@/features/dag-runs/lib/dagRunUrls';
import { useQuery } from '@/hooks/api';
import { useI18n } from '@/i18n/I18nProvider';

const actions = new Map([
  ['workflow.created', 'Workflow created'],
  ['workflow.updated', 'Workflow updated'],
  ['workflow.renamed', 'Workflow renamed'],
  ['workflow.deleted', 'Workflow deleted'],
  ['workflow.approved', 'Step approved'],
  ['workflow.rejected', 'Step rejected'],
  ['workflow.pushed_back', 'Step sent back'],
  ['workflow.step_changed', 'Step status changed'],
  ['workflow.retried', 'Retry requested'],
  ['workflow.edited_retry', 'Retry with edits'],
  ['workflow.stop_requested', 'Stop requested'],
]);
const fields = [
  ['dagName', 'Workflow'],
  ['dagRunId', 'Run ID'],
  ['userId', 'User ID'],
] as const;
const empty = { type: '', dagName: '', dagRunId: '', userId: '' };

export function ActionHistory({ remoteNode }: { remoteNode: string }) {
  const { ts, locale } = useI18n();
  const { setTitle } = useContext(AppBarContext);
  const project = useRequestProject();
  const [draft, setDraft] = useState(empty);
  const [filters, setFilters] = useState(empty);
  const [cursors, setCursors] = useState<string[]>([]);
  const { data, error, isLoading, mutate } = useQuery(
    '/event-logs',
    {
      params: {
        query: {
          remoteNode,
          ...(project ? { project } : {}),
          kind: 'workflow_action',
          type: filters.type || undefined,
          dagName: filters.dagName.trim() || undefined,
          dagRunId: filters.dagRunId.trim() || undefined,
          userId: filters.userId.trim() || undefined,
          paginationMode: ComponentsParametersEventLogPaginationMode.cursor,
          limit: 50,
          cursor: cursors[cursors.length - 1],
        },
      },
    },
    { revalidateOnFocus: false, keepPreviousData: false }
  );
  useEffect(() => {
    setTitle(ts('Action history'));
  }, [setTitle, ts]);
  const reset = () => {
    setDraft(empty);
    setFilters(empty);
    setCursors([]);
  };
  const stamp = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'medium',
  });
  const entries =
    data?.entries.filter((e) => e.kind === 'workflow_action') ?? [];
  const next = data?.nextCursor;
  return (
    <section className="@container flex min-w-0 flex-col gap-3">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
            {ts('Action history')}
            {project && <Badge variant="outline">{project}</Badge>}
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            {ts(
              'Recorded workflow changes and run actions in this project. Filters match exact values.'
            )}
          </p>
        </div>
        <Button
          size="icon-sm"
          variant="outline"
          aria-label={ts('Refresh')}
          disabled={isLoading}
          onClick={() => {
            if (cursors.length) setCursors([]);
            else void mutate();
          }}
        >
          <RefreshCw />
        </Button>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setFilters(draft);
          setCursors([]);
        }}
        className="grid grid-cols-1 gap-2 @md:grid-cols-2 @4xl:grid-cols-[repeat(4,minmax(0,1fr))_auto] items-end text-xs"
      >
        <label className="grid min-w-0 gap-1">
          {ts('Action')}
          <FieldSelect
            className="h-8 w-full min-w-0 bg-card px-2 text-xs"
            aria-label={ts('Action')}
            value={draft.type}
            onValueChange={(type) => setDraft({ ...draft, type })}
            options={[
              { value: '', label: ts('All') },
              ...Array.from(actions, ([value, label]) => ({
                value,
                label: ts(label),
              })),
            ]}
          />
        </label>
        {fields.map(([key, label]) => (
          <label key={key} className="grid min-w-0 gap-1">
            {ts(label)}
            <Input
              type="search"
              className="h-8 text-xs"
              value={draft[key]}
              onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
            />
          </label>
        ))}
        <div className="flex gap-1">
          <Button type="submit" variant="primary" size="sm">
            <Search />
            {ts('Search')}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={reset}>
            {ts('Reset')}
          </Button>
        </div>
      </form>
      {error ? (
        <div
          role="alert"
          className="status-error rounded-lg border p-4 text-sm"
        >
          {ts(
            'Action history unavailable. Check event storage and access to this project.'
          )}
        </div>
      ) : isLoading ? (
        <PageLoading />
      ) : entries.length === 0 ? (
        <EmptyState
          icon={<History />}
          title={ts('No recorded actions match')}
          description={ts(
            'Only retained events are shown. Older actions or missing actors cannot be inferred from run status.'
          )}
        />
      ) : (
        <div className="divide-y rounded-lg border bg-card text-xs">
          <div className="hidden grid-cols-[1.15fr_1fr_1.5fr_1fr] gap-3 rounded-t-lg bg-muted/50 px-3 py-2 font-medium @3xl:grid">
            {['Action time', 'Action', 'Workflow', 'Actor'].map((label) => (
              <span key={label}>{ts(label)}</span>
            ))}
          </div>
          {entries.map((entry) => {
            const actor = entry.data?.actor;
            const target =
              entry.dagName && entry.type !== 'workflow.deleted'
                ? buildDAGPageURL({
                    fileName: entry.dagName,
                    run: entry.dagRunId,
                    remoteNode,
                  })
                : undefined;
            const name = (
              <>
                <bdi className="font-medium">
                  {entry.dagName || ts('Unknown')}
                </bdi>
                {entry.dagRunId && (
                  <code className="block text-muted-foreground">
                    {entry.dagRunId}
                  </code>
                )}
              </>
            );
            return (
              <article
                key={entry.id}
                className="grid grid-cols-1 gap-1 px-3 py-2.5 [overflow-wrap:anywhere] @3xl:grid-cols-[1.15fr_1fr_1.5fr_1fr] @3xl:items-center @3xl:gap-3"
              >
                <time className="text-muted-foreground tabular-nums">
                  {Number.isFinite(Date.parse(entry.occurredAt))
                    ? stamp.format(new Date(entry.occurredAt))
                    : ts('Unknown')}
                </time>
                <Badge
                  className="h-auto max-w-full whitespace-normal py-0.5"
                  variant="outline"
                >
                  {ts(actions.get(entry.type) ?? 'Unknown')}
                </Badge>
                {target ? (
                  <Link className="min-w-0 hover:underline" to={target}>
                    {name}
                  </Link>
                ) : (
                  <span>{name}</span>
                )}
                <div className="min-w-0">
                  <span className="mr-1.5 text-muted-foreground @3xl:hidden">
                    {ts('Actor')}
                  </span>
                  <bdi>
                    {typeof actor === 'string' && actor.trim()
                      ? actor
                      : entry.userId || ts('Unknown')}
                  </bdi>
                  {typeof actor === 'string' &&
                    actor.trim() &&
                    entry.userId &&
                    entry.userId !== actor && (
                      <code className="block text-[11px] text-muted-foreground">
                        {entry.userId}
                      </code>
                    )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      {(next || cursors.length > 0) && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            size="sm"
            disabled={isLoading || !cursors.length}
            onClick={() => setCursors(cursors.slice(0, -1))}
          >
            {ts('Previous page')}
          </Button>
          <span className="text-xs tabular-nums">{cursors.length + 1}</span>
          <Button
            size="sm"
            disabled={isLoading || !next || !!error}
            onClick={() => {
              if (next) setCursors([...cursors, next]);
            }}
          >
            {ts('Next page')}
          </Button>
        </div>
      )}
    </section>
  );
}
