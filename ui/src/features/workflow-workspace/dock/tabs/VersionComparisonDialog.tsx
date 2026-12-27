// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ArrowLeftRight } from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { useRequestProject } from '@/contexts/ProjectContext';
import { useRemoteNode } from '@/contexts/RemoteNodeContext';
import { DiffLayoutToggle } from '@/features/visual-editor/run/DiffLayoutToggle';
import { useQuery } from '@/hooks/api';
import { whenEnabled } from '@/hooks/queryUtils';
import { useI18n } from '@/i18n/I18nProvider';
import { cn, FOCUS_RING } from '@/lib/utils';
import type { RunRef } from '../../data/types';
import { useHistoryRuns } from '../../data/useVisibleRuns';
import { OlderRunsStatus } from '../../history/OlderRuns';
import { compareVersions, type EntryChange } from './versionComparison';

const TextDiffView = lazy(() =>
  import('@/features/visual-editor/run/TextDiffView').then((m) => ({
    default: m.TextDiffView,
  }))
);

interface Props {
  runRef: RunRef;
  fileName: string;
  close(): void;
}

// Empty ID is the saved definition. A missing snapshot must never fall
// back to current YAML, even if SWR still holds a previous result.
function useVersion(id: string | null, name: string, fileName: string) {
  const remoteNode = useRemoteNode();
  const run = useQuery(
    '/dag-runs/{name}/{dagRunId}/spec',
    whenEnabled(!!id, {
      params: { path: { name, dagRunId: id ?? '' }, query: { remoteNode } },
    }),
    { keepPreviousData: false }
  );
  const saved = useQuery(
    '/dags/{fileName}/spec',
    whenEnabled(id === '', {
      params: { path: { fileName }, query: { remoteNode } },
    }),
    { keepPreviousData: false }
  );
  const query = id === '' ? saved : run;
  if (id === null || query.error || (query.data && !query.data.spec))
    return null;
  return query.data?.spec;
}

export default function VersionComparisonDialog({
  runRef,
  fileName,
  close,
}: Props) {
  const { ts, locale } = useI18n();
  const project = useRequestProject();
  const remoteNode = useRemoteNode();
  const history = useHistoryRuns();
  const options = useMemo(() => {
    const labels = new Map<string, string>([
      ['', ts('Saved version')],
      [runRef.runId, runRef.runId],
    ]);
    const format = new Intl.DateTimeFormat(locale, {
      dateStyle: 'short',
      timeStyle: 'medium',
    });
    for (const run of [...history.runs].reverse()) {
      if (
        run.name !== runRef.name ||
        !run.dagRunId ||
        (run.project && run.project !== project)
      )
        continue;
      const at = Date.parse(run.startedAt);
      labels.set(
        run.dagRunId,
        Number.isFinite(at)
          ? `${run.dagRunId} · ${format.format(at)}`
          : run.dagRunId
      );
    }
    return labels;
  }, [history.runs, runRef.name, runRef.runId, locale, ts, project]);

  const [a, setA] = useState(runRef.runId);
  const [b, setB] = useState('');
  const first = useVersion(options.has(a) ? a : null, runRef.name, fileName);
  const second = useVersion(options.has(b) ? b : null, runRef.name, fileName);
  const pick = (label: string, value: string, set: (id: string) => void) => (
    <label className="flex min-w-0 flex-1 items-center gap-2 text-xs font-medium">
      <span>{label}</span>
      <select
        value={value}
        onChange={(e) => set(e.target.value)}
        className={cn(
          'h-8 min-w-0 flex-1 truncate rounded-md border bg-card px-2 font-mono text-xs font-normal',
          FOCUS_RING
        )}
      >
        {!options.has(value) && (
          <option disabled value={value}>
            —
          </option>
        )}
        {[...options].map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        layer="raised"
        className="flex h-[min(88dvh,52rem)] w-[calc(100%-1rem)] max-w-5xl flex-col gap-0 overflow-y-auto rounded-xl p-0"
        data-testid="ww-version-dialog"
      >
        <DialogHeader className="shrink-0 border-b px-4 py-3 pr-12">
          <DialogTitle>{ts('Compare versions')}</DialogTitle>
          <DialogDescription className="truncate text-xs">
            {[project, remoteNode, fileName].filter(Boolean).join(' / ')}
          </DialogDescription>
        </DialogHeader>
        <div className="flex shrink-0 flex-col gap-2 border-b bg-muted/20 px-4 py-3 sm:flex-row sm:items-center">
          {pick(ts('Version A'), a, setA)}
          <div className="flex items-center justify-between sm:contents">
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={ts('Swap versions')}
              title={ts('Swap versions')}
              onClick={() => {
                setA(b);
                setB(a);
              }}
            >
              <ArrowLeftRight className="rotate-90 sm:rotate-0" />
            </Button>
            <div className="sm:order-last">
              <OlderRunsStatus older={history.older} manual />
            </div>
          </div>
          {pick(ts('Version B'), b, setB)}
        </div>
        {first === null || second === null ? (
          <p role="alert" className="p-4 text-sm">
            {ts(
              'Cannot read this version. Select another snapshot or check access.'
            )}
          </p>
        ) : first === undefined || second === undefined ? (
          <p role="status" className="p-4 text-sm">
            {ts('Loading...')}
          </p>
        ) : (
          <Comparison a={first} b={second} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Comparison({ a, b }: { a: string; b: string }) {
  const { ts } = useI18n();
  const [yaml, setYaml] = useState(false);
  const [split, setSplit] = useState(() => window.innerWidth >= 720);
  const result = useMemo(() => compareVersions(a, b), [a, b]);
  if (result.error)
    return (
      <div role="alert" className="p-4 text-sm">
        {ts(
          result.error === 'size'
            ? 'This definition is too large to compare.'
            : 'Cannot safely compare this YAML.'
        )}
      </div>
    );
  const { steps, params, stats } = result;
  const maskedSame = result.original === result.modified;
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2 text-xs">
        <Button
          variant={yaml ? 'ghost' : 'primary'}
          size="xs"
          aria-pressed={!yaml}
          onClick={() => setYaml(false)}
        >
          {ts('Steps')} {steps.rows.length} · {ts('Parameters')}{' '}
          {params.rows.length}
        </Button>
        <Button
          variant={yaml ? 'primary' : 'ghost'}
          size="xs"
          aria-pressed={yaml}
          onClick={() => setYaml(true)}
        >
          {ts('YAML')}
        </Button>
        <span className="text-muted-foreground tabular-nums">
          {ts('{added} added, {removed} removed', { ...stats })}
        </span>
        {yaml && result.showYaml && !maskedSame && (
          <DiffLayoutToggle split={split} onSplitChange={setSplit} />
        )}
      </div>
      <div className="shrink-0 bg-muted/30 px-4 py-2 text-xs text-muted-foreground">
        {ts(
          'Values and scripts are hidden. A and B mark changed values in the YAML structure.'
        )}
      </div>
      {a === b ? (
        <p role="status" className="p-4 text-sm">
          {ts('No changes')}
        </p>
      ) : !yaml ? (
        <div className="min-h-24 flex-1 overflow-y-auto p-4">
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <Records title={ts('Steps')} {...steps} />
            <Records title={ts('Parameters')} {...params} />
          </div>
          {maskedSame && (
            <p className="mt-3 text-xs text-muted-foreground">
              {ts('Source text changed outside the visible structure.')}
            </p>
          )}
        </div>
      ) : !result.showYaml ? (
        <p className="p-4 text-sm">
          {ts('This definition is too large to compare.')}
        </p>
      ) : maskedSame ? (
        <p className="p-4 text-sm">
          {ts('Source text changed outside the visible structure.')}
        </p>
      ) : (
        <Suspense fallback={<p className="p-4 text-sm">{ts('Loading...')}</p>}>
          <TextDiffView
            original={result.original}
            modified={result.modified}
            originalTitle={ts('Version A')}
            modifiedTitle={ts('Version B')}
            split={split}
            className="min-h-24"
          />
        </Suspense>
      )}
    </>
  );
}

function Records({
  title,
  rows,
  reordered,
}: {
  title: string;
  rows: EntryChange[];
  reordered: boolean;
}) {
  const { ts } = useI18n();
  return (
    <section className="min-w-0 divide-y rounded-lg border text-xs">
      <h3 className="flex flex-wrap items-center justify-between gap-2 bg-muted/30 px-3 py-2 font-semibold">
        {title} · {rows.length}
        {reordered && (
          <span className="font-normal text-muted-foreground">
            {ts('Order changed')}
          </span>
        )}
      </h3>
      {!rows.length && !reordered && (
        <p className="p-3 text-muted-foreground">{ts('No changes')}</p>
      )}
      {rows.map(({ name, action, fields }) => (
        <div key={name} className="flex items-start justify-between gap-2 p-3">
          <div className="min-w-0 font-mono [overflow-wrap:anywhere]">
            <bdi className="font-medium">{name}</bdi>
            {fields.length > 0 && (
              <p className="mt-1 text-muted-foreground">{fields.join(' · ')}</p>
            )}
          </div>
          <span
            className={cn(
              'shrink-0 rounded border px-1.5 py-0.5',
              action === 'New' && 'bg-foreground text-background',
              action === 'Modified' && 'bg-muted'
            )}
          >
            {ts(action)}
          </span>
        </div>
      ))}
    </section>
  );
}
