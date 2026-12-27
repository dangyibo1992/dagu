// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import SearchResult from '@/features/search/components/SearchResult';
import { useInfinite } from '@/hooks/api';
import {
  ArrowDown,
  BookOpen,
  FileSearch,
  Folder,
  Search as SearchIcon,
  Server,
  TriangleAlert,
  Workflow,
  X,
} from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { getQueryErrorMessage, getQueryErrorStatus } from '@/lib/queryErrors';
import React, { useEffect, useMemo, useRef } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { ToggleButton, ToggleGroup } from '@/components/ui/toggle-group';
import { components } from '@/api/v1/schema';
import { AppBarContext } from '../../contexts/AppBarContext';
import { useRequestProject } from '../../contexts/ProjectContext';
import { useSearchState } from '../../contexts/SearchStateContext';
import {
  workspaceSelectionKey,
  workspaceSelectionQuery,
} from '../../lib/workspace';
import Title from '@/components/ui/title';
import { I18nText } from '@/i18n/I18nText';
import { I18nProps } from '@/i18n/I18nProps';
import { useI18n } from '@/i18n/I18nProvider';

type SearchScope = 'dags' | 'wiki';
type DagResult = components['schemas']['DAGSearchPageItem'];
type WikiPageResult = components['schemas']['WikiPageSearchPageItem'];
type SearchPageResult = DagResult | WikiPageResult;

type SearchFilters = {
  searchVal: string;
  scope: SearchScope;
};

type SearchFeedPanelProps = {
  title: string;
  query: string;
  hasResults: boolean;
  resultCount: number;
  isLoading: boolean;
  initialErrorMessage: string | null;
  loadMoreErrorMessage: string | null;
  emptyMessage: string;
  hasMore: boolean;
  isLoadingMore: boolean;
  onLoadMore: () => void;
  onRetryLoadMore: () => void;
  sentinelRef: React.RefObject<HTMLDivElement | null>;
  children: (compact: boolean) => React.ReactNode;
};

type SearchFeedProps = {
  query: string;
  remoteNode: string;
  workspaceQuery: ReturnType<typeof workspaceSelectionQuery>;
};

type SearchFeedPage = {
  results?: SearchPageResult[];
  hasMore?: boolean;
  nextCursor?: string;
};

type CursorSearchFeedProps<T extends SearchPageResult> = SearchFeedProps & {
  endpoint: '/search/dags' | '/search/wiki';
  title: string;
  emptyMessage: string;
  unavailableMessage?: string;
  renderResults: (results: T[], compact: boolean) => React.ReactNode;
};

function parseScope(value: string | null): SearchScope {
  return value === 'wiki' || value === 'docs' ? 'wiki' : 'dags';
}

function buildSearchParams(
  filters: SearchFilters,
  current: URLSearchParams
): URLSearchParams {
  const params = new URLSearchParams(current);
  params.delete('q');
  params.delete('scope');
  const query = filters.searchVal.trim();

  if (query) {
    params.set('q', query);
    params.set('scope', filters.scope);
    return params;
  }

  if (filters.scope !== 'dags') {
    params.set('scope', filters.scope);
  }

  return params;
}

function useAutoLoadMore(
  sentinelRef: React.RefObject<HTMLDivElement | null>,
  enabled: boolean,
  onLoadMore: () => void
) {
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !enabled) {
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          onLoadMore();
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [enabled, onLoadMore, sentinelRef]);
}

function SearchFeedPanel({
  title,
  query,
  hasResults,
  resultCount,
  isLoading,
  initialErrorMessage,
  loadMoreErrorMessage,
  emptyMessage,
  hasMore,
  isLoadingMore,
  onLoadMore,
  onRetryLoadMore,
  sentinelRef,
  children,
}: SearchFeedPanelProps) {
  const { ts } = useI18n();
  const [compact, setCompact] = React.useState(false);
  if (!hasResults) {
    const pending = isLoading && !initialErrorMessage && !!query;
    return (
      <div
        className="flex flex-col items-center gap-2 rounded-lg border border-dashed bg-muted/15 px-4 py-10 text-center text-sm"
        role={initialErrorMessage ? 'alert' : 'status'}
      >
        {initialErrorMessage ? (
          <TriangleAlert className="size-5" aria-hidden />
        ) : pending ? (
          <Spinner />
        ) : (
          <FileSearch className="size-5 text-muted-foreground" aria-hidden />
        )}
        <p className="max-w-full font-medium [overflow-wrap:anywhere]">
          {!query
            ? ts('Enter a search term and press Enter or click Search')
            : (initialErrorMessage ??
              (pending
                ? ts('Searching {type}...', { type: title })
                : emptyMessage))}
        </p>
        {initialErrorMessage ? (
          <Button
            size="sm"
            variant="outline"
            onClick={onRetryLoadMore}
            disabled={isLoading}
          >
            {ts('Retry')}
          </Button>
        ) : query && !pending ? (
          <p className="max-w-full text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {ts('Try a shorter term or switch the search scope.')}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
          <h2 className="text-sm font-semibold">{title}</h2>
          <span role="status" className="text-xs text-muted-foreground">
            {ts(
              resultCount === 1 && !hasMore
                ? '{count} result'
                : '{count} results',
              { count: `${resultCount}${hasMore ? '+' : ''}` }
            )}
          </span>
          <bdi
            className="max-w-56 truncate rounded bg-muted px-1.5 py-0.5 font-mono text-xs"
            title={query}
          >
            {query}
          </bdi>
        </div>
        <Button
          size="sm"
          variant="outline"
          aria-pressed={compact}
          data-testid="search-compact"
          onClick={() => setCompact(!compact)}
          className="h-7 text-xs aria-pressed:bg-foreground aria-pressed:text-background"
        >
          {ts('Matching lines only')}
        </Button>
      </div>
      {children(compact)}

      {loadMoreErrorMessage && (
        <div className="flex flex-col items-center gap-3">
          <div
            role="alert"
            className="max-w-full text-sm text-destructive [overflow-wrap:anywhere]"
          >
            {loadMoreErrorMessage}
          </div>
          <Button
            variant="outline"
            onClick={() => {
              onRetryLoadMore();
            }}
            disabled={isLoadingMore}
          >
            {isLoadingMore ? (
              <I18nText text={'Retrying...'} />
            ) : (
              <I18nText text={'Retry load more'} />
            )}
          </Button>
        </div>
      )}

      {hasMore && !loadMoreErrorMessage && (
        <div className="flex flex-col items-center gap-3">
          <Button
            variant="outline"
            onClick={() => {
              onLoadMore();
            }}
            disabled={isLoadingMore}
          >
            {isLoadingMore ? (
              <I18nText text={'Loading...'} />
            ) : (
              <I18nText text={'Load more'} />
            )}
          </Button>
          <div ref={sentinelRef} className="h-4 w-full" />
        </div>
      )}

      {!hasMore && (
        <div className="mb-6 text-center text-xs text-muted-foreground">
          <I18nText text={'End of results'} />
        </div>
      )}
    </div>
  );
}

function CursorSearchFeed<T extends SearchPageResult>({
  endpoint,
  title,
  emptyMessage,
  unavailableMessage,
  query,
  remoteNode,
  workspaceQuery,
  renderResults,
}: CursorSearchFeedProps<T>) {
  const sentinelRef = useRef<HTMLDivElement>(null);
  const { ts } = useI18n();
  // A node of an earlier version with projects on refuses the project
  // parameter on search; it searches its default project without it.
  const [refusingNode, setRefusingNode] = React.useState<string | null>(null);
  const project = useRequestProject();
  // A legacy server only searches the default project. Never silently send
  // another project's query to it.
  const canFallback = !project || project.toLowerCase() === 'default';
  const projectRefused = canFallback && refusingNode === remoteNode;
  const { data, error, isLoading, isValidating, setSize, mutate } = useInfinite(
    endpoint,
    (pageIndex, previousPage: SearchFeedPage | null) => {
      if (!query) {
        return null;
      }
      if (previousPage && !previousPage.hasMore) {
        return null;
      }

      return {
        params: {
          query: {
            remoteNode,
            q: query,
            cursor: pageIndex === 0 ? undefined : previousPage?.nextCursor,
            ...workspaceQuery,
            // The DAG and Wiki pages open the selected project's items, so
            // the page searches that project alone, on this server and on
            // remote nodes; the default one while projects are off here.
            // Servers with projects off ignore the parameter; an older
            // remote node refuses it and is asked again without it, which
            // null asks for (see withProject).
            project: projectRefused ? (null as never) : project || 'default',
          },
        },
      };
    },
    {
      revalidateIfStale: false,
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      revalidateFirstPage: false,
    }
  );

  const refusesProject = getQueryErrorMessage(error, '').includes(
    'does not take the project parameter'
  );
  useEffect(() => {
    if (canFallback && !projectRefused && refusesProject) {
      setRefusingNode(remoteNode);
    }
  }, [canFallback, refusesProject, projectRefused, remoteNode]);

  const pages = (data ?? []) as SearchFeedPage[];
  const results = pages
    .flatMap((page) => page.results ?? [])
    .filter(
      (result) =>
        (result.project || 'default').toLowerCase() ===
        (project || 'default').toLowerCase()
    ) as T[];
  const hasResults = results.length > 0;
  const lastPage = pages[pages.length - 1];
  const hasMore = lastPage?.hasMore ?? false;
  const isLoadingMore = isValidating && pages.length > 0;
  const errorMessage = !error
    ? null
    : getQueryErrorStatus(error) === 403 && unavailableMessage
      ? unavailableMessage
      : refusesProject
        ? ts('This server cannot search the selected project.')
        : getQueryErrorMessage(error, ts('Search failed. Try again.'));
  const initialErrorMessage = hasResults ? null : errorMessage;
  const loadMoreErrorMessage = hasResults ? errorMessage : null;

  const loadMoreResults = React.useCallback(() => {
    if (!query || !hasMore || isLoadingMore || loadMoreErrorMessage) {
      return;
    }
    void setSize((current) => current + 1);
  }, [hasMore, isLoadingMore, loadMoreErrorMessage, query, setSize]);

  const retryLoadMore = React.useCallback(() => {
    void mutate();
  }, [mutate]);

  useAutoLoadMore(
    sentinelRef,
    !!query && hasMore && !loadMoreErrorMessage,
    loadMoreResults
  );

  return (
    <SearchFeedPanel
      title={title}
      query={query}
      hasResults={hasResults}
      resultCount={results.length}
      isLoading={isLoading}
      initialErrorMessage={initialErrorMessage}
      loadMoreErrorMessage={loadMoreErrorMessage}
      emptyMessage={emptyMessage}
      hasMore={hasMore}
      isLoadingMore={isLoadingMore}
      onLoadMore={loadMoreResults}
      onRetryLoadMore={retryLoadMore}
      sentinelRef={sentinelRef}
    >
      {(compact) => renderResults(results, compact)}
    </SearchFeedPanel>
  );
}

function DAGSearchFeed({ query, remoteNode, workspaceQuery }: SearchFeedProps) {
  return (
    <I18nProps>
      <CursorSearchFeed<DagResult>
        endpoint="/search/dags"
        title="Workflows"
        emptyMessage="No workflows found"
        query={query}
        remoteNode={remoteNode}
        workspaceQuery={workspaceQuery}
        renderResults={(results, compact) => (
          <SearchResult
            type="dag"
            compact={compact}
            query={query}
            results={results}
            workspaceQuery={workspaceQuery}
          />
        )}
      />
    </I18nProps>
  );
}

function WikiSearchFeed({
  query,
  remoteNode,
  workspaceQuery,
}: SearchFeedProps) {
  return (
    <I18nProps>
      <CursorSearchFeed<WikiPageResult>
        endpoint="/search/wiki"
        title="Wiki"
        emptyMessage="No Wiki pages found"
        unavailableMessage="Wiki page management is not available on this server."
        query={query}
        remoteNode={remoteNode}
        workspaceQuery={workspaceQuery}
        renderResults={(results, compact) => (
          <SearchResult
            compact={compact}
            type="wiki"
            query={query}
            results={results}
          />
        )}
      />
    </I18nProps>
  );
}

function Search() {
  const [, setSearchParams] = useSearchParams();
  const location = useLocation();
  const appBarContext = React.useContext(AppBarContext);
  const { setTitle } = appBarContext;
  const { ts, t } = useI18n();
  const project = useRequestProject();

  React.useEffect(() => {
    setTitle(ts('Search'));
  }, [setTitle, ts]);
  const searchState = useSearchState();
  const remoteKey = appBarContext.selectedRemoteNode || 'local';
  const workspaceSelection = appBarContext.workspaceSelection;
  const workspaceQuery = useMemo(
    () => workspaceSelectionQuery(workspaceSelection),
    [workspaceSelection]
  );
  const workspaceKey = workspaceSelectionKey(workspaceSelection);
  const searchStateScope = JSON.stringify({
    remoteNode: remoteKey,
    project,
    workspace: workspaceKey,
  });
  const inputRef = useRef<HTMLInputElement>(null);
  const hydratedScopeRef = useRef<string | null>(null);

  const queryParams = useMemo(
    () => new URLSearchParams(location.search),
    [location.search]
  );

  const currentFilters = useMemo<SearchFilters>(
    () => ({
      searchVal: queryParams.get('q') || '',
      scope: parseScope(queryParams.get('scope')),
    }),
    [queryParams]
  );

  const [searchVal, setSearchVal] = React.useState(currentFilters.searchVal);

  useEffect(() => {
    setSearchVal(currentFilters.searchVal);
  }, [currentFilters.searchVal, searchStateScope]);

  useEffect(() => {
    const hasUrlState = queryParams.has('q') || queryParams.has('scope');
    if (hydratedScopeRef.current !== searchStateScope) {
      hydratedScopeRef.current = searchStateScope;
      const stored = searchState.readState<SearchFilters>(
        'searchPage',
        searchStateScope
      );

      if (!hasUrlState && stored) {
        setSearchParams(buildSearchParams(stored, queryParams), {
          replace: true,
        });
        return;
      }
    }

    searchState.writeState('searchPage', searchStateScope, currentFilters);
  }, [
    currentFilters,
    queryParams,
    searchState,
    searchStateScope,
    setSearchParams,
  ]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const syncFilters = React.useCallback(
    (next: SearchFilters, replace = false) => {
      setSearchParams(buildSearchParams(next, queryParams), { replace });
    },
    [queryParams, setSearchParams]
  );

  const onSubmit = React.useCallback(
    (value: string) => {
      syncFilters(
        {
          searchVal: value.trim(),
          scope: currentFilters.scope,
        },
        false
      );
    },
    [currentFilters.scope, syncFilters]
  );

  const submittedQuery = currentFilters.searchVal.trim();
  const resultsRef = useRef<HTMLDivElement>(null);
  const clear = () => {
    setSearchVal('');
    if (submittedQuery) onSubmit('');
    inputRef.current?.focus();
  };
  const focusResult = (direction: number) => {
    const links = resultsRef.current?.querySelectorAll<HTMLAnchorElement>(
      '[data-search-result]'
    );
    if (!links?.length) return;
    const index = Array.from(links).findIndex(
      (link) => link === document.activeElement
    );
    if (index + direction < 0) inputRef.current?.focus();
    else links[index + direction]?.focus();
  };
  const Feed = currentFilters.scope === 'wiki' ? WikiSearchFeed : DAGSearchFeed;

  return (
    <div className="min-w-0 space-y-3">
      <header className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <Title className="text-[20px] leading-7">{ts('Search')}</Title>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {project && (
            <span className="max-w-full [overflow-wrap:anywhere]">
              {ts('Project')}{' '}
              <bdi className="font-mono text-foreground">{project}</bdi>
            </span>
          )}
          {remoteKey !== 'local' && (
            <span className="inline-flex max-w-full items-center gap-1">
              <Server className="size-3 shrink-0" aria-hidden />
              <bdi className="[overflow-wrap:anywhere]">{remoteKey}</bdi>
            </span>
          )}
          <span className="inline-flex max-w-full items-center gap-1">
            <Folder className="size-3 shrink-0" aria-hidden />
            <bdi className="[overflow-wrap:anywhere]">
              {workspaceQuery.workspace === 'all'
                ? ts('All workspaces')
                : workspaceQuery.workspace === 'default'
                  ? t('common.defaultWorkspace')
                  : workspaceQuery.workspace}
            </bdi>
          </span>
        </div>
      </header>
      <div className="flex flex-col gap-2 rounded-lg border bg-card p-2 md:flex-row md:items-center">
        <ToggleGroup aria-label={ts('Search scope')} className="shrink-0">
          {(['dags', 'wiki'] as const).map((scope) => {
            const Icon = scope === 'dags' ? Workflow : BookOpen;
            return (
              <ToggleButton
                key={scope}
                value={scope}
                groupValue={currentFilters.scope}
                className="flex-1 gap-1.5 whitespace-nowrap md:flex-none aria-pressed:bg-foreground aria-pressed:text-background"
                onClick={() => {
                  if (scope !== currentFilters.scope)
                    syncFilters({ ...currentFilters, scope });
                }}
              >
                <Icon aria-hidden className="size-3.5 shrink-0" />
                {scope === 'dags' ? ts('Workflows') : ts('Wiki')}
              </ToggleButton>
            );
          })}
        </ToggleGroup>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <SearchIcon
              aria-hidden
              className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              ref={inputRef}
              aria-label={ts('Search text...')}
              placeholder={ts('Search text...')}
              aria-describedby="search-keys"
              className="pl-8 pr-9 [&::-webkit-search-cancel-button]:appearance-none"
              value={searchVal}
              onChange={(event) => setSearchVal(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Escape') {
                  event.preventDefault();
                  clear();
                }
                if (event.key === 'Enter') {
                  event.preventDefault();
                  onSubmit(searchVal);
                }
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  focusResult(1);
                }
              }}
            />
            {(searchVal || submittedQuery) && (
              <Button
                size="icon-sm"
                variant="ghost"
                className="absolute right-1 top-1/2 -translate-y-1/2"
                aria-label={ts('Clear search (Esc)')}
                title={ts('Clear search (Esc)')}
                onClick={clear}
              >
                <X className="size-4" aria-hidden />
              </Button>
            )}
          </div>
          <Button
            disabled={!searchVal.trim() && !submittedQuery}
            onClick={() => onSubmit(searchVal)}
          >
            {ts('Search')}
          </Button>
        </div>
      </div>
      <p
        id="search-keys"
        className="flex items-center gap-1 text-xs text-muted-foreground max-sm:sr-only"
      >
        <ArrowDown className="size-3" aria-hidden />
        {ts(
          'Use the arrow keys to move between results. Esc returns to search.'
        )}
      </p>
      <div
        className="min-w-0"
        ref={resultsRef}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            inputRef.current?.focus();
            return;
          }
          if (
            !(event.target instanceof HTMLAnchorElement) ||
            !event.target.hasAttribute('data-search-result')
          )
            return;
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            focusResult(event.key === 'ArrowDown' ? 1 : -1);
          }
        }}
      >
        <Feed
          key={searchStateScope}
          query={submittedQuery}
          remoteNode={remoteKey}
          workspaceQuery={workspaceQuery}
        />
      </div>
    </div>
  );
}

export default Search;
