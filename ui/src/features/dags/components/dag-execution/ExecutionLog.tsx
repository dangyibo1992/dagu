// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * ExecutionLog component displays the execution log for a DAG run.
 *
 * @module features/dags/components/dag-execution
 */
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  CircleAlert,
  Download,
  FileArchive,
  TriangleAlert,
} from 'lucide-react';
import { components, Status } from '../../../../api/v1/schema';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RefreshButton } from '@/components/ui/refresh-button';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { downloadFile } from '@/lib/download';
import { useSimpleToast } from '@/components/ui/simple-toast';
import { useConfig } from '../../../../contexts/ConfigContext';
import { useRemoteNode } from '../../../../contexts/RemoteNodeContext';
import { useRequestProject } from '../../../../contexts/ProjectContext';
import { useUserPreferences } from '../../../../contexts/UserPreference';
import { useQuery } from '../../../../hooks/api';
import { whenEnabled } from '../../../../hooks/queryUtils';
import { useDAGRunLogsSSE } from '../../../../hooks/useDAGRunLogsSSE';
import { AnsiLine, stripAnsi } from '@/lib/ansi';
import { parseSchedulerLogLine } from '@/lib/scheduler-log';
import LoadingIndicator from '@/components/ui/loading-indicator';
import { LogSearch } from './LogSearch';
import { ActivityLine, shortTimestamp } from './ActivityLine';
import LogPageSizeSelect from './LogPageSizeSelect';
import { I18nText } from '@/i18n/I18nText';
import { I18nProps } from '@/i18n/I18nProps';
import { useI18n } from '@/i18n/I18nProvider';
import { LogChunks } from './LogChunks';
import {
  awayKeys,
  distanceFromLiveEnd,
  lineAt,
  LogOrderToggle,
  useLogOrder,
} from './LogOrderToggle';
import { LogViewModeSwitch, type LogViewMode } from './LogViewModeSwitch';
import { ToggleButton, ToggleGroup } from '@/components/ui/toggle-group';

// Largest tail size streamed over SSE; larger page sizes fall back to REST
// polling so a live stream does not push very large payloads on every update.
const MAX_SSE_TAIL_LINES = 10000;
/** Distance from the bottom, in pixels, that still counts as following. */
const TAIL_THRESHOLD_PX = 4;

// Extended Log type with pagination fields
interface LogWithPagination {
  content: string;
  lineCount?: number;
  totalLines?: number;
  hasMore?: boolean;
  isEstimate?: boolean;
}

function calculateTotalPages(totalLines: number, pageSize: number): number {
  return Math.ceil(totalLines / pageSize);
}

/**
 * Props for the ExecutionLog component
 */
type Props = {
  /** DAG name or fileName */
  name: string;
  /** DAG-run ID of the execution */
  dagRunId: string;
  /** Full DAG-run details (optional) - used to determine if this is a sub DAG-run */
  dagRun?: components['schemas']['DAGRunDetails'];
  /**
   * Lines that ran before the run, such as the logs of the steps that it
   * reused. They scroll with the lines of the log: before them when the
   * oldest line is at the top, after them when the newest line is.
   */
  cachedLines?:
    | React.ReactNode
    | ((mode: 'activity' | 'raw') => React.ReactNode);
  /** Offers the Page View switch (default true). Without it only the tail shows. */
  pageView?: boolean;
  /** Controls of the host at the end of the toolbar, such as a link to the log page. */
  toolbarExtra?: React.ReactNode;
};

/**
 * ExecutionLog displays the log output for a DAG run
 * Fetches log data from the API and refreshes every 30 seconds
 */
function ExecutionLog({
  name,
  dagRunId,
  dagRun,
  cachedLines,
  pageView = true,
  toolbarExtra,
}: Props) {
  const { ts } = useI18n();
  const remoteNode = useRemoteNode();
  const project = useRequestProject();
  const config = useConfig();
  const { showToast } = useSimpleToast();
  const { preferences, updatePreference } = useUserPreferences();
  const [viewMode, setViewMode] = useState<LogViewMode>('tail');
  const { newestFirst, toggle: toggleOrder } = useLogOrder();
  const [pageSize, setPageSize] = useState(1000);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState<number | ''>(1);
  const [jumpToLine, setJumpToLine] = useState<number | ''>('');
  const [displayMode, setDisplayMode] = useState<'activity' | 'raw'>(
    'activity'
  );

  const [search, setSearch] = useState('');
  const [severity, setSeverity] = useState<'ERROR' | 'WARN'>();
  const [activeMatch, setActiveMatch] = useState(0);
  const clearSearch = useCallback(() => {
    setSearch('');
    setSeverity(undefined);
    setActiveMatch(0);
  }, []);

  const isRunning = dagRun?.status === Status.Running;
  const [isLiveMode, setIsLiveMode] = useState(isRunning);

  // Sync isLiveMode when run finishes
  useEffect(() => {
    if (!isRunning) {
      setIsLiveMode(false);
    }
  }, [isRunning]);

  // Following keeps the newest lines in view. Reading earlier lines pauses
  // it and holds the shown lines, since a live tail drops its oldest lines.
  const [following, setFollowing] = useState(true);
  // Lines held while reading, with the range they were read from.
  const [pausedData, setPausedData] = useState<{
    range: string;
    data: LogWithPagination;
  } | null>(null);
  // The range a reader moved through while the log was not live. There is
  // nothing to hold or resume, but their place is kept when lines change.
  const [readerAwayRange, setReaderAwayRange] = useState<string | null>(null);

  // The log stays mounted when the page moves to another run, which starts
  // again from its newest lines.
  const runKey = JSON.stringify([
    project,
    remoteNode,
    name,
    dagRunId,
    dagRun?.dagRunId,
  ]);
  const [shownRunKey, setShownRunKey] = useState(runKey);
  if (shownRunKey !== runKey) {
    setShownRunKey(runKey);
    clearSearch();
    setFollowing(true);
    setPausedData(null);
    setReaderAwayRange(null);
    setIsLiveMode(isRunning);
  }

  // Keep track of previous data to prevent flashing
  const [cachedData, setCachedData] = useState<LogWithPagination | null>(null);
  const [isNavigating, setIsNavigating] = useState(false);

  // Refs to track component state
  const isInitialLoad = useRef(true);
  const navigationTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const logContainerRef = useRef<HTMLDivElement>(null);

  // Determine if this is a sub dagRun - check both rootDAGRunId AND rootDAGRunName
  const isSubDAGRun =
    dagRun &&
    dagRun.rootDAGRunId &&
    dagRun.rootDAGRunName &&
    dagRun.rootDAGRunId !== dagRun.dagRunId;

  // SSE is used for tail mode with live updates (not supported for sub-DAG runs)
  const useSSE =
    viewMode === 'tail' &&
    isLiveMode &&
    !isSubDAGRun &&
    pageSize <= MAX_SSE_TAIL_LINES;
  const sseResult = useDAGRunLogsSSE(
    name,
    dagRunId,
    useSSE,
    pageSize,
    remoteNode
  );

  // Fall back to REST polling when SSE is unavailable or disconnected
  const usePolling =
    !useSSE || sseResult.shouldUseFallback || !sseResult.isConnected;

  // Build query params based on view mode
  const tail = viewMode === 'tail' ? pageSize : undefined;
  const offset =
    viewMode === 'page' ? (currentPage - 1) * pageSize + 1 : undefined;
  const limit = viewMode === 'page' ? pageSize : undefined;

  // SWR options: only poll when SSE is unavailable
  const swrOptions = React.useMemo(
    () => ({
      refreshInterval: usePolling && isLiveMode ? 2000 : 0,
      keepPreviousData: true,
      revalidateOnFocus: false,
      dedupingInterval: 1000,
    }),
    [isLiveMode, usePolling]
  );

  // Fetch sub-DAG-run log (only when isSubDAGRun is true)
  const subDAGQuery = useQuery(
    '/dag-runs/{name}/{dagRunId}/sub-dag-runs/{subDAGRunId}/log',
    whenEnabled(!!isSubDAGRun, {
      params: {
        query: {
          remoteNode,
          tail,
          offset,
          limit,
        },
        path: {
          name: dagRun?.rootDAGRunName as string,
          dagRunId: dagRun?.rootDAGRunId as string,
          subDAGRunId: dagRun?.dagRunId as string,
        },
      },
    }),
    swrOptions
  );

  // Fetch regular DAG-run log (only when isSubDAGRun is false)
  const dagRunQuery = useQuery(
    '/dag-runs/{name}/{dagRunId}/log',
    whenEnabled(!isSubDAGRun, {
      params: {
        query: {
          remoteNode,
          tail,
          offset,
          limit,
        },
        path: {
          name,
          dagRunId,
        },
      },
    }),
    swrOptions
  );

  // Use the appropriate query based on whether this is a sub-DAG-run
  const { data, isLoading, error, mutate } = isSubDAGRun
    ? subDAGQuery
    : dagRunQuery;

  // Don't copy this object. The effect below would see a new value on every
  // render and loop forever.
  const sseLogData: LogWithPagination | null =
    useSSE && sseResult.data ? sseResult.data.schedulerLog : null;

  // The live end of the log: the bottom when the oldest line is at the top,
  // the top when the newest line is.
  const scrollToLiveEnd = useCallback(() => {
    const container = logContainerRef.current;
    if (container) {
      container.scrollTop = newestFirst ? 0 : container.scrollHeight;
    }
  }, [newestFirst]);

  const latestData = (sseLogData || data || cachedData) as
    | LogWithPagination
    | null
    | undefined;
  const canFollow = viewMode === 'tail' && isLiveMode;
  const range = `${viewMode}:${pageSize}:${currentPage}`;

  const pauseFollowing = useCallback(() => {
    if (!canFollow) {
      setReaderAwayRange(range);
      return;
    }
    if (!following) return;
    setFollowing(false);
    setPausedData(latestData ? { range, data: latestData } : null);
  }, [canFollow, following, latestData, range]);

  const resumeFollowing = useCallback(() => {
    clearSearch();
    setPausedData(null);
    setViewMode('tail');
    setCurrentPage(1);
    setFollowing(true);
  }, [clearSearch]);

  // Switching how lines render keeps a live reader on the newest line but
  // leaves a finished log where its reader is. A finished log opens on its
  // newest lines and keeps following them until its reader moves.
  const followedDisplayMode = canFollow ? displayMode : undefined;
  const keepsReaderPlace = !isLiveMode && readerAwayRange === range;
  useLayoutEffect(() => {
    if (following && viewMode === 'tail' && !keepsReaderPlace) {
      scrollToLiveEnd();
    }
  }, [
    latestData?.content,
    followedDisplayMode,
    following,
    keepsReaderPlace,
    viewMode,
    scrollToLiveEnd,
  ]);

  // Handle data loading and navigation state
  useEffect(() => {
    const activeData = sseLogData || data;

    if (activeData) {
      setCachedData(activeData as LogWithPagination);
      setIsNavigating(false);
      isInitialLoad.current = false;

      if (navigationTimeoutRef.current) {
        clearTimeout(navigationTimeoutRef.current);
        navigationTimeoutRef.current = null;
      }
    }

    if (!isLoading && !activeData && cachedData && !isInitialLoad.current) {
      setIsNavigating(false);
    }
  }, [data, sseLogData, isLoading, cachedData]);

  // Track navigation state when view parameters change
  useEffect(() => {
    if (!isInitialLoad.current) {
      setIsNavigating(true);

      if (navigationTimeoutRef.current) {
        clearTimeout(navigationTimeoutRef.current);
      }

      navigationTimeoutRef.current = setTimeout(() => {
        setIsNavigating(false);
        navigationTimeoutRef.current = null;
      }, 3000);
    }

    return () => {
      if (navigationTimeoutRef.current) {
        clearTimeout(navigationTimeoutRef.current);
        navigationTimeoutRef.current = null;
      }
    };
  }, [viewMode, currentPage, pageSize]);

  // Keep the page-jump input in sync with the applied page
  useEffect(() => {
    setPageInput(currentPage);
  }, [currentPage]);

  function handleViewModeChange(mode: LogViewMode): void {
    if (mode === viewMode) return;
    setActiveMatch(0);
    setViewMode(mode);
    setCurrentPage(1);
  }

  function handlePageChange(newPage: number): void {
    setActiveMatch(0);
    setCurrentPage(newPage);
  }

  function handleJumpToLine(): void {
    if (
      jumpToLine === '' ||
      jumpToLine <= 0 ||
      jumpToLine > (cachedData?.totalLines || 0)
    ) {
      return;
    }

    clearSearch();
    const lineNum = jumpToLine;
    const targetPage = Math.ceil(lineNum / pageSize);

    setCurrentPage(targetPage);
    setViewMode('page');

    // Scroll to the line after DOM updates
    setTimeout(() => {
      const lineElements =
        logContainerRef.current?.querySelectorAll('[data-line-number]') ?? [];
      for (const element of lineElements) {
        const htmlElement = element as HTMLElement;
        const lineNumber = parseInt(
          htmlElement.getAttribute('data-line-number') || '0',
          10
        );
        if (lineNumber === lineNum) {
          htmlElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
          htmlElement.classList.add('bg-primary/20');
          setTimeout(() => {
            htmlElement.classList.remove('bg-primary/20');
          }, 2000);
          break;
        }
      }
    }, 500);
  }

  const handleDownload = useCallback(async () => {
    const endpoint = isSubDAGRun
      ? `${config.apiURL}/dag-runs/${dagRun?.rootDAGRunName}/${dagRun?.rootDAGRunId}/sub-dag-runs/${dagRun?.dagRunId}/log/download`
      : `${config.apiURL}/dag-runs/${name}/${dagRunId}/log/download`;

    const url = new URL(endpoint, window.location.origin);
    url.searchParams.set('remoteNode', remoteNode);
    if (project) url.searchParams.set('project', project);

    try {
      await downloadFile(url.toString(), `${name}-${dagRunId}-scheduler.log`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : ts('Could not request download'),
        { variant: 'error' }
      );
    }
  }, [
    config.apiURL,
    name,
    dagRunId,
    dagRun,
    isSubDAGRun,
    project,
    remoteNode,
    showToast,
    ts,
  ]);

  const handleDownloadStepLogs = useCallback(
    async (event: React.MouseEvent<HTMLButtonElement>) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const endpoint = isSubDAGRun
          ? `${config.apiURL}/dag-runs/${dagRun?.rootDAGRunName}/${dagRun?.rootDAGRunId}/sub-dag-runs/${dagRun?.dagRunId}/steps/log/download`
          : `${config.apiURL}/dag-runs/${name}/${dagRunId}/steps/log/download`;
        const url = new URL(endpoint, window.location.origin);
        url.searchParams.set('remoteNode', remoteNode);
        if (project) url.searchParams.set('project', project);
        const outcome = await downloadFile(
          url.toString(),
          `${name}-${dagRunId}-steps.zip`,
          'form'
        );
        // A browser saves out of sight; Dagu Desktop asked for the file.
        if (outcome === 'started') {
          showToast(ts('Download requested. Check your browser downloads.'), {
            variant: 'info',
          });
        }
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : ts('Could not request download'),
          { variant: 'error' }
        );
      } finally {
        button.disabled = false;
      }
    },
    [
      config.apiURL,
      name,
      dagRunId,
      dagRun,
      isSubDAGRun,
      project,
      remoteNode,
      showToast,
      ts,
    ]
  );

  // Prioritize lines held for the shown range, then SSE, REST, and cached data
  const heldData = pausedData?.range === range ? pausedData.data : null;
  const logData = (heldData || latestData) as LogWithPagination;
  // A tail of repeated lines can read the same after a line is added, so the
  // line count is compared too.
  const hasNewOutput =
    !!heldData &&
    (latestData?.content !== heldData.content ||
      latestData?.totalLines !== heldData.totalLines);

  const content = logData?.content || '';
  const lines = React.useMemo(() => {
    const list = content ? content.split('\n') : [];
    if (list[list.length - 1] === '') list.pop();
    return list;
  }, [content]);
  const activityLines = React.useMemo(
    () => lines.map(parseSchedulerLogLine),
    [lines]
  );
  const totals = React.useMemo(() => {
    const counts = { ERROR: 0, WARN: 0 };
    for (const { level } of activityLines) {
      if (level === 'ERROR' || level === 'WARN') counts[level]++;
    }
    return counts;
  }, [activityLines]);

  const term = search.trim();
  const matchIndexes = React.useMemo(() => {
    const matches: number[] = [];
    if (!term && !severity) return matches;
    const lower = term.toLowerCase();
    const includes = (text?: string) =>
      text && stripAnsi(text).toLowerCase().includes(lower);
    activityLines.forEach((line, index) => {
      if (severity && line.level !== severity) return;
      // Only search fields available in the selected view. Raw mode can
      // additionally find metadata omitted from the activity display.
      if (
        !term ||
        (displayMode === 'raw'
          ? includes(lines[index])
          : includes(line.message) ||
            includes(line.step) ||
            includes(line.details) ||
            includes(line.level) ||
            includes(shortTimestamp(line.timestamp)))
      ) {
        matches.push(index);
      }
    });
    return newestFirst ? matches.reverse() : matches;
  }, [term, severity, displayMode, activityLines, lines, newestFirst]);
  const highlightFor = (index: number) =>
    !severity || activityLines[index]?.level === severity
      ? term || undefined
      : undefined;
  const position = Math.min(activeMatch, matchIndexes.length - 1);
  const selectedIndex = matchIndexes[position];
  const centerMatch = useCallback(() => {
    if (selectedIndex === undefined) return;
    logContainerRef.current
      ?.querySelector('[data-log-chunk] > [aria-current="true"]')
      ?.scrollIntoView?.({ block: 'center', behavior: 'instant' });
  }, [selectedIndex]);
  useEffect(centerMatch, [
    centerMatch,
    displayMode,
    term,
    severity,
    range,
    newestFirst,
  ]);

  function goToMatch(direction: 1 | -1) {
    const count = matchIndexes.length;
    if (!count) return;
    pauseFollowing();
    if (count === 1) centerMatch();
    else setActiveMatch((position + direction + count) % count);
  }

  // Show loading indicator only on initial load
  if (isLoading && !cachedData && isInitialLoad.current) {
    return <LoadingIndicator />;
  }

  // Handle error state (but not 404 - that just means no log file exists yet)
  if (error && !logData) {
    const isNotFound = error.message?.includes('not found');
    if (!isNotFound) {
      return (
        <div
          role="alert"
          className="flex max-h-full items-start gap-2 overflow-auto rounded-md border bg-card p-3 text-xs"
        >
          <CircleAlert aria-hidden className="size-4 shrink-0 text-error" />
          <div className="min-w-0 break-words">
            <I18nText text={'Error loading log data:'} />{' '}
            {error.message || <I18nText text={'Unknown error'} />}
          </div>
          <RefreshButton
            description={ts('Reload logs')}
            className="ml-auto size-7"
            onRefresh={async () => {
              await mutate();
            }}
            isLoading={isLoading}
          />
        </div>
      );
    }
  }

  // Process log data
  const totalLines = logData?.totalLines || 0;
  const hasMore = logData?.hasMore || false;
  const isEstimate = logData?.isEstimate || false;

  // API may count trailing newline as extra line; use lines.length if within 1
  const effectiveTotalLines =
    !hasMore && totalLines - lines.length <= 1 ? lines.length : totalLines;

  const totalPages = calculateTotalPages(effectiveTotalLines, pageSize);
  const showNavigation = effectiveTotalLines > lines.length || hasMore;
  const shownCachedLines =
    typeof cachedLines === 'function' ? cachedLines(displayMode) : cachedLines;

  function handlePageJump(): void {
    if (pageInput === '' || !Number.isFinite(pageInput)) {
      return;
    }
    const page = Math.min(Math.max(Math.floor(pageInput), 1), totalPages);
    setPageInput(page);
    handlePageChange(page);
  }

  function getLineNumber(index: number): number {
    switch (viewMode) {
      case 'tail':
        return Math.max(1, effectiveTotalLines - lines.length + 1) + index;
      case 'page':
        return (currentPage - 1) * pageSize + index + 1;
    }
  }

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden rounded-lg border bg-card">
      {/* Controls for log navigation */}
      <div
        data-testid="execution-log-toolbar"
        className="@container/logbar flex shrink-0 flex-col gap-1 border-b bg-muted/40 px-1.5 py-1"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <ToggleGroup
            aria-label={ts('Log display')}
            className="max-w-full shrink-0 overflow-x-auto rounded-md border bg-card p-0.5"
          >
            <ToggleButton
              value="activity"
              groupValue={displayMode}
              onClick={() => setDisplayMode('activity')}
              className="h-6 rounded px-2 focus-visible:outline-offset-[-2px] aria-pressed:bg-foreground aria-pressed:text-background dark:aria-pressed:bg-foreground"
            >
              {ts('Activity')}
            </ToggleButton>
            <ToggleButton
              value="raw"
              groupValue={displayMode}
              onClick={() => setDisplayMode('raw')}
              className="h-6 rounded px-2 focus-visible:outline-offset-[-2px] aria-pressed:bg-foreground aria-pressed:text-background dark:aria-pressed:bg-foreground"
            >
              {ts('Raw')}
            </ToggleButton>
          </ToggleGroup>

          <LogOrderToggle newestFirst={newestFirst} onToggle={toggleOrder} />

          {showNavigation && (
            <>
              {pageView && (
                <LogViewModeSwitch
                  value={viewMode}
                  onChange={handleViewModeChange}
                  disabled={isNavigating}
                />
              )}

              <LogPageSizeSelect
                pageSize={pageSize}
                disabled={isNavigating}
                onPageSizeChange={(size) => {
                  setActiveMatch(0);
                  setPageSize(size);
                  setCurrentPage(1);
                }}
              />

              <span className="text-xs tabular-nums text-muted-foreground @max-[68rem]/logbar:sr-only">
                <I18nText
                  text="Showing {visible} of {total} lines"
                  values={{ visible: lines.length, total: effectiveTotalLines }}
                />{' '}
                {isEstimate ? <I18nText text={'(estimated)'} /> : ''}{' '}
                {hasMore ? <I18nText text={'(more available)'} /> : ''}
              </span>
            </>
          )}

          {(['ERROR', 'WARN'] as const).map((level) => {
            const count = totals[level];
            if (!count && severity !== level) return null;
            const label =
              level === 'ERROR'
                ? ts('Find errors in loaded lines')
                : ts('Find warnings in loaded lines');
            const Icon = level === 'ERROR' ? CircleAlert : TriangleAlert;
            return (
              <Button
                key={level}
                type="button"
                variant="outline"
                size="xs"
                aria-label={label}
                title={label}
                aria-pressed={severity === level}
                className="gap-1 px-1.5 tabular-nums aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background [&_svg]:size-3.5"
                onClick={() => {
                  pauseFollowing();
                  setSeverity(severity === level ? undefined : level);
                  setActiveMatch(0);
                }}
              >
                <Icon aria-hidden />
                <span className="@max-[64rem]/logbar:hidden">
                  {level === 'ERROR' ? ts('Errors') : ts('Warnings')}
                </span>
                {count}
              </Button>
            );
          })}
          <LogSearch
            value={search}
            active={!!term || !!severity}
            count={matchIndexes.length}
            position={position}
            onFocus={pauseFollowing}
            onChange={(value) => {
              pauseFollowing();
              setSearch(value);
              setActiveMatch(0);
            }}
            onClear={clearSearch}
            onNavigate={goToMatch}
          />
          <div className="ml-auto flex min-w-0 flex-wrap items-center gap-1.5">
            {displayMode === 'raw' && (
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground">
                  <I18nText text={'Wrap'} />
                </span>
                <Switch
                  aria-label={ts('Wrap')}
                  checked={preferences.logWrap}
                  onCheckedChange={(checked) =>
                    updatePreference('logWrap', checked)
                  }
                />
              </div>
            )}

            {/* Reload button */}
            <I18nProps>
              <RefreshButton
                onRefresh={async () => {
                  if (mutate) {
                    await mutate();
                  }
                }}
                isLoading={isNavigating || isLoading}
                description="Reload logs"
              />
            </I18nProps>

            {/* Download button */}
            <I18nProps>
              <Button
                size="icon-sm"
                variant="outline"
                onClick={handleDownload}
                disabled={isNavigating}
                title="Download full log"
              >
                <Download className="h-4 w-4" />
              </Button>
            </I18nProps>

            {/* Download step log archive */}
            <I18nProps>
              <Button
                size="icon-sm"
                variant="outline"
                onClick={handleDownloadStepLogs}
                disabled={isNavigating}
                title="Download step logs (ZIP)"
              >
                <FileArchive className="h-4 w-4" />
              </Button>
            </I18nProps>
            {toolbarExtra}

            {/* Live mode toggle - only visible when DAG is running */}
            {isRunning && (
              <Button
                size="xs"
                variant="outline"
                aria-pressed={isLiveMode}
                className="aria-pressed:bg-foreground aria-pressed:text-background"
                onClick={() => setIsLiveMode(!isLiveMode)}
              >
                <span
                  className={`inline-block w-2 h-2 rounded-full ${isLiveMode ? 'bg-current motion-safe:animate-pulse' : 'bg-muted-foreground'}`}
                />
                <I18nText text={'LIVE'} />
              </Button>
            )}
            {!following && (
              <>
                {hasNewOutput && (
                  <span role="status" className="text-xs text-muted-foreground">
                    <I18nText text={'New output available'} />
                  </span>
                )}
                <Button size="xs" onClick={resumeFollowing}>
                  {isRunning ? ts('Back to live') : ts('Show latest lines')}
                </Button>
              </>
            )}
          </div>
        </div>

        {/* The count is for screen readers: a view that shows all the lines
            has no visible count, and a partial view says so in the row. */}
        <span className="sr-only">
          <I18nText
            text={effectiveTotalLines === 1 ? '{count} line' : '{count} lines'}
            values={{ count: effectiveTotalLines }}
          />
        </span>

        {/* Page navigation controls */}
        {showNavigation && viewMode === 'page' && totalLines > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              onClick={() => handlePageChange(Math.max(1, currentPage - 1))}
              disabled={currentPage <= 1 || isNavigating}
            >
              <I18nText text={'Previous'} />
            </Button>
            <span className="flex items-center gap-1 text-xs">
              <I18nText text={'Page'} />
              <I18nProps>
                <Input
                  aria-label="Page"
                  type="number"
                  min={1}
                  max={totalPages}
                  value={pageInput}
                  onChange={(e) =>
                    setPageInput(
                      e.target.value === '' ? '' : Number(e.target.value)
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !isNavigating) {
                      handlePageJump();
                    }
                  }}
                  className="w-16 h-6 px-1 text-xs"
                  disabled={isNavigating}
                />
              </I18nProps>
              <I18nText text="of {total}" values={{ total: totalPages }} />
            </span>
            <Button
              size="sm"
              onClick={handlePageJump}
              disabled={
                isNavigating ||
                pageInput === '' ||
                (pageInput as number) < 1 ||
                (pageInput as number) > totalPages
              }
            >
              <I18nText text={'Go'} />
            </Button>
            <Button
              size="sm"
              onClick={() =>
                handlePageChange(Math.min(totalPages, currentPage + 1))
              }
              disabled={currentPage >= totalPages || isNavigating}
            >
              <I18nText text={'Next'} />
            </Button>
          </div>
        )}

        {/* A jump opens a page: a tail-only log has none. */}
        {showNavigation && pageView && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted-foreground">
              <I18nText text={'Jump to line:'} />
            </span>
            <Input
              type="number"
              min={1}
              aria-label={ts('Jump to line:')}
              max={effectiveTotalLines}
              value={jumpToLine}
              onChange={(e) =>
                setJumpToLine(
                  e.target.value === '' ? '' : Number(e.target.value)
                )
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (
                    !isNavigating &&
                    jumpToLine !== '' &&
                    (jumpToLine as number) >= 1 &&
                    (jumpToLine as number) <= effectiveTotalLines
                  ) {
                    handleJumpToLine();
                  }
                }
              }}
              className="w-20 h-7 text-xs"
              disabled={isNavigating}
            />
            <Button
              size="sm"
              onClick={handleJumpToLine}
              disabled={
                isNavigating ||
                jumpToLine === '' ||
                (jumpToLine as number) < 1 ||
                (jumpToLine as number) > effectiveTotalLines
              }
            >
              <I18nText text={'Go'} />
            </Button>
          </div>
        )}
      </div>

      <div
        ref={logContainerRef}
        role="region"
        aria-label={ts('Run log')}
        tabIndex={0}
        onWheel={(event) => {
          // Reading away from the live end pauses the follow.
          if (newestFirst ? event.deltaY > 0 : event.deltaY < 0) {
            pauseFollowing();
          }
        }}
        onPointerDown={pauseFollowing}
        onTouchStart={pauseFollowing}
        onKeyDown={(event) => {
          if (awayKeys(newestFirst).includes(event.key)) {
            pauseFollowing();
          }
        }}
        onScroll={(event) => {
          if (
            distanceFromLiveEnd(event.currentTarget, newestFirst) >
            TAIL_THRESHOLD_PX
          ) {
            pauseFollowing();
          }
        }}
        aria-busy={isNavigating || isLoading}
        className="@container/runlog relative min-h-0 flex-1 overflow-auto overscroll-contain bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&_mark]:bg-foreground/15 [&_mark]:text-foreground"
      >
        {isNavigating && (
          <div className="absolute inset-0 bg-black/20 flex items-center justify-center z-10 pointer-events-none">
            <div className="bg-card rounded-lg p-2">
              <Spinner className="size-5 text-primary" />
            </div>
          </div>
        )}
        {!newestFirst && shownCachedLines}
        {!content && (
          <p role="status" className="px-4 py-8 text-sm text-muted-foreground">
            {isRunning
              ? ts('Waiting for output...')
              : ts('No output recorded.')}
          </p>
        )}
        {displayMode === 'activity' ? (
          <div>
            <LogChunks
              count={activityLines.length}
              renderLine={(row) => {
                const index = lineAt(row, activityLines.length, newestFirst);
                return (
                  <ActivityLine
                    key={getLineNumber(index)}
                    line={activityLines[index]!}
                    lineNumber={getLineNumber(index)}
                    current={index === selectedIndex}
                    highlight={highlightFor(index)}
                  />
                );
              }}
            />
          </div>
        ) : (
          <pre
            className={`py-1 font-mono text-[13px] leading-5 text-foreground log-content ${preferences.logWrap ? '' : 'min-w-max'}`}
          >
            <LogChunks
              count={lines.length}
              renderLine={(row) => {
                const index = lineAt(row, lines.length, newestFirst);
                const line = lines[index];
                return (
                  <div
                    key={row}
                    aria-current={index === selectedIndex || undefined}
                    className="group/line flex pr-2 hover:bg-muted/60 aria-current:bg-muted"
                  >
                    <span
                      className="sticky left-0 z-10 mr-3 min-w-12 shrink-0 select-none border-r bg-muted px-2 py-0.5 text-right text-xs leading-5 tabular-nums text-muted-foreground group-aria-current/line:bg-foreground group-aria-current/line:text-background"
                      data-line-number={getLineNumber(index)}
                    >
                      {getLineNumber(index)}
                    </span>
                    <span
                      className={`grow select-text cursor-text py-0.5 ${preferences.logWrap ? 'min-w-0 whitespace-pre-wrap break-all' : 'whitespace-pre'}`}
                    >
                      {line ? (
                        <AnsiLine text={line} highlight={highlightFor(index)} />
                      ) : (
                        ' '
                      )}
                    </span>
                  </div>
                );
              }}
            />
          </pre>
        )}
        {newestFirst && shownCachedLines}
      </div>
    </div>
  );
}

export default ExecutionLog;
