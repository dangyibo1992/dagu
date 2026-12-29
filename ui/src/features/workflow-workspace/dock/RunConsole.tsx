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
import { Download, Search, WrapText } from 'lucide-react';
import { nodesByStep } from '../data/runFacts';
import { LogFollowButton } from './LogFollowButton';
import { useDockHidden } from './FreezeWhenHidden';
import { useConsoleWindow } from './useConsoleWindow';
import { LogPageLink, runLogPageURL } from '../step/StepLogPane';
import { Spinner } from '@/components/ui/spinner';
import { Button } from '@/components/ui/button';
import { useUserPreferences } from '@/contexts/UserPreference';
import { useRemoteNode } from '@/contexts/RemoteNodeContext';
import { useClient } from '@/hooks/api';
import { useI18n } from '@/i18n/I18nProvider';
import { seriesInk } from '@/lib/seriesPalette';
import { downloadBlob } from '@/lib/download';
import { isRunActive } from '@/features/visual-editor/run/stepRunInfo';
import type { ApiDAGRunDetails as Run } from '../contracts';
import {
  ConsoleSession,
  formatConsoleLine,
  type Snapshot,
  type Entry,
} from './consoleSession';

function WorkflowEvent({
  lines,
  index,
  narrow,
  label,
  ink,
}: {
  lines: Entry[];
  index: number;
  narrow: boolean;
  label: string;
  ink?: string;
}) {
  const { runId, prefix } = lines[index]!.event!;
  // Use the entire filtered list, including neighbours outside the virtual window.
  const above = !narrow && lines[index - 1]?.event?.runId === runId;
  const below = !narrow && lines[index + 1]?.event?.runId === runId;
  const part = above ? (below ? 'middle' : 'last') : below ? 'first' : 'single';
  const title = prefix + label;
  return (
    <span
      role="img"
      aria-label={title}
      title={title}
      data-event-part={part}
      className="relative flex min-h-[22px] min-w-0 items-start gap-2 self-stretch ps-[9px] text-muted-foreground"
    >
      {(above || below) && (
        <span
          aria-hidden
          className={
            'absolute start-[9px] w-px bg-current/45 ' +
            (above ? 'top-0 ' : 'top-[11px] ') +
            (below ? 'bottom-0' : 'h-[11px]')
          }
        />
      )}
      <span
        aria-hidden
        className={
          'mt-[11px] h-px shrink-0 ' +
          (part === 'middle' ? 'w-[7px] bg-current/50' : 'w-3.5 bg-current/80')
        }
      />
      {prefix && (
        <bdi className={`truncate ${ink ?? ''}`}>
          {prefix.replace(/\s*\/\s*$/, '')}
        </bdi>
      )}
    </span>
  );
}

const empty: Snapshot = { lines: [], unavailable: [], trimmed: false };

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
  const {
    preferences: { logWrap: wrap },
    updatePreference,
  } = useUserPreferences();
  const [downloadFailed, setDownloadFailed] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const exportRequest = useRef<AbortController | null>(null);
  useEffect(() => () => exportRequest.current?.abort(), []);
  const hidden = useDockHidden();
  const [background, setBackground] = useState(document.hidden);
  useEffect(() => {
    const update = () => setBackground(document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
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
    if (hidden || background) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number | undefined;
    const update = async () => {
      const result = await session.refresh(
        latest.current,
        signal,
        (partial) => {
          setBusy(true);
          setData(partial);
        }
      );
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
  }, [session, active, retry, hidden, background]);
  const query = useDeferredValue(search.trim().toLowerCase());
  const lines = useMemo(
    () =>
      !errorOnly && !query
        ? data.lines
        : data.lines.filter(
            (line) =>
              (!errorOnly || line.error) &&
              (!query ||
                line.text.toLowerCase().includes(query) ||
                line.source.toLowerCase().includes(query))
          ),
    [data, query, errorOnly]
  );
  // Assign from the run, never from arrival order or the filtered window.
  const stageColors = useMemo(() => {
    const colors = new Map<string, string>();
    for (const name of nodesByStep(run).keys()) {
      colors.set(name, seriesInk(colors.size));
    }
    return colors;
  }, [run]);
  const live = follow && !query && !errorOnly;
  const { viewport, setTop, narrow, start, visible, height, paddingTop } =
    useConsoleWindow(lines, wrap, live, query, errorOnly);

  const download = async () => {
    if (downloading || busy || data.unavailable.length) return;
    const controller = new AbortController();
    exportRequest.current = controller;
    setDownloading(true);
    setDownloadFailed(false);
    try {
      // Filters affect the view only. Re-read discarded pages on demand.
      const snapshot =
        data.trimmed || active
          ? await new ConsoleSession(client, remoteNode, null).refresh(
              run,
              controller.signal
            )
          : data;
      if (controller.signal.aborted) return;
      if (snapshot.unavailable.length || !snapshot.lines.length) throw Error();
      await downloadBlob(
        new Blob(
          snapshot.lines.map((l) => formatConsoleLine(l) + '\n'),
          { type: 'text/plain;charset=utf-8' }
        ),
        run.name + '-' + run.dagRunId + '.log'
      );
    } catch {
      if (!controller.signal.aborted) setDownloadFailed(true);
    } finally {
      if (!controller.signal.aborted) setDownloading(false);
    }
  };
  const estimated = ts('Step or run time when line time is unavailable');
  return (
    <div
      className="flex h-full min-h-0 min-w-0 flex-col"
      data-testid="run-console"
    >
      <div className="flex flex-wrap items-center gap-1 border-b bg-card px-2 py-1 text-xs">
        <span className="border-r px-2 font-medium">{ts('Full run')}</span>
        <label className="flex h-7 min-w-28 flex-1 items-center gap-2 rounded-md px-1.5 text-muted-foreground focus-within:ring-1 focus-within:ring-ring">
          <Search size={14} />
          <input
            type="search"
            aria-label={ts('Search')}
            placeholder={ts('Search in loaded lines...')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-foreground outline-none"
          />
        </label>
        <span className="whitespace-nowrap px-1 font-mono tabular-nums text-muted-foreground">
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
        <LogFollowButton
          active={active}
          following={follow}
          disabled={!!query || errorOnly}
          onFollow={setFollow}
          viewport={viewport}
        />
        <Button
          size="xs"
          variant={wrap ? 'secondary' : 'ghost'}
          aria-label={ts('Wrap lines')}
          title={ts('Wrap lines')}
          aria-pressed={wrap}
          onClick={() => updatePreference('logWrap', !wrap)}
        >
          <WrapText />
        </Button>
        <Button
          size="xs"
          variant="ghost"
          aria-label={ts('Download full log')}
          title={ts('Download full log')}
          disabled={
            downloading ||
            busy ||
            !data.lines.length ||
            !!data.unavailable.length
          }
          aria-busy={downloading}
          onClick={download}
        >
          {downloading ? <Spinner /> : <Download />}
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
      {data.trimmed && (
        <div className="border-b bg-muted/40 px-3 py-1 text-xs text-muted-foreground">
          {ts(
            'Only recent lines are shown and searched. Download the full log for earlier output.'
          )}
        </div>
      )}
      {(!!data.unavailable.length || downloadFailed) && (
        <div
          role="alert"
          className="flex items-center gap-2 border-b px-3 text-xs text-destructive"
        >
          <span className="truncate" title={data.unavailable.join(', ')}>
            {downloadFailed && !data.unavailable.length
              ? ts('Download failed')
              : ts('Some logs are unavailable') +
                ' · ' +
                data.unavailable.join(', ')}
          </span>
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              if (downloadFailed && !data.unavailable.length) void download();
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
        className="min-h-0 flex-1 overflow-auto console-log bg-background font-mono text-xs [overflow-anchor:none]"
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
          <div style={{ height, paddingTop }} className="w-full">
            {visible.map((line, i) => {
              const ink = line.stage && stageColors.get(line.stage);
              const date = new Date(line.time / 1000);
              const time = line.time
                ? date.toTimeString().slice(0, 8) +
                  '.' +
                  String(date.getMilliseconds()).padStart(3, '0')
                : '—';
              return (
                <div
                  key={start + i}
                  data-line-index={start + i}
                  className={
                    'grid items-start gap-x-3 px-3 leading-[22px] hover:bg-muted/60 ' +
                    (narrow
                      ? 'grid-cols-[13ch_minmax(0,1fr)]'
                      : 'grid-cols-[13ch_min(22%,18ch)_minmax(0,1fr)]')
                  }
                >
                  <span
                    className="select-none whitespace-pre text-muted-foreground tabular-nums"
                    title={line.estimated ? estimated : date.toISOString()}
                  >
                    {line.estimated ? '~' : ' '}
                    {time}
                  </span>
                  {line.event ? (
                    <WorkflowEvent
                      lines={lines}
                      index={start + i}
                      narrow={narrow}
                      label={ts('Workflow event')}
                      ink={ink || undefined}
                    />
                  ) : (
                    <bdi
                      className={
                        'my-0.5 w-fit max-w-full truncate border-s-[3px] px-1.5 leading-[18px] ' +
                        (ink
                          ? 'rounded-e-sm border-current bg-current/8 dark:bg-transparent font-semibold ' +
                            ink
                          : 'border-transparent text-muted-foreground')
                      }
                      title={line.source}
                    >
                      {line.source}
                    </bdi>
                  )}
                  <span
                    className={
                      'min-h-[22px] ' +
                      (narrow ? 'col-span-2 ' : '') +
                      (wrap
                        ? 'whitespace-pre-wrap [overflow-wrap:anywhere] '
                        : 'whitespace-pre ') +
                      (line.error ? 'text-destructive' : 'text-foreground')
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
