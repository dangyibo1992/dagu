// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { components, UserRole } from '@/api/v1/schema';
import { Search, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { I18nText } from '@/i18n/I18nText';
import { useI18n } from '@/i18n/I18nProvider';
import type { Project } from '@/lib/project';

type ProjectGrant = components['schemas']['ProjectGrant'];
type WorkspaceAccess = components['schemas']['WorkspaceAccess'];

/** The roles of a user or API key while projects are on. */
export type ProjectAccess = {
  /** The role in every project, or null for roles in single projects only. */
  role: UserRole | null;
  grants: ProjectGrant[];
};

const SERVER_ROLES = [
  { value: UserRole.admin, label: 'Admin' },
  { value: UserRole.manager, label: 'Manager' },
  { value: UserRole.developer, label: 'Developer' },
  { value: UserRole.operator, label: 'Operator' },
  { value: UserRole.viewer, label: 'Viewer' },
] as const;

// admin is server-wide only.
const GRANT_ROLES = SERVER_ROLES.filter(
  (role) => role.value !== UserRole.admin
);

const NO_ROLE = 'none';

function sortGrants(grants: ProjectGrant[]): ProjectGrant[] {
  return [...grants].sort((a, b) => a.project.localeCompare(b.project));
}

/**
 * The project access of a user or key as the API returns it. A key limited
 * to no workspace has no server-wide role.
 */
export function projectAccessOf(
  role: UserRole,
  workspaceAccess?: WorkspaceAccess,
  projectGrants?: ProjectGrant[]
): ProjectAccess {
  const serverWide = !workspaceAccess || workspaceAccess.all;
  return {
    role: serverWide ? role : null,
    grants: sortGrants(projectGrants ?? []),
  };
}

type AccessFields = {
  role?: UserRole;
  workspaceAccess?: WorkspaceAccess;
  projectGrants?: ProjectGrant[];
};

function sameGrants(a: ProjectGrant[], b: ProjectGrant[]): boolean {
  return JSON.stringify(sortGrants(a)) === JSON.stringify(sortGrants(b));
}

/**
 * The fields of a create or update request that carry access, given the
 * access saved before for an update. Fields the edit leaves as saved are
 * left out, so a change made in the meantime stays, and so do the workspace
 * grants, which the editor does not show.
 */
export function projectAccessPayload(
  access: ProjectAccess,
  saved?: {
    role: UserRole;
    workspaceAccess?: WorkspaceAccess;
    projectGrants?: ProjectGrant[];
  }
): AccessFields {
  const before =
    saved &&
    projectAccessOf(saved.role, saved.workspaceAccess, saved.projectGrants);
  const payload: AccessFields = {};
  if (!before || access.role !== before.role) {
    payload.role = access.role ?? UserRole.viewer;
    payload.workspaceAccess = { all: access.role !== null, grants: [] };
  }
  if (!before || !sameGrants(access.grants, before.grants)) {
    payload.projectGrants = access.grants;
  }
  return payload;
}

/** Whether access gives a role somewhere, as the server requires. */
export function hasProjectAccess(access: ProjectAccess): boolean {
  return access.role !== null || access.grants.length > 0;
}

/**
 * Edits a server-wide role and a role per project. Grants on projects the
 * list lacks are kept and shown by name.
 */
export function ProjectAccessEditor({
  value,
  onChange,
  projects,
  managedRole,
  managedRoleLabel,
  roleDisabled = false,
  grantsDisabled = false,
}: {
  value: ProjectAccess;
  onChange: (next: ProjectAccess) => void;
  projects: Project[];
  /** A role the identity provider sets: offered alone, or none server-wide. */
  managedRole?: UserRole;
  managedRoleLabel?: string;
  roleDisabled?: boolean;
  grantsDisabled?: boolean;
}) {
  const { t, ts, locale } = useI18n();
  const roleId = useId();
  const searchInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const granted = new Map(value.grants.map((grant) => [grant.project, grant]));
  const listed = new Set(projects.map((project) => project.name));
  const rows = [
    ...projects.map((project) => ({
      name: project.name,
      label: project.displayName || project.name,
    })),
    ...value.grants
      .filter((grant) => !listed.has(grant.project))
      .map((grant) => ({ name: grant.project, label: grant.project })),
  ];
  // A display name is not unique. Keep the project name visible and
  // distinguish duplicate labels for screen readers as well.
  const labels = new Set<string>();
  const duplicates = new Set<string>();
  for (const row of rows) {
    if (labels.has(row.label)) duplicates.add(row.label);
    labels.add(row.label);
  }
  const term = query.trim().toLowerCase();
  const visible = term
    ? rows.filter(
        ({ name, label }) =>
          name.toLowerCase().includes(term) ||
          label.toLowerCase().includes(term)
      )
    : rows;

  const setGrant = (project: string, role: UserRole | null) => {
    const others = value.grants.filter((grant) => grant.project !== project);
    onChange({
      ...value,
      grants: role ? sortGrants([...others, { project, role }]) : others,
    });
  };

  return (
    <div className="space-y-3">
      <div className="space-y-1.5 rounded-lg border border-border bg-muted/30 p-3">
        <Label htmlFor={roleId} className="text-sm">
          {t('common.serverWideRole')}
        </Label>
        <Select
          value={value.role ?? NO_ROLE}
          onValueChange={(role) =>
            onChange({
              ...value,
              role: role === NO_ROLE ? null : (role as UserRole),
            })
          }
          disabled={roleDisabled}
        >
          <SelectTrigger id={roleId} className="h-9 w-full bg-background">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_ROLE}>
              {t('common.noServerWideRole')}
            </SelectItem>
            {SERVER_ROLES.filter(
              (role) => !managedRole || role.value === managedRole
            ).map((role) => (
              <SelectItem key={role.value} value={role.value}>
                {managedRoleLabel ?? <I18nText text={role.label} />}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">
          {t('common.serverWideRoleHint')}
        </p>
      </div>

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span className="text-sm font-medium">
            {t('common.projectRoles')}
          </span>
          <span
            className="text-xs tabular-nums text-muted-foreground"
            role="status"
          >
            {ts('Assigned roles: {count}', {
              count: granted.size.toLocaleString(locale),
            })}
          </span>
        </div>
        {(rows.length > 5 || query) && (
          <div className="relative">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              ref={searchInput}
              className="h-9 px-8 text-xs"
              aria-label={ts('Search by project name or display name')}
              placeholder={ts('Search by project name or display name')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                // A search inside a user or key form must not submit it.
                if (event.key === 'Enter') event.preventDefault();
              }}
            />
            {query && (
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                className="absolute right-1 top-1/2 -translate-y-1/2"
                aria-label={ts('Clear')}
                onClick={() => {
                  setQuery('');
                  searchInput.current?.focus();
                }}
              >
                <X aria-hidden />
              </Button>
            )}
          </div>
        )}
        <div className="@container max-h-60 overflow-auto rounded-lg border border-border">
          {rows.length === 0 ? (
            <div className="px-3 py-2 text-sm text-muted-foreground">
              {t('common.noProjectRoles')}
            </div>
          ) : !visible.length ? (
            <p className="p-3 text-center text-xs text-muted-foreground">
              {ts('No projects match this search.')}
            </p>
          ) : (
            visible.map((row) => {
              const grant = granted.get(row.name);
              const label =
                duplicates.has(row.label) && row.name !== row.label
                  ? `${row.label} (${row.name})`
                  : row.label;
              return (
                <div
                  key={row.name}
                  data-granted={!!grant}
                  className="grid min-w-0 grid-cols-1 items-center gap-2 border-b border-border px-3 py-2 last:border-b-0 data-[granted=true]:bg-muted/40 @[22rem]:grid-cols-[minmax(0,1fr)_10rem]"
                >
                  <label className="flex min-w-0 items-center gap-2 text-sm">
                    <Checkbox
                      aria-label={label}
                      checked={!!grant}
                      disabled={grantsDisabled}
                      onCheckedChange={(checked) =>
                        setGrant(
                          row.name,
                          checked === true ? UserRole.viewer : null
                        )
                      }
                    />
                    <span className="min-w-0 whitespace-normal [overflow-wrap:anywhere]">
                      {row.label}
                      {row.name !== row.label && (
                        <span className="block font-mono text-xs text-muted-foreground">
                          {row.name}
                        </span>
                      )}
                    </span>
                  </label>
                  <Select
                    value={grant?.role ?? ''}
                    onValueChange={(role) =>
                      setGrant(row.name, role as UserRole)
                    }
                    disabled={grantsDisabled || !grant}
                  >
                    <SelectTrigger
                      className="h-8 w-full min-w-0 bg-background text-xs"
                      aria-label={`${label} ${t('common.projectRoles')}`}
                    >
                      <SelectValue placeholder={ts('No project role')} />
                    </SelectTrigger>
                    <SelectContent>
                      {GRANT_ROLES.map((role) => (
                        <SelectItem key={role.value} value={role.value}>
                          <I18nText text={role.label} />
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
