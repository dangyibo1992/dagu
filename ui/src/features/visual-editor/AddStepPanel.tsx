// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Search, Star, X } from 'lucide-react';
import {
  Fragment,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { PanelHeader } from '@/features/dags/components/step-details/PanelShell';
import { useI18n } from '@/i18n/I18nProvider';
import { cn } from '@/lib/utils';
import { actionIcon } from './canvas/icons';
import { buildSections, indexSteps } from './addStepCatalog';
import { ADD_STEP_ALIASES, APPROVAL_TERMS } from './addStepAliases';
import {
  requiredKeys,
  templateYaml,
  type AliasMap,
} from './canvas/paletteModel';
import type { ActionCatalogEntry } from './contracts';
import { YamlSnippet } from './YamlSnippet';
import {
  readFavouriteActions,
  toggleFavouriteAction,
  writeFavouriteActions,
} from './recentActions';

export { buildSections } from './addStepCatalog';

export interface AddStepPanelProps {
  catalog: ActionCatalogEntry[];
  /** Where the step will go, in words: "After fetch". */
  targetLabel: string;
  /** Names of the actions that the user added lately, newest first. */
  recent: string[];
  /** `stay` is set for Shift+Enter: the panel stays open for one more step. */
  onPick(entry: ActionCatalogEntry, options?: { stay: true }): void;
  onClose(): void;
  /** Search words for other names of actions; the default is ADD_STEP_ALIASES. */
  aliases?: AliasMap;
  /**
   * The action that the pointer or the keyboard is on, for the ghost on the
   * canvas. Null before the user moves in the list and when the
   * panel closes. It is called at once, with no delay.
   */
  onHoverEntry?(entry: ActionCatalogEntry | null): void;
}

/** The kind of node that an action makes, to give it the icon of the canvas. */
function iconOf(entry: ActionCatalogEntry) {
  if (entry.name === 'run') return actionIcon({ kind: 'run' });
  if (entry.name === 'router.route') return actionIcon({ kind: 'router' });
  if (entry.name === 'dag.run') return actionIcon({ kind: 'call' });
  return actionIcon({ kind: 'action', action: entry.name });
}

/**
 * The list of steps that opens beside the canvas when the user adds a step:
 * a search box, the favourite actions, the actions used lately, then every
 * action by task, each with its icon and its description. A strip under
 * the list shows the YAML that the active action writes. Arrow keys, Home and
 * End move; Enter adds; Shift+Enter adds and keeps the panel open; Escape
 * clears the search, then closes. It builds no edit: the editor does that
 * from `onPick`.
 */
export function AddStepPanel({
  catalog,
  targetLabel,
  recent,
  onPick,
  onClose,
  aliases = ADD_STEP_ALIASES,
  onHoverEntry,
}: AddStepPanelProps): ReactElement {
  const { ts } = useI18n();
  const baseId = useId();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndexState] = useState(0);
  // The first row is lit from the start but is no choice until the user
  // moves in the list or types.
  const [moved, setMoved] = useState(false);
  const setActiveIndex = (index: number) => {
    setMoved(true);
    setActiveIndexState(index);
  };
  const [favourites, setFavourites] = useState(readFavouriteActions);

  const titles = useMemo(
    () => ({
      recent: ts('Recently used'),
      popular: ts('Popular'),
      favourites: ts('Favourites'),
    }),
    [ts]
  );
  const stepIndex = useMemo(() => indexSteps(catalog, ts), [catalog, ts]);
  const sections = useMemo(
    () =>
      buildSections(catalog, query, recent, titles, {
        favourites,
        aliases,
        index: stepIndex,
      }),
    [catalog, query, recent, titles, favourites, aliases, stepIndex]
  );
  // The list is by position: a row is its place, not its action.
  const rows = useMemo(
    () =>
      sections.flatMap((section) =>
        section.entries.map((entry) => ({ section: section.id, entry }))
      ),
    [sections]
  );
  // The list can become shorter under the active row, after a pick.
  const current = Math.min(activeIndex, rows.length - 1);
  const active = current >= 0 ? rows[current] : undefined;
  const rowId = (index: number) => `${baseId}-row-${index}`;
  const shell = catalog.find((entry) => entry.name === 'run');
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const focusSearch = (event: globalThis.KeyboardEvent) => {
      if (
        event.key !== '/' ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.defaultPrevented ||
        event.isComposing
      )
        return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.closest('input,textarea,select,[role="textbox"]'))
      )
        return;
      event.preventDefault();
      inputRef.current?.focus();
    };
    document.addEventListener('keydown', focusSearch);
    return () => document.removeEventListener('keydown', focusSearch);
  }, []);

  useEffect(() => {
    document.getElementById(rowId(current))?.scrollIntoView?.({
      block: 'nearest',
    });
  }, [current, rows]);

  const changeQuery = (value: string) => {
    setQuery(value);
    setActiveIndexState(0);
  };

  const shown = moved || query.trim() !== '' ? (active?.entry ?? null) : null;
  const hoverRef = useRef(onHoverEntry);
  hoverRef.current = onHoverEntry;
  useEffect(() => {
    hoverRef.current?.(shown);
  }, [shown]);
  useEffect(() => () => hoverRef.current?.(null), []);

  const pick = (entry: ActionCatalogEntry, stay: boolean) => {
    if (stay) {
      onPick(entry, { stay: true });
    } else {
      onPick(entry);
    }
  };

  const toggleFavourite = (name: string) => {
    const next = toggleFavouriteAction(favourites, name);
    setFavourites(next);
    writeFavouriteActions(next);
    // The active row stays on the action, which moves in or out of the
    // favourites: a second toggle undoes the first.
    const place = buildSections(catalog, query, recent, titles, {
      favourites: next,
      aliases,
      index: stepIndex,
    })
      .flatMap((section) => section.entries)
      .findIndex((entry) => entry.name === name);
    if (place >= 0) setActiveIndexState(place);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Enter and Escape of an input method confirm or cancel its text.
    if (event.nativeEvent.isComposing) return;
    const last = rows.length - 1;
    if (event.altKey && event.shiftKey && event.code === 'KeyF') {
      if (active) toggleFavourite(active.entry.name);
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    switch (event.key) {
      case 'ArrowDown':
        setActiveIndex(Math.max(Math.min(current + 1, last), 0));
        break;
      case 'ArrowUp':
        setActiveIndex(Math.max(current - 1, 0));
        break;
      // Shift+Home and Shift+End keep selecting the text of the search.
      case 'Home':
        if (event.shiftKey) return;
        setActiveIndex(0);
        break;
      case 'End':
        if (event.shiftKey) return;
        setActiveIndex(Math.max(last, 0));
        break;
      case 'Enter':
        if (active) pick(active.entry, event.shiftKey);
        break;
      case 'Escape':
        if (query !== '') changeQuery('');
        else onClose();
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  const required = active ? requiredKeys(active.entry) : [];
  let index = -1;
  return (
    <div
      data-testid="ve-add-step"
      className="flex min-h-0 flex-1 flex-col bg-card"
    >
      <PanelHeader
        title={ts('Add a step')}
        subtitle={targetLabel}
        closeLabel={ts('Close')}
        onClose={onClose}
      />
      <div className="border-b border-border p-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            autoFocus
            type="text"
            role="combobox"
            aria-expanded
            aria-controls={`${baseId}-list`}
            aria-activedescendant={active ? rowId(current) : undefined}
            aria-keyshortcuts="/ Alt+Shift+F"
            aria-label={ts('Search actions')}
            placeholder={ts('Search actions, commands or keywords')}
            value={query}
            onChange={(event) => changeQuery(event.target.value)}
            onKeyDown={onKeyDown}
            className="h-9 w-full rounded-md border border-border bg-background pl-8 pr-9 text-sm outline-none placeholder:text-muted-foreground focus:border-foreground/50 focus:ring-1 focus:ring-foreground/10"
          />
          {query ? (
            <button
              type="button"
              aria-label={ts('Clear search')}
              className="absolute right-1 top-1 grid size-7 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
              onClick={() => {
                changeQuery('');
                inputRef.current?.focus();
              }}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          ) : (
            <kbd
              aria-hidden="true"
              className="pointer-events-none absolute right-2 top-2 grid size-5 place-items-center rounded border border-border font-mono text-xs text-muted-foreground"
            >
              /
            </kbd>
          )}
        </div>
        {APPROVAL_TERMS.has(query.trim().toLowerCase()) &&
          rows.some((row) => row.entry.name === 'human.task') && (
            <p role="status" className="mt-2 text-xs text-muted-foreground">
              {ts(
                'Step approval is a separate setting. Human tasks support review and forms.'
              )}
            </p>
          )}
      </div>
      <div
        id={`${baseId}-list`}
        role="listbox"
        aria-label={ts('Step palette')}
        onMouseDown={(event) => event.preventDefault()}
        className="min-h-0 flex-1 overflow-y-auto py-1"
      >
        {rows.length === 0 ? (
          <div className="space-y-2 px-4 py-6 text-center text-sm text-muted-foreground">
            <p>{ts('No matching actions')}</p>
            <div className="flex flex-wrap justify-center gap-2">
              {shell && (
                <button
                  type="button"
                  onClick={() => onPick(shell)}
                  className="rounded-md border px-2 py-1 text-xs font-medium text-foreground hover:bg-accent"
                >
                  {ts('Add a shell command')}
                </button>
              )}
              <button
                type="button"
                onClick={() => changeQuery('')}
                className="rounded-md border px-2 py-1 text-xs font-medium text-foreground hover:bg-accent"
              >
                {ts('Show all actions')}
              </button>
            </div>
          </div>
        ) : (
          sections.map((section) => (
            <Fragment key={section.id}>
              <div
                aria-hidden="true"
                className="sticky top-0 z-10 flex items-center justify-between bg-card px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
              >
                <span>{section.title}</span>
                <span className="font-normal">{section.entries.length}</span>
              </div>
              {section.entries.map((entry) => {
                index += 1;
                const own = index;
                const Icon = iconOf(entry);
                const description = stepIndex.descriptions.get(entry);
                const starred = favourites.includes(entry.name);
                return (
                  <div
                    key={`${section.id}:${entry.name}`}
                    id={rowId(own)}
                    role="option"
                    aria-selected={own === current}
                    onMouseEnter={() => setActiveIndex(own)}
                    onClick={(event) => pick(entry, event.shiftKey)}
                    className={cn(
                      'group mx-2 flex cursor-default items-start gap-3 rounded-md px-2 py-2',
                      own === current && 'bg-accent text-accent-foreground'
                    )}
                  >
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">
                        {entry.title}
                      </span>
                      <span
                        className="block truncate text-xs text-muted-foreground"
                        title={description}
                      >
                        {description}
                      </span>
                    </span>
                    <span className="mt-1 max-w-[7rem] shrink-0 truncate font-mono text-[10px] text-muted-foreground">
                      {entry.name}
                    </span>
                    {/* Not a button: an option holds no control. The keyboard
                        toggles the favourite with Alt+Shift+F in the search. */}
                    <span
                      aria-hidden="true"
                      title={
                        starred
                          ? ts('Remove from favourites')
                          : ts('Add to favourites')
                      }
                      onClick={(event) => {
                        event.stopPropagation();
                        toggleFavourite(entry.name);
                      }}
                      className={cn(
                        'mt-0.5 flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-background hover:text-foreground',
                        !starred &&
                          own !== current &&
                          'opacity-0 group-hover:opacity-100'
                      )}
                    >
                      <Star
                        className={cn(
                          'h-3.5 w-3.5',
                          starred && 'fill-current text-warning'
                        )}
                        aria-hidden="true"
                      />
                    </span>
                  </div>
                );
              })}
            </Fragment>
          ))
        )}
      </div>
      {active && (
        <section
          aria-label={ts('Details of the action')}
          data-testid="ve-add-step-details"
          className="space-y-1 border-t border-border px-4 py-2 text-xs"
        >
          <p className="flex flex-wrap items-center gap-1 text-muted-foreground">
            {required.length === 0 ? (
              ts('No required keys')
            ) : (
              <>
                <span>{ts('Required keys')}</span>
                {required.map((key) => (
                  <code
                    key={key}
                    className="rounded bg-muted px-1 font-mono text-[11px] text-foreground"
                  >
                    {key}
                  </code>
                ))}
              </>
            )}
          </p>
          <YamlSnippet
            data-testid="ve-add-step-yaml"
            source={templateYaml(active.entry)}
            required={required}
            requiredLabel={ts('Required key')}
            className="max-h-28 rounded bg-muted px-2 py-1"
          />
        </section>
      )}
      <footer className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
        {rows.length === 0
          ? ts('Nothing matches: Esc clears the search')
          : ts(
              'Up and Down to move, Enter to add, Shift+Enter to add another, Esc to clear or close'
            )}
      </footer>
    </div>
  );
}
