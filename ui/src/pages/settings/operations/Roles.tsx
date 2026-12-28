// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useRef, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/I18nProvider';

export type Definition = { id: string; name: string; permissions: string[] };
export const levels = ['viewer', 'operator', 'developer', 'manager', 'admin'];
export const actions: Record<string, string> = {
  calendars: 'Manage calendars',
  view: 'View DAGs and history',
  execute: 'Run and stop DAGs',
  edit: 'Create and edit DAGs',
  delete: 'Delete DAGs',
  users: 'List users and enable or disable non-admin SSO accounts',
};
export function definitions(raw?: string): Definition[] {
  return raw ? JSON.parse(raw) : [];
}

function nameErrors(rows: Definition[]) {
  const counts = new Map<string, number>();
  const names = rows.map((row) => row.name.trim().toLowerCase());
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  const encoder = new TextEncoder();
  return rows.map(({ name }, i) => {
    const key = names[i]!;
    if (encoder.encode(name).length > 128)
      return 'Use at most 128 bytes for the role name.';
    if (levels.includes(key)) return 'This name belongs to a built-in role.';
    if (key && counts.get(key)! > 1) return 'Role names must be unique.';
    return null;
  });
}

export function validateRoles(raw?: string) {
  if (!raw) return 'Create a role first.';
  const rows = definitions(raw);
  if (rows.some((row) => !row.name.trim() || !row.permissions.length)) {
    return 'Enter a name and select permissions for each role.';
  }
  return nameErrors(rows).find(Boolean) ?? null;
}

export function Roles({
  value,
  onChange,
  used,
}: {
  value?: string;
  onChange: (value: string) => void;
  used: Set<string>;
}) {
  const { ts, t } = useI18n();
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState('all');
  const [removal, setRemoval] = useState<{ id: string; value?: string }>();
  const focusNew = useRef<string | null>(null);
  const rows = definitions(value);
  const errors = nameErrors(rows);
  const assigned = rows.filter((row) => used.has(row.id)).length;
  const filtered = rows
    .map((row, i) => ({ row, i }))
    .filter(
      ({ row }) =>
        (scope === 'all' || (scope === 'used') === used.has(row.id)) &&
        row.name.toLowerCase().includes(query.trim().toLowerCase())
    );
  const target =
    removal && removal.value === value && !used.has(removal.id)
      ? rows.find((r) => r.id === removal.id)
      : undefined;
  useEffect(() => {
    if (!target) setRemoval(undefined);
  }, [target]);
  function edit(id: string, patch: Partial<Definition>) {
    onChange(
      JSON.stringify(
        rows.map((row) => (row.id === id ? { ...row, ...patch } : row))
      )
    );
  }
  function clearFilters() {
    setQuery('');
    setScope('all');
  }
  function add() {
    clearFilters();
    const id = 'custom-' + crypto.randomUUID();
    focusNew.current = id;
    onChange(JSON.stringify([...rows, { id, name: '', permissions: [] }]));
  }
  return (
    <div className="min-w-0 space-y-3 sm:col-span-2">
      <div className="flex flex-wrap items-center gap-2">
        {rows.length > 0 && (
          <>
            <label className="relative min-w-0 flex-1 basis-44">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-2 top-2 size-4 text-muted-foreground"
              />
              <Input
                type="search"
                aria-label={ts('Search roles')}
                placeholder={ts('Search roles')}
                value={query}
                className="h-8 pl-8 text-xs"
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.preventDefault();
                }}
              />
            </label>
            <select
              className="h-8 min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-xs tabular-nums"
              aria-label={ts('Filter by assignment')}
              value={scope}
              onChange={(e) => setScope(e.target.value)}
            >
              <option value="all">
                {ts('All')} ({rows.length})
              </option>
              <option value="used">
                {ts('Assigned')} ({assigned})
              </option>
              <option value="free">
                {ts('Unassigned')} ({rows.length - assigned})
              </option>
            </select>
          </>
        )}
        <Button type="button" size="sm" onClick={add}>
          <Plus aria-hidden className="size-3.5" />
          {ts('Create role')}
        </Button>
      </div>
      {rows.length === 0 ? (
        <p className="rounded border border-dashed p-4 text-center text-sm text-muted-foreground">
          {ts(
            'No custom roles yet. Create a role, choose its permissions, then save.'
          )}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          {ts(
            'Select permissions separately. Include View to browse DAGs. Server restrictions still apply.'
          )}
        </p>
      )}
      {filtered.length === 0 && rows.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-2 rounded-md border border-dashed p-3 text-xs text-muted-foreground">
          {ts('No matching roles.')}
          <Button
            variant="outline"
            type="button"
            size="sm"
            onClick={clearFilters}
          >
            {ts('Clear filters')}
          </Button>
        </div>
      )}
      {filtered.map(({ row, i }) => {
        const inUse = used.has(row.id);
        const error = errors[i];
        const label = ts('Role name {index}', { index: i + 1 });
        return (
          <div
            key={row.id}
            role="group"
            aria-label={row.name.trim() || ts('Role {index}', { index: i + 1 })}
            className="min-w-0 rounded-lg border"
          >
            <div className="flex flex-wrap items-center gap-2 rounded-t-lg border-b bg-muted/40 p-2">
              <Input
                aria-label={label}
                aria-invalid={!!error}
                ref={(el) => {
                  if (el && focusNew.current === row.id) {
                    focusNew.current = null;
                    el.focus();
                  }
                }}
                className="h-8 min-w-0 flex-1 basis-44 bg-background text-sm"
                placeholder={ts('Role name')}
                value={row.name}
                onChange={(e) => {
                  // Keep a matching role mounted while its name changes.
                  if (
                    !e.target.value
                      .toLowerCase()
                      .includes(query.trim().toLowerCase())
                  )
                    setQuery('');
                  edit(row.id, { name: e.target.value });
                }}
              />
              <span className="text-xs tabular-nums text-muted-foreground">
                {ts('Permissions {count}/{total}', {
                  count: row.permissions.length,
                  total: Object.keys(actions).length,
                })}
              </span>
              <span className="rounded border bg-background px-1.5 py-0.5 text-xs">
                {ts(inUse ? 'Assigned' : 'Unassigned')}
              </span>
              <Button
                className="ml-auto"
                variant="outline"
                size="sm"
                type="button"
                disabled={inUse}
                onClick={() => setRemoval({ id: row.id, value })}
              >
                {ts('Remove role')}
              </Button>
            </div>
            {error && (
              <p role="alert" className="px-3 pt-2 text-xs text-error">
                {ts(error)}
              </p>
            )}
            <div className="grid gap-x-3 gap-y-1 px-3 py-2 text-xs md:grid-cols-2">
              {Object.entries(actions).map(([key, action]) => (
                <label
                  key={key}
                  className="flex min-h-6 cursor-pointer items-center gap-2"
                >
                  <input
                    className="size-3.5 shrink-0 accent-foreground"
                    type="checkbox"
                    checked={row.permissions.includes(key)}
                    onChange={(e) =>
                      edit(row.id, {
                        permissions: e.target.checked
                          ? [...row.permissions, key]
                          : row.permissions.filter((k) => k !== key),
                      })
                    }
                  />
                  {key === 'calendars' ? t('calendar.manage') : ts(action)}
                </label>
              ))}
            </div>
            {inUse && (
              <p className="border-t px-3 py-2 text-xs text-muted-foreground">
                {ts(
                  'Changes affect assigned identities. Remove OIDC rules before deleting this role.'
                )}
              </p>
            )}
          </div>
        );
      })}
      <ConfirmDialog
        visible={!!target}
        title={ts('Remove role')}
        buttonText={ts('Remove')}
        initialFocus="cancel"
        submitOnEnter={false}
        restoreFocus
        dismissModal={() => setRemoval(undefined)}
        onSubmit={() => {
          if (!target) return;
          setRemoval(undefined);
          onChange(JSON.stringify(rows.filter((r) => r.id !== target.id)));
        }}
      >
        <p className="mb-2 text-sm font-medium [overflow-wrap:anywhere]">
          {target?.name.trim() || target?.id}
        </p>
        <p className="text-sm text-muted-foreground">
          {ts('This removal takes effect when you save.')}
        </p>
      </ConfirmDialog>
    </div>
  );
}
