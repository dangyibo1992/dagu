// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState } from 'react';
import { Plus, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FieldSelect } from '@/components/ui/field-select';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/I18nProvider';
import { actions, levels as roles, type Definition } from './Roles';

export type Grant = { kind: string; name: string; role: string };
const scope = new Map([
  ['viewer', 'View DAGs and history'],
  ['operator', 'View, run and stop DAGs'],
  ['developer', 'View, run, stop, edit and delete DAGs'],
  ['manager', 'Developer access and project audit logs'],
  ['admin', 'Full system access including user management'],
]);

export function readGrants(value: string): Grant[] {
  return value ? JSON.parse(value) : [];
}

export function validateGrants(value: string) {
  const rows = readGrants(value);
  const seen = new Set<string>();
  for (const row of rows) {
    if (
      (row.kind !== 'group' && row.kind !== 'user') ||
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

export function useRoleLabel(custom: Definition[]) {
  const { ts } = useI18n();
  const byId = new Map(custom.map((role) => [role.id, role]));
  return (role: string) =>
    byId.get(role)?.name ??
    (roles.includes(role)
      ? ts(role.charAt(0).toUpperCase() + role.slice(1))
      : role);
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
  const { ts } = useI18n();
  const [removal, setRemoval] = useState<{ index: number; value: string }>();
  const rows = readGrants(value);
  const target =
    !disabled && removal?.value === value ? rows[removal.index] : undefined;
  useEffect(() => {
    if (!target) setRemoval(undefined);
  }, [target]);
  const byId = new Map(custom.map((role) => [role.id, role]));
  const groupCount = rows.filter((row) => row.kind === 'group').length;
  const setRows = (next: Grant[]) => onChange(JSON.stringify(next));
  const edit = (index: number, patch: Partial<Grant>) =>
    setRows(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const style = 'h-8 min-w-0 w-full px-2 text-sm';
  const roleName = useRoleLabel(custom);
  const roleOptions = [
    { value: '', label: ts('Select role') },
    ...custom.map(({ id, name }) => ({
      value: id,
      label: name,
      group: ts('Custom roles'),
    })),
    ...roles.map((role) => ({
      value: role,
      label: roleName(role),
      group: ts('Built-in roles'),
    })),
  ];
  return (
    <div className="sm:col-span-2 min-w-0 space-y-3 rounded-md border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-semibold">
          {ts('Role assignments (RBAC)')}
        </h4>
        <span className="text-xs text-muted-foreground tabular-nums">
          {ts('Groups {groups} · Users {users}', {
            groups: groupCount,
            users: rows.length - groupCount,
          })}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="ml-auto"
          disabled={disabled}
          onClick={() =>
            setRows([...rows, { kind: 'group', name: '', role: '' }])
          }
        >
          <Plus aria-hidden className="size-3.5" />
          {ts('Add rule')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {ts(
          'Match an exact OIDC group or subject (sub). Only matching identities get new accounts. User rules override groups. Built-in group roles take priority, otherwise custom permissions combine.'
        )}
      </p>
      {rows.map((row, i) => {
        const permissions = byId.get(row.role)?.permissions;
        const builtIn = scope.get(row.role);
        const label = { index: i + 1 };
        return (
          <div key={i} className="min-w-0 space-y-2 border-t pt-3">
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-2 lg:grid-cols-[minmax(6rem,1fr)_minmax(6rem,2fr)_minmax(7rem,1.5fr)_auto]">
              <FieldSelect
                className={style + ' col-span-2 lg:col-span-1'}
                aria-label={ts('Principal type {index}', label)}
                value={row.kind}
                disabled={disabled}
                onValueChange={(kind) => edit(i, { kind, name: '', role: '' })}
                options={[
                  { value: 'group', label: ts('Group') },
                  { value: 'user', label: ts('User') },
                ]}
              />
              <Input
                className="col-span-2 h-8 lg:col-span-1"
                aria-label={ts('Principal {index}', label)}
                autoComplete="off"
                placeholder={ts(
                  row.kind === 'user'
                    ? 'OIDC subject (sub)'
                    : 'Group name or ID'
                )}
                value={row.name}
                disabled={disabled}
                onChange={(e) => edit(i, { name: e.target.value })}
              />
              <FieldSelect
                className={style}
                aria-label={ts('Role {index}', label)}
                disabled={disabled}
                value={row.role}
                onValueChange={(role) => edit(i, { role })}
                options={roleOptions}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={ts('Remove rule {index}', label)}
                disabled={disabled}
                onClick={() => setRemoval({ index: i, value })}
              >
                {ts('Remove')}
              </Button>
            </div>
            {row.role && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                {row.role === 'admin' && (
                  <ShieldAlert aria-hidden className="size-4 text-foreground" />
                )}
                <span className="font-medium text-foreground [overflow-wrap:anywhere]">
                  {roleName(row.role)}
                </span>
                {permissions?.map((key) => (
                  <span key={key} className="rounded bg-muted px-1.5 py-1">
                    {ts(actions[key] ?? key)}
                  </span>
                ))}
                {builtIn && <span>{ts(builtIn)}</span>}
              </div>
            )}
          </div>
        );
      })}
      <ConfirmDialog
        visible={!!target}
        title={ts('Remove assignment')}
        buttonText={ts('Remove')}
        initialFocus="cancel"
        submitOnEnter={false}
        restoreFocus
        dismissModal={() => setRemoval(undefined)}
        onSubmit={() => {
          if (!target) return;
          setRemoval(undefined);
          setRows(rows.filter((row) => row !== target));
        }}
      >
        {target && (
          <p className="mb-2 text-sm font-medium [overflow-wrap:anywhere]">
            {ts(target.kind === 'user' ? 'User' : 'Group')} ·{' '}
            <bdi>{target.name || '—'}</bdi> →{' '}
            <bdi>{roleName(target.role) || '—'}</bdi>
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          {ts('This removal takes effect when you save.')}
        </p>
      </ConfirmDialog>
    </div>
  );
}
