// Copyright (C) 2026 Yota Hamada
// SPDX-License-Identifier: GPL-3.0-or-later

import { useMemo } from 'react';
import { components, ServiceAccountManager } from '@/api/v1/schema';
import { RoleBadge } from '@/components/project/RoleBadge';
import { Badge } from '@/components/ui/badge';
import { useI18n } from '@/i18n/I18nProvider';
import { I18nText } from '@/i18n/I18nText';
import { useProjects } from '@/contexts/ProjectContext';

export type ServiceAccount = components['schemas']['ServiceAccount'];

/** The Service accounts page, which lists the accounts. */
export const SERVICE_ACCOUNTS_PATH = '/service-accounts';

/** The page of one service account. */
export function serviceAccountPath(id: string): string {
  return `${SERVICE_ACCOUNTS_PATH}/${encodeURIComponent(id)}`;
}

/** What the API client answers for a request that may be refused. */
export type APIResult = {
  error?: { code?: string; message?: string };
  response: Pick<Response, 'ok' | 'status'>;
};

/** A request that failed before the server answered, such as on a timeout. */
type Failure = {
  data?: undefined;
  error?: undefined;
  response: { ok: false; status: 0 };
};

/** The answer of a request, or a Failure when the server gave none. */
export function orFailure<T>(request: Promise<T>): Promise<T | Failure> {
  return request.catch((): Failure => ({ response: { ok: false, status: 0 } }));
}

/** The request a refusal answers, which decides how its status reads. */
export type Request = 'account' | 'key';

/**
 * Plain words, in English for translation, for a refused request of the
 * service-account API.
 */
export function refusalMessage(result: APIResult, request: Request): string {
  switch (result.response.status) {
    case 404:
      return 'The service account or key no longer exists, or you no longer manage it.';
    case 409:
      if (request === 'account') {
        return 'A service account with this name already exists.';
      }
      // The key limit answers "conflict"; a taken name, "already_exists".
      return result.error?.code === 'conflict'
        ? 'A service account holds at most 10 keys. Delete one of its keys to create another.'
        : 'An API key with this name already exists.';
    case 403:
      // A key refusal, the install's key limit included, keeps the
      // server's words.
      if (request === 'account') {
        return 'Only an admin can give a service account a server-wide role, a workspace grant, or a grant on a project you do not manage.';
      }
  }
  return result.error?.message || 'The request failed.';
}

/** Shows an account's role, and each of its project and workspace grants. */
export function AccessSummary({ account }: { account: ServiceAccount }) {
  const { enabled: projectsOn } = useProjects();
  const { ts } = useI18n();
  const grants = [
    ...(account.projectGrants ?? []).map((grant) => ({
      type: 'Project',
      name: grant.project,
      role: grant.role,
    })),
    ...(account.workspaceAccess.all ? [] : account.workspaceAccess.grants).map(
      (grant) => ({
        type: 'Workspace',
        name: grant.workspace,
        role: grant.role,
      })
    ),
  ];
  return (
    <div className="flex min-w-0 flex-col items-start gap-1 text-xs [overflow-wrap:anywhere]">
      {account.workspaceAccess.all && (
        <span className="flex flex-wrap items-center gap-1.5">
          <RoleBadge
            role={account.role}
            workspaceAccess={account.workspaceAccess}
          />
          <span className="text-muted-foreground">
            {projectsOn ? ts('All projects') : ts('All workspaces')}
          </span>
        </span>
      )}
      {!account.workspaceAccess.all && grants.length === 0 && (
        <span className="text-muted-foreground">{ts('No access grants')}</span>
      )}
      {grants.map((grant) => (
        <span
          key={`${grant.type}:${grant.name}`}
          className="whitespace-normal break-words text-xs text-muted-foreground"
        >
          <I18nText text={grant.type} /> {grant.name}: {grant.role}
        </span>
      ))}
    </div>
  );
}

/** Shows whether an account's keys work, as the users list shows a user. */
export function AccountState({ disabled }: { disabled: boolean }) {
  return (
    <Badge variant={disabled ? 'default' : 'outline'}>
      <I18nText text={disabled ? 'Disabled' : 'Enabled'} />
    </Badge>
  );
}

/**
 * Marks an account, or a key of an account, that the server configuration
 * manages. The UI can only disable and enable such an account.
 */
export function ManagedBadge({
  managedBy,
}: {
  managedBy?: ServiceAccountManager;
}) {
  const { ts } = useI18n();
  if (managedBy !== ServiceAccountManager.config) {
    return null;
  }
  return (
    <Badge variant="outline">
      {ts('Managed by {provider}', { provider: 'Config' })}
    </Badge>
  );
}

/** Use one local-time formatter for the entire table. */
export function useAccountTime() {
  const { locale, ts } = useI18n();
  const format = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    [locale]
  );
  return (value?: string | null) => {
    if (!value) return ts('Never');
    const date = Date.parse(value);
    return Number.isFinite(date) ? (
      <time dateTime={value}>{format.format(date)}</time>
    ) : (
      '—'
    );
  };
}

/**
 * Stands in for a page whose node refuses the user with 403, in the words
 * the API keys page uses for a user who may not manage keys.
 */
export function NoPermission() {
  return (
    <div className="flex items-center justify-center h-64">
      <p className="text-muted-foreground">
        <I18nText text={'You do not have permission to access this page.'} />
      </p>
    </div>
  );
}
