// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later
import * as React from 'react';
import { Link } from 'react-router-dom';
import { components, NodeStatus, Status, Stream } from '@/api/v1/schema';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import StatusChip from '@/components/ui/status-chip';
import { InlineLoadError } from '@/components/PageStates';
import { ApprovalTab } from '@/features/dags/components/approval/ApprovalTab';
import { matchingProject } from '@/features/dags/components/approval/reviewDecision';
import { InlineLogViewer } from '@/features/dags/components/common/InlineLogViewer';
import { useI18n } from '@/i18n/I18nProvider';
import { useClient } from '@/hooks/api';
import { formatAbsoluteTime, isUnsetTime } from '@/lib/dagRunTiming';
import dayjs from '@/lib/dayjs';

type Run = components['schemas']['DAGRunSummary'];
type RecordData = components['schemas']['ApprovalRecord'];
type Details = components['schemas']['DAGRunDetails'];
type Entry = { run: Run; item: RecordData };
type Scope = { remoteNode: string; workspace: string; project?: string };
const states = [
  'pending',
  'approved',
  'rejected',
  'returned',
  'expired',
  'cancelled',
  'all',
] as const;
type Filter = (typeof states)[number];
const outcomes = new Map<string, Filter>(states.map((key) => [key, key]));
const tones: Partial<Record<Filter, string>> = {
  pending: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  approved: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  rejected: 'bg-red-500/10 text-red-700 dark:text-red-300',
  returned: 'bg-blue-500/10 text-blue-700 dark:text-blue-300',
};
function stamp(value: string) {
  return isUnsetTime(value) ? '—' : formatAbsoluteTime(value) || '—';
}
function keyOf({ run, item }: Entry) {
  return JSON.stringify([
    run.name,
    run.dagRunId,
    item.attemptId,
    item.step,
    item.iteration,
    item.outcome,
  ]);
}

function DependencyOutput({ run, name }: { run: Details; name: string }) {
  const [expanded, setExpanded] = React.useState(false);
  const { ts } = useI18n();
  return (
    <details
      className="rounded-md border p-3 text-sm"
      onToggle={(e) => setExpanded(e.currentTarget.open)}
    >
      <summary className="cursor-pointer break-all">
        {ts('Step Output')} · {name}
      </summary>
      {expanded && (
        <InlineLogViewer
          dagName={run.name}
          dagRunId={run.dagRunId}
          stepName={name}
          stream={Stream.stdout}
          dagRun={run}
        />
      )}
    </details>
  );
}

function Review({
  entry,
  scope,
  href,
  onChanged,
}: {
  entry: Entry;
  scope: Scope;
  href: string;
  onChanged: () => void;
}) {
  const { run, item } = entry;
  const { remoteNode, project } = scope;
  const { t } = useI18n();
  const client = useClient();
  const [details, setDetails] = React.useState<Details>();
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    const controller = new AbortController();
    void client
      .GET('/dag-runs/{name}/{dagRunId}', {
        params: {
          path: { name: run.name, dagRunId: run.dagRunId },
          query: { remoteNode, project },
        },
        cache: 'no-store',
        signal: controller.signal,
      })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        const current = data?.dagRunDetails;
        if (
          !current ||
          current.name !== run.name ||
          current.dagRunId !== run.dagRunId ||
          !matchingProject(current, project || 'default') ||
          (current.workspace || '') !== (run.workspace || '') ||
          (current.attemptId || '') !== item.attemptId
        ) {
          setFailed(true);
          return;
        }
        setDetails(current);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [client, run, remoteNode, project, item]);
  const node = details?.nodes.find(
    (n) => n.step.name === item.step && n.step.approval
  );
  const pending = item.outcome === 'pending';
  const changed =
    failed ||
    (details &&
      (!node ||
        (pending &&
          (details.status !== Status.Waiting ||
            node.status !== NodeStatus.Waiting ||
            (node.approvalIteration ?? 0) !== item.iteration))));
  return (
    <>
      <DialogTitle className="break-words">{item.step}</DialogTitle>
      <DialogDescription className="break-all">
        {run.name} · {run.dagRunId} · {t('review.round')} {item.iteration + 1}
      </DialogDescription>
      {changed ? (
        <p role="alert">{t('review.changed')}</p>
      ) : !details || !node ? (
        <p>{t('common.loading')}</p>
      ) : pending ? (
        <>
          {details.nodes
            .filter((n) => n.stdout && node.step.depends?.includes(n.step.name))
            .map((n) => (
              <DependencyOutput
                key={n.step.name}
                name={n.step.name}
                run={details}
              />
            ))}
          <ApprovalTab
            dagRun={details}
            dagName={run.name}
            stepName={item.step}
            onChanged={onChanged}
          />
        </>
      ) : (
        <div className="space-y-3 text-sm">
          <div className="flex flex-wrap gap-2 items-center">
            <strong>
              {t(`review.${outcomes.get(item.outcome) ?? 'all'}`)}
            </strong>
            {item.actor ||
              (item.outcome === 'expired' ? t('review.system') : '—')}{' '}
            · {stamp(item.decidedAt)}
            <StatusChip status={details.status}>
              {details.statusLabel}
            </StatusChip>
          </div>
          {item.outcome === 'returned' ||
          (node.approvalIteration ?? 0) !== item.iteration ? (
            <p>{t('review.previous')}</p>
          ) : (
            <>
              <p className="whitespace-pre-wrap break-words">
                {node.step.approval?.prompt || node.step.description}
              </p>
              {item.outcome === 'rejected' && node.rejectionReason && (
                <p className="whitespace-pre-wrap break-words">
                  <strong>{t('review.reason')}</strong> {node.rejectionReason}
                </p>
              )}
              {node.stdout && (
                <InlineLogViewer
                  dagName={run.name}
                  dagRunId={run.dagRunId}
                  stepName={item.step}
                  stream={Stream.stdout}
                  dagRun={details}
                />
              )}
            </>
          )}
        </div>
      )}
      <Button
        asChild
        variant="outline"
        size="sm"
        className="justify-self-start"
      >
        <Link to={href}>{t('approvals.viewRun')}</Link>
      </Button>
    </>
  );
}

type Props = {
  scope: Scope;
  waiting: Run[];
  refresh: () => void;
  version: number;
  runHref: (run: Run) => string;
  moreWaiting: boolean;
  loadWaiting: () => void;
  loadingWaiting: boolean;
};

function useHistory(
  { remoteNode, workspace, project }: Scope,
  version: string
) {
  const { t } = useI18n();
  const client = useClient();
  const [history, setHistory] = React.useState<Run[]>([]);
  const [next, setNext] = React.useState<string>();
  const [error, setError] = React.useState<Error>();
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(
    async (signal: AbortSignal, cursor?: string) => {
      setBusy(true);
      setError(undefined);
      try {
        const { data, error } = await client.GET('/dag-runs', {
          signal,
          cache: 'no-store',
          params: {
            query: {
              remoteNode,
              workspace,
              project,
              includeApprovals: true,
              limit: 100,
              fromDate: 1,
              cursor,
            },
          },
        });
        if (signal.aborted) return;
        if (!data?.approvalsIncluded || error)
          throw new Error(error?.message || t('approvals.loadError'));
        const runs = data.dagRuns.filter(
          (r) => matchingProject(r, project || 'default') && r.approvals?.length
        );
        setHistory((old) => (cursor ? [...old, ...runs] : runs));
        setNext(data.nextCursor);
      } catch (e) {
        if (!signal.aborted)
          setError(
            e instanceof Error ? e : new Error(t('approvals.loadError'))
          );
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    },
    [client, remoteNode, project, workspace, t]
  );
  const generation = React.useRef<AbortController | null>(null);
  React.useEffect(() => {
    const controller = new AbortController();
    generation.current = controller;
    setNext(undefined);
    void load(controller.signal);
    return () => controller.abort();
  }, [load, version]);
  const more = () => {
    if (!busy && generation.current) void load(generation.current.signal, next);
  };
  return { history, next, error, busy, more };
}

export function ApprovalCenter({
  scope,
  waiting,
  refresh,
  version,
  runHref,
  moreWaiting,
  loadWaiting,
  loadingWaiting,
}: Props) {
  const { t } = useI18n();
  const [filter, setFilter] = React.useState<Filter>('pending');
  const [search, setSearch] = React.useState('');
  const [from, setFrom] = React.useState('');
  const [to, setTo] = React.useState('');
  const [selected, select] = React.useState<Entry>();
  // Refresh history when a decision changes the live queue, not on every poll.
  const queueKey = JSON.stringify([
    version,
    waiting.map((r) => [r.dagRunId, r.approvals]),
  ]);
  const { history, next, error, busy, more } = useHistory(scope, queueKey);
  const rows = React.useMemo(() => {
    const result = new Map<string, Entry>();
    for (const run of [...history, ...waiting]) {
      for (const item of run.approvals ?? []) {
        if (!outcomes.has(item.outcome) || item.outcome === 'all') continue;
        if (item.outcome === 'pending' && !waiting.includes(run)) continue;
        const row = { run, item };
        result.set(keyOf(row), row);
      }
    }
    const term = search.trim().toLocaleLowerCase();
    return Array.from(result.values())
      .filter(({ run, item }) => {
        const date = isUnsetTime(item.requestedAt)
          ? ''
          : dayjs(item.requestedAt).format('YYYY-MM-DD');
        return (
          (!from || date >= from) &&
          (!to || (!!date && date <= to)) &&
          [run.name, run.dagRunId, item.step, item.actor].some((value) =>
            value.toLocaleLowerCase().includes(term)
          )
        );
      })
      .sort((a, b) => {
        const open = a.item.outcome === 'pending';
        if (open !== (b.item.outcome === 'pending')) return open ? -1 : 1;
        const time = (r: Entry) =>
          Date.parse(open ? r.item.requestedAt : r.item.decidedAt) ||
          (open ? Number.MAX_SAFE_INTEGER : 0);
        return open ? time(a) - time(b) : time(b) - time(a);
      });
  }, [history, waiting, search, from, to]);
  const visible = rows.filter(
    ({ item }) => filter === 'all' || item.outcome === filter
  );
  return (
    <div className="space-y-4">
      <div className="flex gap-1 overflow-x-auto border-b border-border">
        {states.map((id) => (
          <button
            type="button"
            key={id}
            aria-label={t(`review.${id}`)}
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
            className="flex shrink-0 items-center gap-2 border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground hover:text-foreground aria-pressed:border-primary aria-pressed:text-foreground aria-pressed:font-semibold"
          >
            {t(`review.${id}`)}
            <span className="rounded-md bg-muted px-1.5 text-xs tabular-nums">
              {id === 'all'
                ? rows.length
                : rows.filter((r) => r.item.outcome === id).length}
            </span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Input
          className="min-w-48 flex-1"
          type="search"
          placeholder={t('review.search')}
          aria-label={t('review.search')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <label className="flex items-center gap-2">
          {t('review.from')}
          <Input
            className="w-auto"
            type="date"
            value={from}
            max={to}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label className="flex items-center gap-2">
          {t('review.to')}
          <Input
            className="w-auto"
            type="date"
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        {(from || to || search) && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setFrom('');
              setTo('');
              setSearch('');
            }}
          >
            {t('review.clear')}
          </Button>
        )}
      </div>
      {error && <InlineLoadError error={error} onRetry={more} />}
      {(moreWaiting || next) && (
        <p className="text-xs text-muted-foreground">{t('review.partial')}</p>
      )}
      {visible.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {busy ? t('common.loading') : t('review.empty')}
        </p>
      ) : (
        <div className="overflow-auto rounded-lg border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                {[
                  t('approvals.workflow'),
                  t('review.decision'),
                  t('review.requested'),
                  t('review.actor'),
                  t('review.decided'),
                  t('review.execution'),
                  '',
                ].map((label) => (
                  <th className="whitespace-nowrap p-3 font-medium" key={label}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const { item, run } = row;
                const state = outcomes.get(item.outcome)!;
                return (
                  <tr key={keyOf(row)} className="border-t hover:bg-muted/25">
                    <td className="min-w-48 max-w-80 p-3 [overflow-wrap:anywhere]">
                      <strong>{item.step}</strong>
                      <p>{run.name}</p>
                      <Link
                        to={runHref(run)}
                        className="text-xs text-muted-foreground hover:underline"
                      >
                        {run.workspace && run.workspace + ' · '}
                        {run.dagRunId}
                      </Link>
                    </td>
                    <td className="p-3">
                      <span
                        className={
                          'inline-block whitespace-nowrap rounded-full px-2 py-1 text-xs font-medium ' +
                          (tones[state] ?? 'bg-muted')
                        }
                      >
                        {t(`review.${state}`)}
                      </span>
                    </td>
                    <td className="p-3 text-xs tabular-nums">
                      {stamp(item.requestedAt)}
                    </td>
                    <td className="max-w-52 break-words p-3">
                      {item.actor ||
                        (state === 'expired' ? t('review.system') : '—')}
                    </td>
                    <td className="p-3 text-xs tabular-nums">
                      {stamp(item.decidedAt)}
                    </td>
                    <td className="p-3">
                      <StatusChip status={run.status}>
                        {run.statusLabel}
                      </StatusChip>
                    </td>
                    <td className="p-3 text-right">
                      <Button
                        size="sm"
                        variant={state === 'pending' ? 'primary' : 'outline'}
                        onClick={() => select(row)}
                      >
                        {t(
                          state === 'pending'
                            ? 'review.review'
                            : 'review.detail'
                        )}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        {moreWaiting && (
          <Button
            disabled={loadingWaiting}
            variant="outline"
            onClick={loadWaiting}
          >
            {t('approvals.loadMore')}
          </Button>
        )}
        {next && (
          <Button disabled={busy} variant="outline" onClick={more}>
            {t('review.older')}
          </Button>
        )}
      </div>
      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) select(undefined);
        }}
      >
        {selected && (
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
            <Review
              key={keyOf(selected)}
              entry={selected}
              scope={scope}
              href={runHref(selected.run)}
              onChanged={() => {
                select(undefined);
                refresh();
              }}
            />
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
