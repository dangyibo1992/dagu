// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  useEffect,
  useLayoutEffect,
  useState,
  useMemo,
  useRef,
  useDeferredValue,
} from 'react';
import { ArrowDownToLine, Download, Search } from 'lucide-react';
import { LogPageLink, runLogPageURL } from '../step/StepLogPane';
import { Button } from '@/components/ui/button';
import { useRemoteNode } from '@/contexts/RemoteNodeContext';
import { useClient } from '@/hooks/api';
import { useI18n } from '@/i18n/I18nProvider';
import { downloadBlob } from '@/lib/download';
import { isRunActive } from '@/features/visual-editor/run/stepRunInfo';
import type { ApiDAGRunDetails as Run } from '../contracts';
import {
  ConsoleSession,
  formatConsoleLine,
  type Snapshot,
} from './consoleSession';

const rowHeight = 22;
const empty: Snapshot = { lines: [], unavailable: [] };

export function RunConsole({ run, fileName }: { run: Run; fileName?: string }) {
  const remoteNode = useRemoteNode();
  return (
    <ConsoleBody
      key={JSON.stringify([remoteNode, run.name, run.dagRunId, run.attemptId])}
      run={run}
      remoteNode={remoteNode}
      fileName={fileName}
    />
  );
}

function ConsoleBody({
  run,
  remoteNode,
  fileName,
}: {
  run: Run;
  remoteNode: string;
  fileName?: string;
}) {
  const { ts } = useI18n();
  const client = useClient();
  const [data, setData] = useState(empty);
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(true);
  const [errorOnly, setErrorOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [follow, setFollow] = useState(isRunActive(run));
  const [downloadFailed, setDownloadFailed] = useState(false);
  const latest = useRef(run);
  const active = isRunActive(run);
  useLayoutEffect(() => {
    latest.current = run;
  }, [run]);
  const session = useMemo(
    () => new ConsoleSession(client, remoteNode),
    [client, remoteNode]
  );
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number | undefined;
    const update = async () => {
      const result = await session.refresh(latest.current, signal, setData);
      if (signal.aborted) return;
      setData(result);
      setBusy(false);
      if (active) timer = window.setTimeout(update, 2000);
    };
    void update();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [session, active, retry]);
  const query = useDeferredValue(search.trim().toLowerCase());
  const lines = useMemo(
    () =>
      data.lines.filter(
        (line) =>
          (!errorOnly || line.error) &&
          (!query ||
            line.text.toLowerCase().includes(query) ||
            line.source.toLowerCase().includes(query))
      ),
    [data, query, errorOnly]
  );
  const viewport = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(600);
  const live = follow && !query && !errorOnly;
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setHeight(el.clientHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    if (live) el.scrollTop = el.scrollHeight;

    setTop(el.scrollTop);
  }, [live, query, errorOnly, height, lines.length]);
  useLayoutEffect(() => {
    if ((query || errorOnly) && viewport.current) {
      viewport.current.scrollTop = 0;
      setTop(0);
    }
  }, [query, errorOnly]);
  const start = Math.max(0, Math.floor(top / rowHeight) - 12);
  const visible = lines.slice(
    start,
    start + Math.ceil(height / rowHeight) + 25
  );
  const download = async () => {
    setDownloadFailed(false);
    try {
      await downloadBlob(
        new Blob(
          data.lines.map((l) => formatConsoleLine(l) + '\n'),
          { type: 'text/plain;charset=utf-8' }
        ),
        run.name + '-' + run.dagRunId + '.log'
      );
    } catch {
      setDownloadFailed(true);
    }
  };
  const estimated = ts('Step or run time when line time is unavailable');
  return (
    <div className="flex h-full min-w-0 flex-col" data-testid="run-console">
      <div className="flex flex-wrap items-center gap-1 border-b bg-card px-2 py-1 text-xs">
        <label className="flex min-w-24 flex-1 items-center gap-2 px-1.5 text-muted-foreground">
          <Search size={14} />
          <input
            type="search"
            aria-label={ts('Search')}
            placeholder={ts('Search in loaded lines...')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-foreground"
          />
        </label>
        <span className="px-1 font-mono tabular-nums text-muted-foreground">
          {lines.length} / {data.lines.length}
        </span>
        {busy && <span role="status">{ts('Loading logs...')}</span>}
        <Button
          size="xs"
          variant={errorOnly ? 'secondary' : 'ghost'}
          aria-pressed={errorOnly}
          onClick={() => setErrorOnly(!errorOnly)}
        >
          {ts('Error')}
        </Button>
        <Button
          size="xs"
          variant={live ? 'secondary' : 'ghost'}
          aria-pressed={live}
          disabled={!!query || errorOnly}
          onClick={() => setFollow(!follow)}
        >
          <ArrowDownToLine />
          {ts('Live')}
        </Button>
        <Button
          size="xs"
          variant="ghost"
          aria-label={ts('Download full log')}
          title={ts('Download full log')}
          disabled={busy || !data.lines.length || !!data.unavailable.length}
          onClick={download}
        >
          <Download />
        </Button>
        {fileName && (
          <LogPageLink
            to={
              runLogPageURL({ fileName, holder: run, remoteNode }) +
              '&dock=console'
            }
          />
        )}
      </div>
      {(!!data.unavailable.length || downloadFailed) && (
        <div
          role="alert"
          className="flex items-center gap-2 border-b px-3 text-xs text-destructive"
        >
          <span className="truncate" title={data.unavailable.join(', ')}>
            {downloadFailed
              ? ts('Download failed')
              : ts('Some logs are unavailable') +
                ' · ' +
                data.unavailable.join(', ')}
          </span>
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              if (downloadFailed) void download();
              else {
                setBusy(true);
                setRetry((n) => n + 1);
              }
            }}
          >
            {ts('Retry')}
          </Button>
        </div>
      )}
      <div
        ref={viewport}
        role="region"
        aria-label={ts('Console')}
        tabIndex={0}
        className="min-h-0 flex-1 overflow-auto bg-background font-mono text-xs [overflow-anchor:none]"
        onScroll={(e) => {
          const box = e.currentTarget;
          setTop(box.scrollTop);
          if (!query && !errorOnly)
            setFollow(box.scrollHeight - box.clientHeight - box.scrollTop < 8);
        }}
      >
        {!lines.length ? (
          <div className="p-4 font-sans text-muted-foreground">
            {ts(
              busy
                ? 'Loading logs...'
                : query || errorOnly
                  ? 'No matches'
                  : active
                    ? 'Waiting for execution...'
                    : '<No log output>'
            )}
          </div>
        ) : (
          <div
            style={{
              height: lines.length * rowHeight,
              paddingTop: start * rowHeight,
            }}
            className="w-max min-w-full"
          >
            {visible.map((line, i) => {
              const date = new Date(line.time / 1000);
              const time = line.time
                ? date.toTimeString().slice(0, 8) +
                  '.' +
                  String(date.getMilliseconds()).padStart(3, '0')
                : '—';
              return (
                <div
                  key={start + i}
                  className="flex items-center gap-3 whitespace-pre px-3 hover:bg-muted/60"
                  style={{ height: rowHeight }}
                >
                  <span
                    className="select-none text-muted-foreground tabular-nums"
                    title={line.estimated ? estimated : date.toISOString()}
                  >
                    {line.estimated ? '~' : ' '}
                    {time}
                  </span>
                  <bdi
                    className="max-w-60 truncate font-medium text-primary"
                    title={line.source}
                  >
                    [{line.source}]
                  </bdi>
                  <span
                    className={
                      line.error ? 'text-destructive' : 'text-foreground'
                    }
                  >
                    {line.text}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
