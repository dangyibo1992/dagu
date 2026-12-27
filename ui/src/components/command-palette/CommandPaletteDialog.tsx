// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  ChevronRight,
  FileSearch,
  Monitor,
  Moon,
  Network,
  Search,
  Sun,
  X,
} from 'lucide-react';
import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useRequestProject } from '@/contexts/ProjectContext';
import {
  type ThemePreference,
  useUserPreferences,
} from '@/contexts/UserPreference';
import { buildDAGPageURL } from '@/features/dag-runs/lib/dagRunUrls';
import { useQuery } from '@/hooks/api';
import { whenEnabled } from '@/hooks/queryUtils';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useNavigationSections } from '@/hooks/useNavigationSections';
import { useI18n } from '@/i18n/I18nProvider';
import { cn } from '@/lib/utils';
import {
  workspaceSelectionKey,
  workspaceSelectionQuery,
} from '@/lib/workspace';
import type { RegisteredPaletteGroup } from './CommandPaletteProvider';

const WORKFLOW_RESULT_LIMIT = 8;
const SEARCH_DEBOUNCE_MS = 150;
// The workflows found for the text before stay listed while the server
// searches the new text, so the list does not empty and refill.
const WORKFLOW_QUERY_OPTIONS = { keepPreviousData: true } as const;

type CommandGroup = 'workflow' | 'workflows' | 'pages' | 'actions';
type Filter = 'all' | Exclude<CommandGroup, 'workflow'>;
const FILTERS: Filter[] = ['all', 'workflows', 'pages', 'actions'];
const CONTENT_SEARCH = 'action:search-contents';

type CommandItem = {
  id: string;
  group: CommandGroup;
  /** Label of a registered group ('workflow'). */
  groupLabel?: string;
  label: string;
  hint?: string;
  shortcut?: string;
  icon: React.ReactNode;
  disabled?: boolean;
  run: () => void;
};

const NO_GROUPS: RegisteredPaletteGroup[] = [];

/** Matches a workflow as the server's name search does. */
function matchesWorkflow(
  dag: { fileName: string; dag: { name: string } },
  query: string
) {
  const needle = query.toLowerCase();
  return (
    dag.dag.name.toLowerCase().includes(needle) ||
    dag.fileName.toLowerCase().includes(needle)
  );
}

function matches(
  item: { label: string; hint?: string; keywords?: string[] },
  query: string
) {
  if (!query) {
    return true;
  }
  const text = [item.label, item.hint, ...(item.keywords ?? [])]
    .join(' ')
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

type PaletteProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups?: RegisteredPaletteGroup[];
};

export default function CommandPaletteDialog(props: PaletteProps) {
  const { selectedRemoteNode, workspaceSelection } =
    React.useContext(AppBarContext);
  const project = useRequestProject();
  // SWR may reuse earlier results as the user types, but never across scopes.
  const scope = JSON.stringify([
    project,
    selectedRemoteNode,
    workspaceSelectionKey(workspaceSelection),
  ]);
  return <ScopedPalette key={scope} {...props} />;
}

/**
 * Searchable list of workflows, pages, and actions. The commands of the
 * registered groups come first.
 */
function ScopedPalette({
  open,
  onOpenChange,
  groups = NO_GROUPS,
}: PaletteProps): React.ReactElement {
  const { ts } = useI18n();
  const navigate = useNavigate();
  const appBar = React.useContext(AppBarContext);
  const { preferences, updatePreference } = useUserPreferences();
  const navigation = useNavigationSections();
  const [query, setQuery] = React.useState('');
  const [filter, setFilter] = React.useState<Filter>('all');
  const [selectedId, setSelectedId] = React.useState<string>();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const trimmedQuery = query.trim();
  const debouncedQuery = useDebouncedValue(trimmedQuery, SEARCH_DEBOUNCE_MS);
  const remoteNode = appBar.selectedRemoteNode || 'local';
  const workspaceQuery = React.useMemo(
    () => workspaceSelectionQuery(appBar.workspaceSelection),
    [appBar.workspaceSelection]
  );

  const { data, isLoading, error, mutate } = useQuery(
    '/dags',
    whenEnabled(open, {
      params: {
        query: {
          remoteNode,
          perPage: WORKFLOW_RESULT_LIMIT,
          ...(debouncedQuery ? { name: debouncedQuery } : {}),
          ...workspaceQuery,
        },
      },
    }),
    WORKFLOW_QUERY_OPTIONS
  );
  const workflowData = error ? undefined : data;

  const close = React.useCallback(() => onOpenChange(false), [onOpenChange]);

  const allItems = React.useMemo(() => {
    const go = (to: string) => () => {
      close();
      navigate(to);
    };

    // available() reads the page each time the palette opens. The ids carry
    // the registration, apart from the built-in ids.
    const registered: CommandItem[] = open
      ? groups.flatMap(({ group, commands }, registration) =>
          commands
            .filter(
              (command) =>
                (command.available?.() ?? true) &&
                matches(command, trimmedQuery)
            )
            .map((command) => ({
              id: `registered-${registration}:${command.id}`,
              group: group.id,
              groupLabel: group.label,
              label: command.label,
              shortcut: command.shortcut,
              icon: command.icon ?? <ChevronRight className="size-4" />,
              disabled: command.disabled,
              run: () => {
                close();
                command.run();
              },
            }))
        )
      : [];

    // Results found for earlier text are narrowed to the text typed.
    const workflows: CommandItem[] = (workflowData?.dags ?? [])
      .filter((dag) => matchesWorkflow(dag, trimmedQuery))
      .map((dag) => ({
        id: `workflow:${dag.fileName}`,
        group: 'workflows',
        label: dag.dag.name,
        hint: dag.dag.description || undefined,
        icon: <Network className="size-4" />,
        run: go(buildDAGPageURL({ fileName: dag.fileName, remoteNode })),
      }));

    const pages: CommandItem[] = [
      ...navigation.mainItems.map((link) => ({ link, section: '' })),
      ...navigation.sections.flatMap((section) =>
        section.items.map((link) => ({ link, section: section.label }))
      ),
      ...(navigation.administration
        ? [{ link: navigation.administration, section: '' }]
        : []),
    ]
      .flatMap(({ link, section }) => [
        { link, section },
        ...(link.subpages ?? []).map((subpage) => ({
          link: subpage,
          section: link.text,
        })),
      ])
      .map(({ link, section }) => ({
        id: `page:${link.to}`,
        group: 'pages' as const,
        label: link.text,
        hint: section || undefined,
        icon: link.icon,
        run: go(link.to),
      }))
      .filter((item) => matches(item, trimmedQuery));

    const themeActions: {
      value: ThemePreference;
      label: string;
      icon: React.ReactNode;
    }[] = [
      {
        value: 'light',
        label: ts('Use light theme'),
        icon: <Sun className="size-4" />,
      },
      {
        value: 'dark',
        label: ts('Use dark theme'),
        icon: <Moon className="size-4" />,
      },
      {
        value: 'system',
        label: ts('Use system theme'),
        icon: <Monitor className="size-4" />,
      },
    ];
    const actions: CommandItem[] = [
      ...(trimmedQuery
        ? [
            {
              id: CONTENT_SEARCH,
              group: 'actions' as const,
              label: ts('Search workflow contents for "{query}"', {
                query: trimmedQuery,
              }),
              icon: <FileSearch className="size-4" />,
              run: go(`/search?q=${encodeURIComponent(trimmedQuery)}`),
            },
          ]
        : []),
      ...themeActions
        .filter(({ value }) => value !== preferences.theme)
        .map(({ value, label, icon }) => ({
          id: `action:theme-${value}`,
          group: 'actions' as const,
          label,
          icon,
          run: () => {
            updatePreference('theme', value);
            close();
          },
        }))
        .filter((item) => matches(item, trimmedQuery)),
    ];

    return [...registered, ...workflows, ...pages, ...actions];
  }, [
    close,
    groups,
    navigate,
    navigation,
    open,
    preferences.theme,
    remoteNode,
    trimmedQuery,
    ts,
    updatePreference,
    workflowData?.dags,
  ]);

  // Search contents is an action offered even if nothing matches the query.
  const counts: Record<Filter, number> = {
    all: 0,
    workflows: 0,
    pages: 0,
    actions: 0,
  };
  const items = allItems.filter((item) => {
    const category = item.group === 'workflow' ? 'actions' : item.group;
    counts[category]++;
    counts.all++;
    return filter === 'all' || filter === category;
  });
  // Keep a keyboard selection stable when remote matches arrive above it.
  const activeIndex = Math.max(
    0,
    items.findIndex((item) => item.id === selectedId)
  );
  const activeItem = items[activeIndex];
  const selectFilter = (value: Filter) => {
    setFilter(value);
    setSelectedId(undefined);
    inputRef.current?.focus();
  };

  React.useEffect(() => {
    if (!open) {
      setQuery('');
      setFilter('all');
      setSelectedId(undefined);
    }
  }, [open]);

  React.useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, activeItem?.id, open, filter, trimmedQuery]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      !items.length
    ) {
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      let index = activeIndex;
      do {
        index = (index + step + items.length) % items.length;
      } while (items[index]?.disabled && index !== activeIndex);
      setSelectedId(items[index]?.id);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = items[activeIndex];
      if (item && !item.disabled) {
        item.run();
      }
    }
  };

  const groupLabels: Record<Filter, string> = {
    all: ts('All'),
    workflows: ts('Workflows'),
    pages: ts('Pages'),
    actions: ts('Actions'),
  };
  const listboxId = 'command-palette-results';
  const showWorkflows = filter === 'all' || filter === 'workflows';
  const pending =
    showWorkflows && (trimmedQuery !== debouncedQuery || isLoading);
  const failed = showWorkflows && !pending && !!error;
  const hasMatches = items.some((item) => item.id !== CONTENT_SEARCH);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideCloseButton
        className="top-[3dvh] flex max-h-[90dvh] w-[calc(100%-1rem)] max-w-xl translate-y-0 flex-col gap-0 overflow-hidden rounded-xl p-0 sm:top-[12dvh] sm:max-h-[80dvh]"
      >
        <DialogTitle className="sr-only">{ts('Command palette')}</DialogTitle>
        <DialogDescription className="sr-only">
          {ts('Search workflows, pages, and actions')}
        </DialogDescription>
        <div className="flex shrink-0 items-center gap-2 border-b border-border pl-3 pr-2">
          <Search
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground"
          />
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelectedId(undefined);
            }}
            onKeyDown={onKeyDown}
            placeholder={ts('Search workflows, pages, and actions...')}
            role="combobox"
            aria-autocomplete="list"
            autoComplete="off"
            spellCheck={false}
            aria-expanded="true"
            aria-controls={listboxId}
            aria-activedescendant={
              activeItem ? `${listboxId}-${activeIndex}` : undefined
            }
            aria-label={ts('Command palette')}
            className="h-12 min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground sm:text-sm"
          />
          {query && (
            <button
              type="button"
              aria-label={ts('Clear palette search')}
              className="shrink-0 rounded-md px-2 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => {
                setQuery('');
                selectFilter(filter);
              }}
            >
              {ts('Clear')}
            </button>
          )}
          <button
            type="button"
            onClick={close}
            aria-label={ts('Close')}
            className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X aria-hidden className="size-4 sm:hidden" />
            <kbd className="hidden rounded border border-border px-1.5 py-0.5 font-sans text-[11px] sm:inline">
              Esc
            </kbd>
          </button>
        </div>
        <div
          role="group"
          aria-label={ts('Filter palette results')}
          className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border bg-muted/30 px-2 py-1.5"
        >
          {FILTERS.map((key) => (
            <button
              key={key}
              type="button"
              data-testid={`palette-filter-${key}`}
              aria-label={groupLabels[key]}
              aria-pressed={key === filter}
              onClick={() => selectFilter(key)}
              className="inline-flex min-h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-foreground aria-pressed:text-background"
            >
              {groupLabels[key]}
              <span aria-hidden className="text-[11px] tabular-nums opacity-80">
                {counts[key]}
              </span>
            </button>
          ))}
        </div>
        <div
          role="status"
          aria-atomic="true"
          className={cn(
            'flex shrink-0 items-center justify-center gap-2 px-3 py-3 text-xs text-muted-foreground',
            !failed && hasMatches && 'sr-only'
          )}
        >
          {pending ? (
            ts('Searching workflows...')
          ) : failed ? (
            <>
              {ts('Workflow search unavailable')}
              <button
                type="button"
                onClick={() => {
                  inputRef.current?.focus();
                  void mutate();
                }}
                className="rounded-md border px-2 py-1 text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              >
                {ts('Retry')}
              </button>
            </>
          ) : hasMatches ? (
            ts('Palette matches: {count}', { count: counts[filter] })
          ) : (
            <span className="line-clamp-2 break-all">
              {trimmedQuery
                ? ts('No results for "{query}"', { query: trimmedQuery })
                : ts('No items in this category')}
            </span>
          )}
        </div>
        <div
          ref={listRef}
          id={listboxId}
          role="listbox"
          aria-busy={pending}
          aria-label={ts('Results')}
          className="min-h-0 max-h-[min(60dvh,380px)] overflow-y-auto overscroll-contain p-1.5 empty:p-0"
        >
          {items.map((item, index) => {
            const startsGroup =
              index === 0 || items[index - 1]?.group !== item.group;
            const isActive = index === activeIndex;
            return (
              <React.Fragment key={item.id}>
                {startsGroup && (
                  <div
                    role="presentation"
                    className="px-2 pb-1 pt-2 text-xs font-medium text-muted-foreground"
                  >
                    {item.group === 'workflow'
                      ? item.groupLabel
                      : groupLabels[item.group]}
                  </div>
                )}
                <div
                  id={`${listboxId}-${index}`}
                  role="option"
                  aria-selected={isActive}
                  aria-disabled={item.disabled || undefined}
                  data-index={index}
                  onMouseMove={() => setSelectedId(item.id)}
                  onClick={item.disabled ? undefined : item.run}
                  className={cn(
                    'flex items-center gap-2.5 rounded-md px-2 py-2 text-sm',
                    item.disabled
                      ? 'cursor-not-allowed opacity-50'
                      : 'cursor-pointer',
                    isActive
                      ? 'bg-accent text-foreground ring-1 ring-inset ring-foreground/15'
                      : 'text-foreground/90'
                  )}
                >
                  <span className="flex shrink-0 text-muted-foreground [&_svg]:size-4">
                    {item.icon}
                  </span>
                  <span className="min-w-0 truncate" title={item.label}>
                    {item.label}
                  </span>
                  {item.hint && (
                    <span className="ml-auto min-w-0 max-w-[45%] truncate pl-3 text-xs text-muted-foreground">
                      {item.hint}
                    </span>
                  )}
                  {item.shortcut && (
                    <kbd className="ml-auto shrink-0 rounded border border-border px-1.5 py-0.5 font-sans text-[11px] text-muted-foreground">
                      {item.shortcut}
                    </kbd>
                  )}
                </div>
              </React.Fragment>
            );
          })}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-3 py-2 text-xs text-muted-foreground max-sm:hidden">
          <span className="flex items-center gap-1.5">
            <kbd className="rounded border border-border px-1 font-sans">
              ↑↓
            </kbd>
            {ts('Navigate')}
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className="rounded border border-border px-1 font-sans">↵</kbd>
            {ts('Open')}
          </span>
          {activeItem && (
            <span className="ml-auto tabular-nums">
              {activeIndex + 1} / {items.length}
            </span>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
