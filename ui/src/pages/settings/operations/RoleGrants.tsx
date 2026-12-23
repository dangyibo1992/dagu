// SPDX-License-Identifier: GPL-3.0-or-later
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Grant = { kind: string; name: string; role: string };
import { levels as roles, type Definition } from './Roles';

function read(value: string): Grant[] {
  return value ? JSON.parse(value) : [];
}

export function validateGrants(value: string) {
  const rows = read(value);
  const seen = new Set<string>();
  for (const row of rows) {
    if (
      !row.name.trim() ||
      row.name.trim() !== row.name ||
      (!roles.includes(row.role) && !row.role.startsWith('custom-'))
    ) {
      return 'Enter an exact group or subject and choose a role for each rule.';
    }
    const key = JSON.stringify([row.kind, row.name]);
    if (seen.has(key)) return 'Use one role per group or user.';
    seen.add(key);
  }
  return null;
}

export function RoleGrants({
  custom,
  value,
  onChange,
  disabled,
}: {
  custom: Definition[];
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const rows = read(value);
  const setRows = (next: Grant[]) => onChange(JSON.stringify(next));
  const edit = (index: number, patch: Partial<Grant>) =>
    setRows(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const style =
    'h-8 min-w-0 rounded-md border border-input bg-background px-2 text-sm';
  return (
    <div className="md:col-span-2 space-y-3 rounded-md border border-border p-3">
      <h4 className="text-sm font-semibold">Role assignments (RBAC)</h4>
      <p className="text-xs text-muted-foreground">
        Match exact groups from the ID token or a user’s subject (sub). A user
        rule overrides group rules. Custom group permissions combine. A matching
        built-in role takes precedence. Only matching identities get an account
        on first sign-in.
      </p>
      {rows.map((row, i) => (
        <div
          key={i}
          className="grid gap-2 md:grid-cols-[7rem_minmax(0,1fr)_8rem_auto]"
        >
          <select
            className={style}
            aria-label={`Principal type ${i + 1}`}
            value={row.kind}
            disabled={disabled}
            onChange={(e) => edit(i, { kind: e.target.value, name: '' })}
          >
            <option value="group">Group</option>
            <option value="user">User</option>
          </select>
          <Input
            className="h-8"
            aria-label={`Principal ${i + 1}`}
            autoComplete="off"
            placeholder={
              row.kind === 'user' ? 'OIDC subject (sub)' : 'Group name or ID'
            }
            value={row.name}
            disabled={disabled}
            onChange={(e) => edit(i, { name: e.target.value })}
          />
          <select
            className={style}
            aria-label={`Role ${i + 1}`}
            disabled={disabled}
            value={row.role}
            onChange={(e) => edit(i, { role: e.target.value })}
          >
            <option value="">Select role</option>
            {custom.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ({r.permissions.join(', ')})
              </option>
            ))}
            {roles.map((role) => (
              <option key={role} value={role}>
                {role}
              </option>
            ))}
          </select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={`Remove rule ${i + 1}`}
            disabled={disabled}
            onClick={() => setRows(rows.filter((_, idx) => idx !== i))}
          >
            Remove
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        onClick={() =>
          setRows([...rows, { kind: 'group', name: '', role: '' }])
        }
      >
        Add rule
      </Button>
    </div>
  );
}
