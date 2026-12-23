// SPDX-License-Identifier: GPL-3.0-or-later
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export type Definition = { id: string; name: string; level: string };
export const levels = ['viewer', 'operator', 'developer', 'manager', 'admin'];
const actions = [
  'View DAGs and history',
  'Run and stop DAGs',
  'Edit and delete DAGs',
  'Manage audit and manager functions',
  'Full administration, including users and settings',
];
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
          Permissions are cumulative. Selecting a higher level includes the
          levels below it.
        </p>
        <Button
          type="button"
          size="sm"
          onClick={() =>
            onChange(
              JSON.stringify([
                ...rows,
                { id: 'custom-' + crypto.randomUUID(), name: '', level: '' },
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
        const rank = levels.indexOf(row.level);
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
                {row.level || 'Choose permissions'}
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
              {actions.map((action, j) => (
                <label key={action} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={rank >= j}
                    onChange={(e) =>
                      edit(row.id, {
                        level: levels[e.target.checked ? j : j - 1] ?? '',
                      })
                    }
                  />
                  {action}
                </label>
              ))}
            </div>
            {row.level === 'admin' && (
              <p className="text-sm text-destructive">
                This grants full control of the server and its integrations.
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
