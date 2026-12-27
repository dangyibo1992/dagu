// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { History, Star } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from 'react';
import type { components } from '@/api/v1/schema';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PeekLink } from '@/features/peek/PeekLink';
import { useI18n } from '@/i18n/I18nProvider';
import { writeLocalStorage } from '@/lib/local-storage-migration';
import { cn } from '@/lib/utils';

type Shortcuts = { favorites: string[]; recent: string[] };
type Workflow = components['schemas']['DAGFile'];
const recentLimit = 8;

function readShortcuts(key: string): Shortcuts {
  const names = (data: unknown) =>
    Array.isArray(data)
      ? [...new Set(data.filter((id): id is string => typeof id === 'string'))]
      : [];
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    return {
      favorites: names(saved.favorites),
      recent: names(saved.recent).slice(0, recentLimit),
    };
  } catch {
    return { favorites: [], recent: [] };
  }
}

const ShortcutsContext = createContext<
  | (Shortcuts & {
      toggle: (id: string) => void;
      visit: (id: string) => void;
      clearRecent: () => void;
      workflows: Workflow[];
    })
  | null
>(null);

// The caller keys this provider by user, project, node and workspace.
export function WorkflowShortcutsProvider({
  storageKey,
  workflows,
  children,
}: {
  storageKey: string;
  workflows: Workflow[];
  children: ReactNode;
}) {
  const [saved, setSaved] = useState(() => readShortcuts(storageKey));
  const save = useCallback(
    (next: Shortcuts) => {
      setSaved(next);
      writeLocalStorage(storageKey, JSON.stringify(next));
    },
    [storageKey]
  );
  const visit = useCallback(
    (id: string) => {
      if (saved.recent[0] === id) return;
      save({
        ...saved,
        recent: [id, ...saved.recent.filter((item) => item !== id)].slice(
          0,
          recentLimit
        ),
      });
    },
    [save, saved]
  );
  const toggle = (id: string) => {
    const favorites = saved.favorites.includes(id)
      ? saved.favorites.filter((item) => item !== id)
      : [id, ...saved.favorites];
    save({ ...saved, favorites });
  };
  return (
    <ShortcutsContext.Provider
      value={{
        ...saved,
        visit,
        toggle,
        clearRecent: () => save({ ...saved, recent: [] }),
        workflows,
      }}
    >
      {children}
    </ShortcutsContext.Provider>
  );
}

export function useRecordWorkflowVisit() {
  return useContext(ShortcutsContext)?.visit;
}

export function WorkflowFavorite({ dag }: { dag: Workflow }) {
  const shortcuts = useContext(ShortcutsContext);
  const { ts } = useI18n();
  if (!shortcuts) return null;
  const favorite = shortcuts.favorites.includes(dag.fileName);
  const label = ts(
    favorite ? 'Remove {name} from favorites' : 'Add {name} to favorites',
    { name: dag.dag.name }
  );
  return (
    <button
      type="button"
      className={cn(
        'inline-flex size-5 shrink-0 items-center justify-center self-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:size-7',
        favorite
          ? 'text-foreground'
          : 'md:pointer-fine:opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100'
      )}
      aria-label={label}
      title={label}
      aria-pressed={favorite}
      onClick={(event) => {
        event.stopPropagation();
        shortcuts.toggle(dag.fileName);
      }}
    >
      <Star
        className="size-3.5"
        fill={favorite ? 'currentColor' : 'none'}
        aria-hidden
      />
    </button>
  );
}

export function WorkflowShortcutMenu() {
  const shortcuts = useContext(ShortcutsContext);
  const { ts } = useI18n();
  if (!shortcuts) return null;
  // A saved filename is never authority to render a link. Resolve it only
  // against the current list, after server permissions and filters.
  const available = new Map(
    shortcuts.workflows.map((dag) => [dag.fileName, dag])
  );
  const items = (names: string[]) =>
    names.flatMap((id) => {
      const dag = available.get(id);
      return dag ? [dag] : [];
    });
  const favorites = items(shortcuts.favorites);
  const recent = items(shortcuts.recent);
  const section = (label: string, workflows: Workflow[]) => (
    <>
      <DropdownMenuLabel>{label}</DropdownMenuLabel>
      {workflows.length === 0 && (
        <p className="px-2 py-1 text-xs text-muted-foreground">
          {ts('None in the current list')}
        </p>
      )}
      {workflows.map((dag) => (
        <DropdownMenuItem key={dag.fileName} asChild>
          <PeekLink
            peek={{ dag: dag.fileName }}
            onClick={() => shortcuts.visit(dag.fileName)}
          >
            <span className="truncate" title={dag.fileName}>
              {dag.dag.name}
            </span>
          </PeekLink>
        </DropdownMenuItem>
      ))}
    </>
  );
  const title = ts('Favorites and recently opened');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" aria-label={title} title={title}>
          <History aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-64 max-h-[60vh] overflow-y-auto"
      >
        {section(ts('My favorites'), favorites)}
        <DropdownMenuSeparator />
        {section(ts('Recently opened'), recent)}
        {recent.length > 0 && (
          <DropdownMenuItem
            className="text-muted-foreground"
            onSelect={shortcuts.clearRecent}
          >
            {ts('Clear recently opened')}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
