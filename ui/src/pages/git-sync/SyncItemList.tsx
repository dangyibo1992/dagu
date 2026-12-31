// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ChevronRight, Folder, FolderOpen, TriangleAlert } from 'lucide-react';
import React from 'react';
import { SyncStatus, type components } from '@/api/v1/schema';
import { Checkbox } from '@/components/ui/checkbox';
import { RelativeTime } from '@/components/ui/relative-time';
import {
  useResolvedTheme,
  type ResolvedTheme,
} from '@/contexts/UserPreference';
import { useI18n } from '@/i18n/I18nProvider';
import { cn } from '@/lib/utils';
import { SyncFileIcon } from './SyncFileIcon';
import type { SyncKind } from './sync-kind';
import { STATUS_ORDER, statusMeta, statusTime } from './sync-status';

type SyncItem = components['schemas']['SyncItem'];

export type SyncRow = { itemId: string; item: SyncItem; kind: SyncKind };

type FolderNode = {
  folders: Map<string, FolderNode>;
  files: SyncRow[];
  count: number;
};

function folder(): FolderNode {
  return { folders: new Map(), files: [], count: 0 };
}

function fileTree(rows: SyncRow[]) {
  const root = folder();
  for (const row of rows) {
    let parent = root;
    for (const part of row.item.filePath.split('/').slice(0, -1)) {
      const child = parent.folders.get(part) ?? folder();
      parent.folders.set(part, child);
      child.count++;
      parent = child;
    }
    parent.files.push(row);
  }
  return root;
}

type Entry =
  | { depth: number; row: SyncRow }
  | { depth: number; id: string; name: string; count: number; open: boolean };

function visibleEntries(
  root: FolderNode,
  status: SyncStatus,
  isFolderOpen: (id: string) => boolean
) {
  const entries: Entry[] = [];
  function visit(node: FolderNode, prefix: string, depth: number) {
    for (const [name, child] of [...node.folders].sort(([a], [b]) =>
      a.localeCompare(b)
    )) {
      const id = prefix + '/' + name;
      const open = isFolderOpen(id);
      entries.push({ id, name, depth, open, count: child.count });
      if (open) visit(child, id, depth + 1);
    }
    for (const row of node.files) entries.push({ depth, row });
  }
  visit(root, status, 0);
  return entries;
}

/** The keys that move between rows, by the step each takes. */
const ROW_STEP: Record<string, 1 | -1> = {
  ArrowDown: 1,
  ArrowUp: -1,
  j: 1,
  k: -1,
};

type SyncItemListProps = {
  /** The rows that the filters let through, in any order. */
  rows: SyncRow[];
  activeId: string | null;
  /** Shows a row; open is set when the reader asks for it with Enter. */
  onActivate: (itemId: string, open: boolean) => void;
  /** Null when the reader cannot select rows. */
  selection: {
    selected: ReadonlySet<string>;
    onToggle: (itemId: string) => void;
    onToggleMany: (itemIds: string[], select: boolean) => void;
  } | null;
  isFolderOpen: (id: string) => boolean;
  onToggleFolder: (id: string) => void;
  /** Whether a section shows its rows. */
  isExpanded: (status: SyncStatus) => boolean;
  /** Absent while every section shows, as during a search. */
  onToggleSection?: (status: SyncStatus) => void;
  /** Controls next to a section's name, such as actions on all its rows. */
  sectionActions?: (status: SyncStatus) => React.ReactNode;
  /** Shown in place of the sections when there are no rows. */
  empty: React.ReactNode;
};

/**
 * The sync items in one section per status, conflicts first. One row is a
 * tab stop: the arrow keys, j and k move between the rows of the open
 * sections and show the row they reach, Space selects it, and Enter opens
 * it.
 */
export function SyncItemList({
  rows,
  activeId,
  onActivate,
  selection,
  isExpanded,
  isFolderOpen,
  onToggleFolder,
  onToggleSection,
  sectionActions,
  empty,
}: SyncItemListProps): React.ReactElement {
  const { ts, locale } = useI18n();
  const theme = useResolvedTheme();
  const buttons = React.useRef(new Map<string, HTMLButtonElement>());
  const sections = React.useMemo(() => {
    const byStatus = new Map<SyncStatus, SyncRow[]>();
    for (const row of rows) {
      const list = byStatus.get(row.item.status) ?? [];
      list.push(row);
      byStatus.set(row.item.status, list);
    }
    return STATUS_ORDER.flatMap((status) => {
      const list = byStatus.get(status);
      if (!list) return [];
      list.sort((a, b) => a.item.filePath.localeCompare(b.item.filePath));
      return [
        { status, ids: list.map((row) => row.itemId), root: fileTree(list) },
      ];
    });
  }, [rows]);

  // The rows that show, in the order the keys move through them.
  const groups = React.useMemo(
    () =>
      sections.map((section) => ({
        ...section,
        entries: isExpanded(section.status)
          ? visibleEntries(section.root, section.status, isFolderOpen)
          : [],
      })),
    [sections, isExpanded, isFolderOpen]
  );
  const shown = groups.flatMap(({ entries }) =>
    entries.flatMap((entry) => ('row' in entry ? [entry.row] : []))
  );
  const tabStop =
    shown.find((row) => row.itemId === activeId)?.itemId ?? shown[0]?.itemId;

  const moveTo = (row: SyncRow | undefined) => {
    if (!row) return;
    onActivate(row.itemId, false);
    buttons.current.get(row.itemId)?.focus();
  };

  const onRowKeyDown = (event: React.KeyboardEvent, row: SyncRow) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const index = shown.indexOf(row);
    const step = ROW_STEP[event.key];
    if (step !== undefined) {
      event.preventDefault();
      moveTo(shown[index + step]);
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      moveTo(event.key === 'Home' ? shown[0] : shown[shown.length - 1]);
    } else if (event.key === ' ' && selection) {
      event.preventDefault();
      selection.onToggle(row.itemId);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      onActivate(row.itemId, true);
    }
  };

  if (rows.length === 0) {
    return <>{empty}</>;
  }

  return (
    <div className="min-w-0 divide-y divide-border pb-2">
      {groups.map(({ status, ids, entries }) => {
        const meta = statusMeta[status];
        const open = isExpanded(status);
        const picked = selection
          ? ids.filter((id) => selection.selected.has(id)).length
          : 0;
        const listId = `sync-section-${status}`;
        const total = ids.length.toLocaleString(locale);
        const selectedCount = picked.toLocaleString(locale);
        const countLabel = picked
          ? ts('{picked} of {total} selected', { picked: selectedCount, total })
          : total;
        return (
          <section key={status} aria-label={ts(meta.section)}>
            <div className="sticky top-0 z-10 flex min-h-9 items-center gap-2 border-b border-border/60 bg-muted px-3">
              {selection && (
                <Checkbox
                  className="data-[state=indeterminate]:[&_svg]:hidden data-[state=indeterminate]:after:mx-auto data-[state=indeterminate]:after:block data-[state=indeterminate]:after:h-0.5 data-[state=indeterminate]:after:w-2 data-[state=indeterminate]:after:bg-foreground"
                  checked={
                    picked === 0
                      ? false
                      : picked === ids.length
                        ? true
                        : 'indeterminate'
                  }
                  onCheckedChange={() =>
                    selection.onToggleMany(ids, picked < ids.length)
                  }
                  aria-label={ts('Select all {section}', {
                    section: ts(meta.section),
                  })}
                />
              )}
              <button
                type="button"
                aria-expanded={open}
                aria-controls={listId}
                disabled={!onToggleSection}
                onClick={() => onToggleSection?.(status)}
                title={ts(meta.hint)}
                className="flex min-h-9 min-w-0 flex-1 items-center gap-1.5 rounded-sm py-1 text-left text-xs font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <ChevronRight
                  className={cn(
                    'size-3.5 shrink-0 text-muted-foreground transition-transform',
                    open && 'rotate-90'
                  )}
                  aria-hidden
                />
                {status === SyncStatus.conflict && (
                  <TriangleAlert
                    className="size-3.5 shrink-0 text-[var(--status-error)]"
                    aria-hidden
                  />
                )}
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {ts(meta.section)}
                </span>{' '}
                <span
                  title={picked ? countLabel : undefined}
                  className={cn(
                    'shrink-0 rounded border px-1.5 py-px text-[11px] font-medium tabular-nums',
                    picked
                      ? 'border-foreground bg-foreground text-background'
                      : 'border-border bg-card text-muted-foreground'
                  )}
                >
                  <span aria-hidden>
                    {picked ? `${selectedCount}/${total}` : total}
                  </span>
                  <span className="sr-only">{countLabel}</span>
                </span>
              </button>
              {sectionActions?.(status)}
            </div>
            {open && (
              <ul id={listId} className="py-1">
                {entries.map((entry) => {
                  // A deeply nested tree still leaves space for the file name.
                  const paddingLeft = `min(${12 + entry.depth * 14}px, 20%)`;
                  if (!('row' in entry)) {
                    const Icon = entry.open ? FolderOpen : Folder;
                    return (
                      <li key={'dir:' + entry.id}>
                        <button
                          type="button"
                          aria-expanded={entry.open}
                          disabled={!onToggleSection}
                          onClick={() => onToggleFolder(entry.id)}
                          title={entry.id.slice(status.length + 1)}
                          style={{ paddingLeft }}
                          className="flex min-h-9 w-full items-center gap-1.5 py-1 pr-3 text-left text-xs font-medium hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:min-h-8"
                        >
                          <ChevronRight
                            aria-hidden
                            className={cn(
                              'size-3 shrink-0',
                              entry.open && 'rotate-90'
                            )}
                          />
                          <Icon
                            aria-hidden
                            className="size-3.5 shrink-0 text-muted-foreground"
                          />
                          <span className="min-w-0 [overflow-wrap:anywhere]">
                            {entry.name}
                          </span>{' '}
                          <span className="ml-auto text-[11px] text-muted-foreground tabular-nums">
                            {entry.count.toLocaleString(locale)}
                          </span>
                        </button>
                      </li>
                    );
                  }
                  const { row } = entry;
                  return (
                    <SyncItemRow
                      key={'file:' + row.itemId}
                      theme={theme}
                      paddingLeft={paddingLeft}
                      showPath={!onToggleSection}
                      row={row}
                      active={row.itemId === activeId}
                      tabStop={row.itemId === tabStop}
                      selection={selection}
                      buttonRef={(element) => {
                        if (element) buttons.current.set(row.itemId, element);
                        else buttons.current.delete(row.itemId);
                      }}
                      onClick={() => onActivate(row.itemId, true)}
                      onKeyDown={(event) => onRowKeyDown(event, row)}
                    />
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

function SyncItemRow({
  theme,
  paddingLeft,
  showPath,
  row,
  active,
  tabStop,
  selection,
  buttonRef,
  onClick,
  onKeyDown,
}: {
  theme: ResolvedTheme;
  paddingLeft: string;
  showPath: boolean;
  row: SyncRow;
  active: boolean;
  tabStop: boolean;
  selection: SyncItemListProps['selection'];
  buttonRef: (element: HTMLButtonElement | null) => void;
  onClick: () => void;
  onKeyDown: (event: React.KeyboardEvent) => void;
}): React.ReactElement {
  const { ts } = useI18n();
  const { itemId, item, kind } = row;
  const selected = selection?.selected.has(itemId) ?? false;
  const separator = item.filePath.lastIndexOf('/');
  return (
    <li
      style={{ paddingLeft }}
      className={cn(
        'relative flex min-w-0 items-center gap-2 pr-3 text-xs',
        active
          ? 'bg-foreground/10 font-semibold before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-foreground'
          : selected
            ? 'bg-foreground/5 hover:bg-foreground/10'
            : 'hover:bg-muted/60'
      )}
    >
      {selection && (
        <Checkbox
          tabIndex={-1}
          checked={selected}
          onCheckedChange={() => selection.onToggle(itemId)}
          aria-label={ts('Select {item}', { item: itemId })}
        />
      )}
      <button
        ref={buttonRef}
        type="button"
        tabIndex={tabStop ? 0 : -1}
        aria-current={active ? 'true' : undefined}
        onClick={onClick}
        onKeyDown={onKeyDown}
        title={item.filePath}
        className="flex min-h-10 min-w-0 flex-1 scroll-mt-12 items-center gap-2 rounded-sm py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:min-h-8"
      >
        <SyncFileIcon path={item.filePath} kind={kind} theme={theme} />{' '}
        <span className="min-w-0 font-mono [overflow-wrap:anywhere]">
          {item.filePath.slice(separator + 1)}
          {showPath && separator > 0 && (
            <span
              aria-hidden
              className="block text-[11px] font-normal text-muted-foreground"
            >
              {item.filePath.slice(0, separator)}
            </span>
          )}
        </span>
      </button>
      <RelativeTime
        timestamp={statusTime(item)}
        fallback=""
        compact
        ago
        className="shrink-0 text-[11px] font-normal tabular-nums text-muted-foreground"
      />
    </li>
  );
}
