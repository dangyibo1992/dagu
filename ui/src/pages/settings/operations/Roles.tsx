// SPDX-License-Identifier: GPL-3.0-or-later
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export type Definition = { id: string; name: string; permissions: string[] };
export const levels = ['viewer', 'operator', 'developer', 'manager', 'admin'];
const actions = {
  view: 'View DAGs and history',
  execute: 'Run and stop DAGs',
  edit: 'Create and edit DAGs',
  delete: 'Delete DAGs',
  users: 'Manage users (list and enable or disable non-admin SSO accounts)',
};
export function definitions(raw?: string): Definition[] {
  return raw ? JSON.parse(raw) : [];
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
  const rows = definitions(value);
  function edit(id: string, patch: Partial<Definition>) {
    onChange(
      JSON.stringify(
        rows.map((row) => (row.id === id ? { ...row, ...patch } : row))
      )
    );
  }
  return (
    <div className="space-y-4 md:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">
          Select each permission separately. Add View for browsing DAGs in the
          UI. Server-wide restrictions still apply.
        </p>
        <Button
          type="button"
          size="sm"
          onClick={() =>
            onChange(
              JSON.stringify([
                ...rows,
                {
                  id: 'custom-' + crypto.randomUUID(),
                  name: '',
                  permissions: [],
                },
              ])
            )
          }
        >
          Create role
        </Button>
      </div>
      {rows.length === 0 && (
        <p className="rounded border border-dashed p-5 text-center text-sm text-muted-foreground">
          No custom roles yet. Create a role, choose its permissions, then save.
        </p>
      )}
      {rows.map((row, i) => {
        return (
          <div key={row.id} className="space-y-3 rounded-lg border p-4">
            <div className="flex flex-wrap items-center gap-3">
              <Input
                aria-label={`Role name ${i + 1}`}
                className="max-w-xs"
                placeholder="Role name"
                value={row.name}
                onChange={(e) => edit(row.id, { name: e.target.value })}
              />
              <span className="text-xs text-muted-foreground">
                {row.permissions.join(', ') || 'Choose permissions'}
                {used.has(row.id) ? ' · Assigned' : ''}
              </span>
              <Button
                className="ml-auto"
                variant="outline"
                size="sm"
                type="button"
                disabled={used.has(row.id)}
                onClick={() =>
                  onChange(JSON.stringify(rows.filter((r) => r.id !== row.id)))
                }
              >
                Remove role
              </Button>
            </div>
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              {Object.entries(actions).map(([key, action]) => (
                <label key={action} className="flex items-center gap-2">
                  <input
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
                  {action}
                </label>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
