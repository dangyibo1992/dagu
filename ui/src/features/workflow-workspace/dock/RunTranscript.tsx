// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Search } from 'lucide-react';
import { LogFollowButton } from './LogFollowButton';
import { NodeStatus, Stream } from '@/api/v1/schema';
import { Button } from '@/components/ui/button';
import { useRemoteNode } from '@/contexts/RemoteNodeContext';
import NodeStatusChip from '@/features/dags/components/common/NodeStatusChip';
import { StepProgressPanel } from '@/features/dags/components/step-details/StepProgressPanel';
import { hasStepProgress } from '@/features/dags/lib/hasStepProgress';
import {
  isSubDAGRun,
  useStepLogQuery,
} from '@/features/dags/hooks/useStepLogQuery';
import { isRunActive } from '@/features/visual-editor/run/stepRunInfo';
import { useQuery } from '@/hooks/api';
import { useI18n } from '@/i18n/I18nProvider';
import type { ApiDAGRunDetails as Run, ApiNode as Node } from '../contracts';
import { useNodeRuns } from '../nodes/nodeRuns';
import { WorkspaceDataContext } from '../data/context';
import { LogPageLink, stepLogPageURL } from '../step/StepLogPane';

type Filter = { query: string; errors: boolean };
type Source = { id: string; label: string };
// Keep each stream bounded. The step link opens its full, paginated log.
const tail = 1000;
// Large fan-outs load additional child runs on demand.
const batch = 8;

function StepLines({
  run,
  node,
  label,
  filter,
}: {
  run: Run;
  node: Node;
  label: string;
  filter: Filter;
}) {
  const { ts } = useI18n();
  const remoteNode = useRemoteNode();
  const fileName = useContext(WorkspaceDataContext)?.fileName;
  const step = node.step.name;
  const live = node.status === NodeStatus.Running && isRunActive(run);
  const source = {
    dagName: run.name,
    dagRunId: run.dagRunId,
    dagRun: run,
    stepName: step,
  };
  const options = { refreshInterval: live ? 2000 : 0, revalidateOnFocus: live };
  const out = useStepLogQuery(source, { stream: Stream.stdout, tail }, options);
  // A merged stream shares the stdout query and renders only once.
  const merged = !!node.stderr && node.stderr === node.stdout;
  const err = useStepLogQuery(
    source,
    { stream: merged ? Stream.stdout : Stream.stderr, tail },
    options
  );
  const wasLive = useRef(live);
  const refreshOut = out.mutate;
  const refreshErr = err.mutate;
  // A short final write can fall between the last poll and completion.
  useEffect(() => {
    if (wasLive.current && !live) {
      void refreshOut();
      if (!merged) void refreshErr();
    }
    wasLive.current = live;
  }, [live, refreshOut, refreshErr, merged]);
  const failed =
    node.status === NodeStatus.Failed || node.status === NodeStatus.Aborted;
  const query = (label + ' ' + step).toLowerCase().includes(filter.query)
    ? ''
    : filter.query;
  function visible(text = '') {
    const lines = text
      .split('\n')
      .filter(
        (line) =>
          !line.startsWith('::dagu::') &&
          (!query || line.toLowerCase().includes(query))
      );
    return lines.join('\n').trimEnd();
  }
  const stdout = filter.errors && !failed ? '' : visible(out.data?.content);
  const stderr = merged ? '' : visible(err.data?.content);
  const message = visible(node.error);
  if ((query || (filter.errors && !failed)) && !stdout && !stderr && !message)
    return null;
  const truncated = out.data?.hasMore || err.data?.hasMore;
  return (
    <section className="border-b border-border" data-testid="transcript-step">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border/50 bg-muted px-3 py-1 text-xs">
        <span
          className="max-w-[35%] truncate font-mono text-muted-foreground"
          title={label}
        >
          {label}
        </span>
        <bdi className="min-w-0 flex-1 truncate font-medium" title={step}>
          {step}
        </bdi>
        <NodeStatusChip size="sm" status={node.status}>
          {node.statusLabel}
        </NodeStatusChip>
        {truncated && (
          <span>
            {ts('Showing {visible} of {total} lines', {
              visible: tail,
              total: Math.max(
                out.data?.totalLines ?? 0,
                err.data?.totalLines ?? 0
              ),
            })}
          </span>
        )}
        {fileName && (
          <LogPageLink
            to={stepLogPageURL({
              fileName,
              holder: run,
              remoteNode,
              step,
              stream:
                stderr && (filter.errors || !stdout)
                  ? Stream.stderr
                  : Stream.stdout,
            })}
          />
        )}
      </div>
      {live && hasStepProgress(node) && (
        <StepProgressPanel run={run} node={node} />
      )}
      <div className="whitespace-pre-wrap break-words px-3 font-mono text-[13px] leading-5 [overflow-wrap:anywhere]">
        {stdout && <div>{stdout}</div>}
        {stderr && <div className="text-destructive">{stderr}</div>}
        {message && message !== stderr && (
          <div className="text-destructive">{message}</div>
        )}
        {out.error && err.error && (
          <div className="text-muted-foreground">
            {ts('Log of run {id} is no longer available', { id: run.dagRunId })}
          </div>
        )}
      </div>
    </section>
  );
}

function started(nodes: Node[]) {
  return nodes
    .filter(
      (n) =>
        hasChildren(n) ||
        n.status === NodeStatus.Running ||
        n.stdout ||
        n.stderr ||
        n.error
    )
    .sort((a, b) => (a.startedAt ?? '').localeCompare(b.startedAt ?? ''));
}

function Child({
  root,
  source,
  filter,
}: {
  root: Run;
  source: Source;
  filter: Filter;
}) {
  const remoteNode = useRemoteNode();
  const { ts } = useI18n();
  const sub = isSubDAGRun(root);
  const { data, error } = useQuery(
    '/dag-runs/{name}/{dagRunId}/sub-dag-runs/{subDAGRunId}',
    {
      params: {
        query: { remoteNode },
        path: {
          name: sub ? root.rootDAGRunName! : root.name,
          dagRunId: sub ? root.rootDAGRunId! : root.dagRunId,
          subDAGRunId: source.id,
        },
      },
    },
    {
      refreshInterval: (latest) =>
        isRunActive(latest?.dagRunDetails) ? 2000 : 0,
    }
  );
  const run = data?.dagRunDetails;
  if (!run || run.dagRunId !== source.id)
    return (
      <div className="p-2 text-xs text-muted-foreground">
        {source.label} · {error ? ts('Error') : ts('Loading...')}
      </div>
    );
  return (
    <>
      {started(run.nodes ?? []).map((node) => (
        <StepLines
          key={node.step.name}
          run={run}
          node={node}
          label={source.label}
          filter={filter}
        />
      ))}
    </>
  );
}

type Group = { root: Run; node: Node; filter: Filter };
function Children({
  root,
  filter,
  sources,
}: {
  root: Run;
  filter: Filter;
  sources: Source[];
}) {
  const { ts } = useI18n();
  const [limit, setLimit] = useState(batch);
  return (
    <>
      {sources.slice(0, limit).map((source) => (
        <Child key={source.id} root={root} source={source} filter={filter} />
      ))}
      {sources.length > limit && (
        <Button
          size="xs"
          variant="ghost"
          onClick={() => setLimit(limit + batch)}
        >
          {ts('Load more')} ({sources.length - limit})
        </Button>
      )}
    </>
  );
}

function NodeChildren({
  root,
  node,
  filter,
  page = 1,
}: Group & { page?: number }) {
  const { ts } = useI18n();
  const [more, setMore] = useState(false);
  const { data, error } = useNodeRuns(root, { failedOnly: false, page });
  const sources: Source[] = [];
  for (const row of data?.items ?? []) {
    const child = row.runs.find((r) => r.step === node.step.name);
    if (child?.dagRunId) sources.push({ id: child.dagRunId, label: row.node });
  }
  if (error && !data) return <div>{ts('Could not load the node runs.')}</div>;
  return (
    <>
      {!sources.length && (
        <div className="p-2 text-xs text-muted-foreground">
          {node.step.name} ·{' '}
          {ts(data ? 'No node runs recorded yet.' : 'Loading node runs...')}
        </div>
      )}
      <Children root={root} filter={filter} sources={sources} />
      {(data?.pagination?.totalPages ?? 1) > page &&
        (more ? (
          <NodeChildren
            root={root}
            node={node}
            filter={filter}
            page={page + 1}
          />
        ) : (
          <Button size="xs" variant="ghost" onClick={() => setMore(true)}>
            {ts('Load more')}
          </Button>
        ))}
    </>
  );
}

export function hasChildren(node: Node) {
  return !!(
    node.nodeRuns?.total ||
    node.subRuns?.length ||
    node.subRunsRepeated?.length
  );
}

function GroupLog(props: Group) {
  const { node, root, filter } = props;
  if (node.nodeRuns?.total) return <NodeChildren {...props} />;
  const children = [...(node.subRuns ?? []), ...(node.subRunsRepeated ?? [])];
  if (!children.length)
    return (
      <StepLines run={root} node={node} label={root.name} filter={filter} />
    );
  return (
    <Children
      root={root}
      filter={filter}
      sources={children.map((c) => ({
        id: c.dagRunId,
        label:
          (c.dagName || node.step.name) +
          (children.length > 1 ? ' · ' + c.dagRunId.slice(-8) : ''),
      }))}
    />
  );
}

export function RunTranscript({
  run,
  node,
  children,
}: {
  run: Run;
  node?: Node;
  children: ReactNode;
}) {
  const { ts } = useI18n();
  const [raw, setRaw] = useState(false);
  const [text, setText] = useState('');
  const [errors, setErrors] = useState(false);
  const [following, follow] = useState(isRunActive(run));
  const viewport = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = viewport.current;
    if (!box || !body.current || !following || raw || text || errors) return;
    const end = () => {
      box.scrollTop = box.scrollHeight;
    };
    end();
    const observer = new ResizeObserver(end);
    observer.observe(body.current);
    return () => observer.disconnect();
  }, [following, raw, text, errors]);
  useEffect(() => {
    if ((text || errors) && viewport.current) viewport.current.scrollTop = 0;
  }, [text, errors]);
  const filter = { query: text.trim().toLowerCase(), errors };
  const nodes = node ? [node] : started(run.nodes ?? []);
  return (
    <div
      className="flex h-full min-h-0 min-w-0 flex-col"
      data-testid="run-transcript"
    >
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b bg-card px-2 py-1 text-xs">
        {!raw && (
          <span className="border-r px-2 font-medium">{ts('By step')}</span>
        )}
        <Button
          variant="ghost"
          size="xs"
          aria-pressed={raw}
          onClick={() => setRaw(!raw)}
        >
          {raw ? ts('Steps') : ts('Raw')}
        </Button>
        {!raw && (
          <>
            <label className="flex h-7 min-w-28 flex-1 items-center gap-2 rounded-md px-1.5 text-muted-foreground focus-within:ring-1 focus-within:ring-ring">
              <Search size={13} />
              <input
                type="search"
                className="min-w-0 flex-1 bg-transparent text-foreground outline-none"
                placeholder={ts('Search in loaded lines...')}
                aria-label={ts('Search')}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            <Button
              size="xs"
              variant={errors ? 'secondary' : 'ghost'}
              aria-pressed={errors}
              onClick={() => setErrors(!errors)}
            >
              {ts('Error')}
            </Button>
            <LogFollowButton
              active={isRunActive(run)}
              following={following}
              disabled={!!text || errors}
              onFollow={follow}
              viewport={viewport}
            />
          </>
        )}
      </div>
      {raw ? (
        <div className="min-h-0 flex-1">{children}</div>
      ) : (
        <div
          className="min-h-0 flex-1 overflow-auto"
          ref={viewport}
          onScroll={(e) => {
            const box = e.currentTarget;
            if (!text && !errors)
              follow(box.scrollHeight - box.clientHeight - box.scrollTop < 8);
          }}
        >
          <div ref={body} className="peer">
            {nodes.map((n) => (
              <GroupLog root={run} node={n} filter={filter} key={n.step.name} />
            ))}
          </div>
          <div className="hidden p-4 text-xs text-muted-foreground peer-empty:block">
            {ts(
              text || errors
                ? 'No matches'
                : isRunActive(run)
                  ? 'Waiting for execution...'
                  : '<No log output>'
            )}
          </div>
        </div>
      )}
    </div>
  );
}
