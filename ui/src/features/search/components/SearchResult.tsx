// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Button } from '@/components/ui/button';
import { useOverflowFocusable } from '@/hooks/useOverflowFocusable';
import { useClient } from '@/hooks/api';
import { cn } from '@/lib/utils';
import { encodeWikiPagePathForURL } from '@/pages/wiki/lib/wiki-page-path';
import {
  visibleWikiPagePathForWorkspace,
  workspaceWikiQueryForWorkspace,
} from '@/lib/workspace';
import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { components } from '../../../api/v1/schema';
import { AppBarContext } from '../../../contexts/AppBarContext';
import { I18nText } from '@/i18n/I18nText';
import { useI18n } from '@/i18n/I18nProvider';

type SearchMatch = components['schemas']['SearchMatchItem'];
type DagResult = components['schemas']['DAGSearchPageItem'];
type WikiPageResult = components['schemas']['WikiPageSearchPageItem'];
type DAGWorkspaceQuery = {
  workspace?: string;
};

type LoadMoreResponse = {
  error?: string;
  matches: SearchMatch[];
  hasMore: boolean;
  nextCursor?: string;
};

type SearchMatchesResponse = components['schemas']['SearchMatchesResponse'];
type SearchMatchesRequest = () => Promise<{
  data?: SearchMatchesResponse;
  error?: { message?: string };
}>;

type Props = { compact?: boolean } & (
  | {
      type: 'dag';
      query: string;
      results: DagResult[];
      workspaceQuery?: DAGWorkspaceQuery;
    }
  | { type: 'wiki'; query: string; results: WikiPageResult[] }
);

type SearchResultItemProps = {
  kind: 'Workflow' | 'Wiki';
  title: string;
  link: string;
  source: string;
  workspace?: string;
  compact: boolean;
  query: string;
  initialMatches: SearchMatch[];
  initialHasMoreMatches: boolean;
  initialNextCursor?: string;
  loadMore: (cursor?: string) => Promise<LoadMoreResponse>;
};

async function fetchSearchMatches(
  request: SearchMatchesRequest
): Promise<LoadMoreResponse> {
  try {
    const response = await request();
    return {
      error: response.error ? 'Failed to load more matches' : undefined,
      matches: response.data?.matches ?? [],
      hasMore: response.data?.hasMore ?? false,
      nextCursor: response.data?.nextCursor,
    };
  } catch {
    return {
      error: 'Failed to load more matches',
      matches: [],
      hasMore: false,
    };
  }
}

function hitText(line: string, query: string) {
  if (!query || query.length > line.length) return line;
  // Highlight literal text only. A query can be a server-side pattern.
  const index = line.indexOf(query);
  if (index < 0) return line;
  return (
    <>
      {line.slice(0, index)}
      <mark className="rounded-sm bg-foreground px-px text-background">
        {line.slice(index, index + query.length)}
      </mark>
      {line.slice(index + query.length)}
    </>
  );
}

function SearchSnippet({
  match,
  compact,
  query,
}: {
  match: SearchMatch;
  compact: boolean;
  query: string;
}) {
  const lines = match.line.split('\n');
  const [scrollRef, scrollTabIndex] = useOverflowFocusable<HTMLPreElement>();

  return (
    <pre
      ref={scrollRef}
      tabIndex={scrollTabIndex}
      className="min-w-0 max-w-full overflow-x-auto rounded-md border bg-muted/25 py-1.5 text-xs leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {lines.map((line, index) => {
        const lineNumber = match.startLine + index;
        const isHit = lineNumber === match.lineNumber;
        if (compact && !isHit) return null;

        return (
          <span
            key={`${match.startLine}-${lineNumber}-${index}`}
            className={cn(
              'grid min-w-full w-max grid-cols-[max-content_minmax(0,max-content)] gap-3 border-l-2 border-transparent pr-2',
              isHit && 'border-l-foreground bg-foreground/5'
            )}
          >
            <span
              className={cn(
                'w-8 select-none text-right text-[11px] tabular-nums',
                isHit ? 'text-foreground' : 'text-muted-foreground'
              )}
            >
              {lineNumber}
            </span>
            <code className="whitespace-pre font-mono text-foreground">
              {isHit && line ? hitText(line, query) : line || ' '}
            </code>
          </span>
        );
      })}
    </pre>
  );
}

function SearchResultItem({
  kind,
  title,
  link,
  source,
  workspace,
  compact,
  query,
  initialMatches,
  initialHasMoreMatches,
  initialNextCursor,
  loadMore,
}: SearchResultItemProps) {
  const { ts } = useI18n();
  const [matches, setMatches] = React.useState<SearchMatch[]>(initialMatches);
  const [hasMoreMatches, setHasMoreMatches] = React.useState(
    initialHasMoreMatches
  );
  const [nextCursor, setNextCursor] = React.useState(initialNextCursor);
  const [isLoadingMore, setIsLoadingMore] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setMatches(initialMatches);
    setHasMoreMatches(initialHasMoreMatches);
    setNextCursor(initialNextCursor);
    setIsLoadingMore(false);
    setLoadError(null);
  }, [initialHasMoreMatches, initialMatches, initialNextCursor, query]);

  const loadMoreMatches = React.useCallback(async () => {
    if (isLoadingMore || !hasMoreMatches) {
      return;
    }

    setIsLoadingMore(true);
    setLoadError(null);

    try {
      const response = await loadMore(nextCursor);
      if (response.error) {
        setLoadError(response.error);
        return;
      }

      setMatches((current) => [...current, ...response.matches]);
      setHasMoreMatches(response.hasMore);
      setNextCursor(response.nextCursor);
    } catch {
      setLoadError('Failed to load more matches');
    } finally {
      setIsLoadingMore(false);
    }
  }, [hasMoreMatches, isLoadingMore, loadMore, nextCursor]);

  return (
    <li className="min-w-0 p-3">
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-1.5">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <Link
              to={link}
              data-search-result=""
              className="group flex min-w-0 max-w-full items-center gap-1 rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
            >
              <h3 className="text-sm font-semibold text-foreground group-hover:underline [overflow-wrap:anywhere]">
                <bdi>{title}</bdi>
              </h3>
              <ArrowUpRight
                aria-hidden
                className="size-3.5 shrink-0 text-muted-foreground"
              />
            </Link>
            <span className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
              {ts(kind)}
            </span>
            {workspace && (
              <bdi className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">
                {workspace}
              </bdi>
            )}
          </div>
          <span className="text-xs text-muted-foreground">
            {ts(
              matches.length === 1
                ? '{count} match shown'
                : '{count} matches shown',
              { count: matches.length }
            )}
          </span>
        </div>

        {source !== title && (
          <bdi className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {source}
          </bdi>
        )}
        {matches.map((match, index) => (
          <SearchSnippet
            key={`${link}-${match.lineNumber}-${match.startLine}-${index}`}
            match={match}
            query={query}
            compact={compact}
          />
        ))}

        {loadError && (
          <div role="alert" className="text-sm text-destructive">
            {ts(loadError)}
          </div>
        )}

        {hasMoreMatches && (
          <div>
            <Button
              variant="outline"
              size="sm"
              disabled={isLoadingMore}
              onClick={() => {
                void loadMoreMatches();
              }}
            >
              {isLoadingMore ? (
                <I18nText text={'Loading...'} />
              ) : (
                <I18nText text={'Show more matches'} />
              )}
            </Button>
          </div>
        )}
      </div>
    </li>
  );
}

// resultLinkSearch returns the query string of a result's link, naming the
// workspace and the project the result belongs to.
function resultLinkSearch(workspace?: string, project?: string): string {
  const params = new URLSearchParams();
  if (workspace) {
    params.set('workspace', workspace);
  }
  if (project) {
    params.set('project', project);
  }
  const search = params.toString();
  return search ? `?${search}` : '';
}

function SearchResult(props: Props) {
  const { type, query, results, compact = false } = props;
  const client = useClient();
  const appBarContext = React.useContext(AppBarContext);
  const remoteNode = appBarContext.selectedRemoteNode || 'local';
  const dagWorkspaceQuery = type === 'dag' ? (props.workspaceQuery ?? {}) : {};

  const items =
    type === 'dag'
      ? results.map((result) => {
          const linkSearch = resultLinkSearch(result.workspace, result.project);
          const projectQuery = result.project
            ? { project: result.project }
            : {};
          return {
            key: `dag-${result.project ?? ''}-${result.fileName}-${result.workspace ?? ''}-${query}`,
            kind: 'Workflow' as const,
            title: result.name,
            source: result.fileName,
            workspace: result.workspace,
            link: `/dags/${encodeURIComponent(result.fileName)}/spec${linkSearch}`,
            initialMatches: result.matches ?? [],
            initialHasMoreMatches: result.hasMoreMatches,
            initialNextCursor: result.nextMatchesCursor,
            loadMore: (cursor?: string) =>
              fetchSearchMatches(() =>
                client.GET('/search/dags/{fileName}/matches', {
                  params: {
                    path: { fileName: result.fileName },
                    query: {
                      remoteNode,
                      q: query,
                      cursor,
                      ...dagWorkspaceQuery,
                      ...projectQuery,
                    },
                  },
                })
              ),
          };
        })
      : results.map((result) => {
          const wikiPagePath = visibleWikiPagePathForWorkspace(
            result.id,
            result.workspace
          );
          const wikiWorkspaceQuery = workspaceWikiQueryForWorkspace(
            result.workspace
          );
          const linkSearch = resultLinkSearch(result.workspace, result.project);
          const projectQuery = result.project
            ? { project: result.project }
            : {};
          return {
            key: `wiki-${result.project ?? ''}-${result.id}-${result.workspace ?? ''}-${query}`,
            kind: 'Wiki' as const,
            title: result.title,
            source: wikiPagePath,
            workspace: result.workspace,
            link: `/wiki/${encodeWikiPagePathForURL(wikiPagePath)}${linkSearch}`,
            initialMatches: result.matches ?? [],
            initialHasMoreMatches: result.hasMoreMatches,
            initialNextCursor: result.nextMatchesCursor,
            loadMore: (cursor?: string) =>
              fetchSearchMatches(() =>
                client.GET('/search/wiki/matches', {
                  params: {
                    query: {
                      remoteNode,
                      path: wikiPagePath,
                      q: query,
                      cursor,
                      ...wikiWorkspaceQuery,
                      ...projectQuery,
                    },
                  },
                })
              ),
          };
        });

  return (
    <ul className="min-w-0 divide-y rounded-lg border bg-card">
      {items.map((item) => (
        <SearchResultItem
          key={JSON.stringify([remoteNode, item.key])}
          compact={compact}
          workspace={item.workspace}
          source={item.source}
          kind={item.kind}
          title={item.title}
          link={item.link}
          query={query}
          initialMatches={item.initialMatches}
          initialHasMoreMatches={item.initialHasMoreMatches}
          initialNextCursor={item.initialNextCursor}
          loadMore={item.loadMore}
        />
      ))}
    </ul>
  );
}

export default SearchResult;
