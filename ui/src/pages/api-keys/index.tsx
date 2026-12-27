// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Link } from 'react-router-dom';
import { components, UserRole } from '@/api/v1/schema';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useCanManageAPIKeys, useIsAdmin } from '@/contexts/AuthContext';
import { RoleBadge } from '@/components/project/RoleBadge';
import { getSessionHeaders } from '@/lib/authHeaders';
import { useConfig } from '@/contexts/ConfigContext';

import ConfirmModal from '@/components/ui/confirm-dialog';
import {
  AlertTriangle,
  Bot,
  KeyRound,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ConnectAgentDialog } from '@/features/mcp-clients/ConnectAgentDialog';
import { APIKeyFormModal } from './APIKeyFormModal';
import { surfaceLabel } from './keyForm';
import { ManagedBadge, serviceAccountPath } from '../service-accounts/shared';
import { KeyDialog, RotateKeyDialog } from '../service-accounts/dialogs';
import { I18nText } from '@/i18n/I18nText';
import { useI18n } from '@/i18n/I18nProvider';
import { useProjects } from '@/contexts/ProjectContext';
import { I18nProps } from '@/i18n/I18nProps';
import { I18nTemplate } from '@/i18n/I18nTemplate';

type APIKey = components['schemas']['APIKey'];
type APIKeyAccess = components['schemas']['APIKeyAccess'];

/** Roles from lowest to highest. */
const ROLE_RANK: string[] = [
  UserRole.viewer,
  UserRole.operator,
  UserRole.developer,
  UserRole.manager,
  UserRole.admin,
];

/** The role access has in every scope, if any. */
function serverRole(access: APIKeyAccess): UserRole | undefined {
  return access.workspaceAccess.all ? access.role : undefined;
}

/** The role access has in a workspace, if any. */
function workspaceRole(
  access: APIKeyAccess,
  workspace: string
): UserRole | undefined {
  return (
    serverRole(access) ??
    access.workspaceAccess.grants.find((grant) => grant.workspace === workspace)
      ?.role
  );
}

/** The role access has in a project: the higher of the server-wide role and the grant. */
function projectRole(
  access: APIKeyAccess,
  project: string
): UserRole | undefined {
  const server = serverRole(access);
  const granted = access.projectGrants?.find(
    (grant) => grant.project === project
  )?.role;
  if (!server || !granted) {
    return server ?? granted;
  }
  return ROLE_RANK.indexOf(granted) > ROLE_RANK.indexOf(server)
    ? granted
    : server;
}

/** Reports whether role ranks below other. */
function ranksBelow(role: UserRole, other: UserRole): boolean {
  return ROLE_RANK.indexOf(role) < ROLE_RANK.indexOf(other);
}

/**
 * Describes access, each scope keyed by its type and name, so that equal
 * access in any order compares equal.
 */
function accessSignature(access: APIKeyAccess): string {
  const scopes = [
    ...access.workspaceAccess.grants.map(
      (grant) => `workspace:${grant.workspace}=${grant.role}`
    ),
    ...(access.projectGrants ?? []).map(
      (grant) => `project:${grant.project}=${grant.role}`
    ),
  ].sort();
  return [access.role, String(access.workspaceAccess.all), ...scopes].join('|');
}

/** A scope a key reaches, with the role it runs with and its own role there. */
type ScopeAccess = {
  key: string;
  label: string;
  role: UserRole;
  own?: UserRole;
};

/**
 * Lists the scopes that effective reaches: the server, then each workspace
 * and project, each with the key's own role there.
 */
function scopesOf(own: APIKeyAccess, effective: APIKeyAccess): ScopeAccess[] {
  const scopes: ScopeAccess[] = [];
  const server = serverRole(effective);
  if (server) {
    scopes.push({
      key: 'server',
      label: '',
      role: server,
      own: serverRole(own),
    });
  }
  for (const grant of effective.workspaceAccess.grants) {
    scopes.push({
      key: `workspace:${grant.workspace}`,
      label: grant.workspace,
      role: grant.role,
      own: workspaceRole(own, grant.workspace),
    });
  }
  for (const grant of effective.projectGrants ?? []) {
    scopes.push({
      key: `project:${grant.project}`,
      label: grant.project,
      role: projectRole(effective, grant.project) ?? grant.role,
      own: projectRole(own, grant.project),
    });
  }
  return scopes;
}

/**
 * Shows, when a user's key's effective access differs from its own, the
 * whole effective access: the server-wide role and every workspace and
 * project the key reaches, with its own role beside each one the owner
 * lowers. Shows nothing when the two are equal.
 */
function OwnerLimit({ apiKey }: { apiKey: APIKey }): React.ReactElement | null {
  const { t } = useI18n();
  const { enabled: projectsOn } = useProjects();
  const effective = apiKey.effectiveAccess;
  if (!effective || accessSignature(effective) === accessSignature(apiKey)) {
    return null;
  }
  const scopes = scopesOf(apiKey, effective);
  const typeOf = (scope: ScopeAccess) =>
    scope.key === 'server' ? (
      t('common.serverWideRole')
    ) : (
      <>
        <I18nText
          text={scope.key.startsWith('project:') ? 'Project' : 'Workspace'}
        />{' '}
        {scope.label}
      </>
    );
  return (
    <div className="mt-1 flex max-w-[200px] flex-col items-start gap-0.5 whitespace-normal break-words text-xs text-muted-foreground">
      <span className="flex items-center gap-1">
        <AlertTriangle className="h-3 w-3 shrink-0 text-warning" />
        <I18nText text="Limited by the owner's access" />
      </span>
      {scopes.length === 0 && (
        <span>
          <I18nText
            text={projectsOn ? 'No project roles' : 'No workspace roles'}
          />
        </span>
      )}
      {scopes.map((scope) => (
        <span key={scope.key}>
          {typeOf(scope)}:{' '}
          {scope.own && ranksBelow(scope.role, scope.own)
            ? `${scope.own} → ${scope.role}`
            : scope.role}
        </span>
      ))}
    </div>
  );
}

function isServiceAccountKey(key: APIKey): boolean {
  return key.attributionClass !== 'user_owned';
}

function attributionLabel(key: APIKey, ts: (text: string) => string): string {
  if (!isServiceAccountKey(key)) {
    return key.ownerUsername || key.ownerUserId || ts('User owned');
  }
  return key.serviceAccountName || ts('Service account');
}

/** The page of a service-account key's account, where its keys are managed. */
function accountPath(key: APIKey): string | undefined {
  return isServiceAccountKey(key) && key.serviceAccountId
    ? serviceAccountPath(key.serviceAccountId)
    : undefined;
}

/**
 * Lists the API keys of the selected node. Another node starts a fresh
 * list, so no row of the previous node stays to act on while the next one
 * loads.
 */
export default function APIKeysPage() {
  const remoteNode = useContext(AppBarContext).selectedRemoteNode || 'local';
  const canManage = useCanManageAPIKeys();
  if (!canManage) {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-muted-foreground">
          <I18nText text={'You do not have permission to access this page.'} />
        </p>
      </div>
    );
  }
  return <APIKeysList key={remoteNode} />;
}

function ownerLimited(key: APIKey) {
  return (
    !!key.effectiveAccess &&
    accessSignature(key.effectiveAccess) !== accessSignature(key)
  );
}

function KeyAccess({ apiKey }: { apiKey: APIKey }) {
  const { ts, t } = useI18n();
  return (
    <div className="flex min-w-0 flex-col items-start gap-1 [overflow-wrap:anywhere]">
      <RoleBadge role={apiKey.role} workspaceAccess={apiKey.workspaceAccess} />
      {apiKey.workspaceAccess.all && (
        <span className="text-muted-foreground">
          {t('common.serverWideRole')}
        </span>
      )}
      {apiKey.workspaceAccess.grants.map((g) => (
        <span key={g.workspace}>
          {ts('Workspace')} {g.workspace} · {g.role}
        </span>
      ))}
      {apiKey.projectGrants?.map((g) => (
        <span key={g.project}>
          {ts('Project')} {g.project} · {g.role}
        </span>
      ))}
      <OwnerLimit apiKey={apiKey} />
    </div>
  );
}

// The API reports expiry, not whether the owner is enabled. A key
// without an expiry date is not necessarily usable.
const keyFilters = [
  ['all', 'All', () => true],
  ['permanent', 'No expiry', (key: APIKey) => !key.expired && !key.expiresAt],
  [
    'scheduled',
    'Expiry scheduled',
    (key: APIKey) => !key.expired && !!key.expiresAt,
  ],
  ['expired', 'Expired', (key: APIKey) => !!key.expired],
  ['unused', 'Never used', (key: APIKey) => !key.lastUsedAt],
  ['limited', 'Owner limits', ownerLimited],
] as const;

function APIKeysList() {
  const config = useConfig();
  const isAdmin = useIsAdmin();
  const { ts, locale } = useI18n();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<(typeof keyFilters)[number][0]>('all');
  const [revoking, setRevoking] = useState(false);
  const [revokeError, setRevokeError] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const requestId = useRef(0);
  const appBarContext = useContext(AppBarContext);
  const [apiKeys, setApiKeys] = useState<APIKey[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modal states
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [connectingAgent, setConnectingAgent] = useState(false);
  const [editingKey, setEditingKey] = useState<APIKey | null>(null);
  const [deletingKey, setDeletingKey] = useState<APIKey | null>(null);
  const [rotatingKey, setRotatingKey] = useState<APIKey | null>(null);

  // Set page title
  useEffect(() => {
    appBarContext.setTitle(ts('API Keys'));
  }, [appBarContext, ts]);

  const fetchAPIKeys = useCallback(async () => {
    const id = ++requestId.current;
    setIsLoading(true);
    setLoadFailed(false);
    try {
      const remoteNode = appBarContext.selectedRemoteNode || 'local';
      const response = await fetch(
        `${config.apiURL}/api-keys?remoteNode=${encodeURIComponent(remoteNode)}`,
        {
          headers: getSessionHeaders(),
        }
      );

      if (!response.ok) {
        throw new Error('Failed to fetch API keys');
      }

      const data = await response.json();
      if (id === requestId.current) setApiKeys(data.apiKeys || []);
    } catch {
      if (id === requestId.current) {
        setLoadFailed(true);
        setApiKeys([]);
      }
    } finally {
      if (id === requestId.current) setIsLoading(false);
    }
  }, [config.apiURL, appBarContext.selectedRemoteNode]);

  useEffect(() => {
    fetchAPIKeys();
  }, [fetchAPIKeys]);

  const handleDeleteKey = async () => {
    if (
      revokeError ||
      !deletingKey ||
      deletingKey.serviceAccountManagedBy ||
      revoking
    )
      return;
    setRevoking(true);
    setRevokeError(false);

    try {
      const remoteNode = appBarContext.selectedRemoteNode || 'local';
      const response = await fetch(
        `${config.apiURL}/api-keys/${encodeURIComponent(deletingKey.id)}?remoteNode=${encodeURIComponent(remoteNode)}`,
        {
          method: 'DELETE',
          headers: getSessionHeaders(),
        }
      );

      if (!response.ok) {
        setRevokeError(true);
        return;
      }
      setError(null);
      setDeletingKey(null);
      fetchAPIKeys();
    } catch {
      setRevokeError(true);
    } finally {
      setRevoking(false);
    }
  };

  const dates = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const formatDate = (date: string) =>
    Number.isNaN(Date.parse(date)) ? '—' : dates.format(new Date(date));
  const query = search.trim().toLowerCase();
  const matching = query
    ? apiKeys.filter((k) =>
        [
          k.name,
          k.description,
          k.keyPrefix,
          attributionLabel(k, ts),
          k.role,
          ...k.workspaceAccess.grants.map((g) => g.workspace),
          ...(k.projectGrants ?? []).map((g) => g.project),
          ...(k.allowedSurfaces ?? []).map(surfaceLabel),
        ].some((part) => part?.toLowerCase().includes(query))
      )
    : apiKeys;
  const visibleKeys = matching.filter(
    keyFilters.find(([id]) => id === filter)![2]
  );

  return (
    <div className="@container flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            <I18nText text={'API Keys'} />
          </h1>
          <p className="text-xs text-muted-foreground">
            <I18nText text={'Manage API keys for programmatic access'} />
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* The dialog connects agents to this server's own endpoint, with
              keys for every workspace, which only an admin may create, and
              only built-in authentication keeps keys. */}
          {isAdmin &&
            config.authMode === 'builtin' &&
            (appBarContext.selectedRemoteNode || 'local') === 'local' && (
              <Button
                onClick={() => setConnectingAgent(true)}
                size="sm"
                variant="outline"
                className="h-8"
              >
                <Bot className="h-4 w-4 mr-1.5" />
                <I18nText text={'Connect an AI agent'} />
              </Button>
            )}
          <Button
            onClick={() => setShowCreateModal(true)}
            size="sm"
            variant="primary"
            className="h-8"
          >
            <Plus className="h-4 w-4 mr-1.5" />
            <I18nText text={'Create API Key'} />
          </Button>
        </div>
      </div>

      {error && (
        <div className="p-3 text-sm text-destructive bg-destructive/10 rounded-md">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 basis-full @lg:basis-64 @lg:flex-1 @lg:max-w-sm">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            autoComplete="off"
            data-testid="api-key-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={ts('Search keys, owners, scopes or surfaces')}
            placeholder={ts('Search keys, owners, scopes or surfaces')}
            className="h-8 pl-8 text-xs"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {keyFilters.map(([id, label, predicate]) => (
            <Button
              key={id}
              data-testid={'api-key-filter-' + id}
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              variant="ghost"
              size="sm"
              className="h-7 gap-1 rounded-md px-2 text-xs aria-pressed:bg-foreground aria-pressed:text-background"
            >
              {ts(label)}{' '}
              <span className="tabular-nums opacity-80">
                {matching.filter(predicate).length}
              </span>
            </Button>
          ))}
        </div>
        <Button
          variant="outline"
          size="icon-sm"
          disabled={isLoading}
          className="ml-auto"
          onClick={() => {
            setError(null);
            fetchAPIKeys();
          }}
          aria-label={ts('Refresh')}
          title={ts('Refresh')}
        >
          <RotateCw aria-hidden className="size-3.5" />
        </Button>
      </div>
      <div aria-busy={isLoading}>
        <Table className="table-fixed text-xs @max-[56rem]:block">
          <TableHeader className="@max-[56rem]:sr-only">
            <TableRow>
              <TableHead className="w-[20%]">{ts('Name')}</TableHead>
              <TableHead className="w-[19%]">{ts('Role')}</TableHead>
              <TableHead className="w-[14%]">{ts('Surfaces')}</TableHead>
              <TableHead className="w-[16%]">{ts('Identity')}</TableHead>
              <TableHead>{ts('Last Used')}</TableHead>
              <TableHead>{ts('Expires')}</TableHead>
              <TableHead className="w-14">
                <span className="sr-only">{ts('Actions')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="@max-[56rem]:block">
            {isLoading || !visibleKeys.length ? (
              <TableRow className="@max-[56rem]:block">
                <TableCell
                  colSpan={7}
                  className="text-center text-xs text-muted-foreground py-8 @max-[56rem]:block"
                >
                  {isLoading ? (
                    ts('Loading API keys...')
                  ) : loadFailed ? (
                    <span role="alert">
                      {ts('Could not load API keys. Refresh to retry.')}
                    </span>
                  ) : apiKeys.length === 0 ? (
                    ts('No API keys found. Create one to get started.')
                  ) : (
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {ts('No matches')}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setSearch('');
                          setFilter('all');
                        }}
                      >
                        {ts('Clear key filters')}
                      </Button>
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ) : (
              visibleKeys.map((key) => (
                <TableRow
                  key={key.id}
                  data-testid="api-key-row"
                  className="[&>td]:min-w-0 [&>td]:text-xs [&>td]:[overflow-wrap:anywhere] @max-[56rem]:grid @max-[56rem]:grid-cols-2 @max-[56rem]:py-1 @max-[56rem]:[&>td]:py-1.5"
                >
                  <TableCell className="@max-[56rem]:col-span-full @max-[56rem]:row-start-1 @max-[56rem]:pr-14">
                    <div className="flex items-start gap-1.5 font-medium">
                      <KeyRound
                        aria-hidden
                        className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                      />
                      {key.name}
                    </div>
                    <code
                      className="ml-5 text-muted-foreground"
                      title={ts('Key Prefix')}
                    >
                      {key.keyPrefix}…
                    </code>
                    {key.description && (
                      <p className="ml-5 mt-1 text-xs text-muted-foreground">
                        {key.description}
                      </p>
                    )}
                  </TableCell>
                  <TableCell>
                    <span className="mb-1 block text-muted-foreground @min-[56rem]:hidden">
                      {ts('Role')}
                    </span>
                    <KeyAccess apiKey={key} />
                  </TableCell>
                  <TableCell>
                    <span className="mb-1 block text-muted-foreground @min-[56rem]:hidden">
                      {ts('Surfaces')}
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {(key.allowedSurfaces ?? []).map((surface) => (
                        <Badge key={surface} variant="outline">
                          {surfaceLabel(surface)}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="@max-[56rem]:col-span-2">
                    <div className="flex flex-wrap items-center gap-1">
                      <Badge variant="secondary">
                        {ts(isServiceAccountKey(key) ? 'Service' : 'User')}
                      </Badge>
                      {accountPath(key) ? (
                        <Link
                          to={accountPath(key)!}
                          className="underline underline-offset-2"
                        >
                          {attributionLabel(key, ts)}
                        </Link>
                      ) : (
                        <span>{attributionLabel(key, ts)}</span>
                      )}
                      <ManagedBadge managedBy={key.serviceAccountManagedBy} />
                    </div>
                  </TableCell>
                  <TableCell className="tabular-nums">
                    <span className="mb-1 block text-muted-foreground @min-[56rem]:hidden">
                      {ts('Last Used')}
                    </span>
                    {key.lastUsedAt ? formatDate(key.lastUsedAt) : ts('Never')}
                    <p className="mt-1 text-muted-foreground">
                      {ts('Created')} · {formatDate(key.createdAt)}
                    </p>
                  </TableCell>
                  <TableCell className="tabular-nums">
                    <span className="mb-1 block text-muted-foreground @min-[56rem]:hidden">
                      {ts('Expires')}
                    </span>
                    {key.expired && (
                      <Badge
                        variant="secondary"
                        className="bg-foreground text-background"
                      >
                        {ts('Expired')}
                      </Badge>
                    )}
                    {key.expiresAt ? (
                      <div>{formatDate(key.expiresAt)}</div>
                    ) : (
                      !key.expired && ts('No expiry')
                    )}
                  </TableCell>
                  <TableCell className="@max-[56rem]:col-start-2 @max-[56rem]:row-start-1 @max-[56rem]:justify-self-end">
                    {/* The server configuration decides a managed key. */}
                    {!key.serviceAccountManagedBy && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={ts('Actions for key {name}', {
                              name: key.name,
                            })}
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {/* A service-account key from a node older than
                            service accounts names no account; that node
                            edits it. */}
                          {(!isServiceAccountKey(key) ||
                            key.serviceAccountId) && (
                            <DropdownMenuItem
                              onClick={() => setEditingKey(key)}
                            >
                              <Pencil className="h-4 w-4 mr-2" />
                              <I18nText text={'Edit'} />
                            </DropdownMenuItem>
                          )}
                          {/* Rotate keeps the subject, which only a service
                            account's keys share. */}
                          {isServiceAccountKey(key) &&
                            key.serviceAccountId &&
                            !key.expired && (
                              <DropdownMenuItem
                                onClick={() => setRotatingKey(key)}
                              >
                                <RotateCw className="h-4 w-4 mr-2" />
                                <I18nText text={'Rotate'} />
                              </DropdownMenuItem>
                            )}
                          <DropdownMenuItem
                            onClick={() => {
                              setRevokeError(false);
                              setDeletingKey(key);
                            }}
                            className="text-destructive"
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
                            <I18nText text={'Revoke'} />
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {connectingAgent && (
        <ConnectAgentDialog
          onClose={() => {
            setConnectingAgent(false);
            fetchAPIKeys();
          }}
        />
      )}

      {/* Create API Key Modal */}
      <APIKeyFormModal
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onSuccess={() => {
          setShowCreateModal(false);
          fetchAPIKeys();
        }}
      />

      {/* Edit API Key Modal: a user's key here; a service account's key
          changes only its name, description, and surfaces, since its access
          is the account's. */}
      <APIKeyFormModal
        open={!!editingKey && !isServiceAccountKey(editingKey)}
        apiKey={editingKey || undefined}
        onClose={() => setEditingKey(null)}
        onSuccess={() => {
          setEditingKey(null);
          fetchAPIKeys();
        }}
      />
      {editingKey?.serviceAccountId && isServiceAccountKey(editingKey) && (
        <KeyDialog
          accountId={editingKey.serviceAccountId}
          apiKey={editingKey}
          onClose={() => setEditingKey(null)}
          onSaved={() => {
            setEditingKey(null);
            fetchAPIKeys();
          }}
          onGone={(message) => {
            setEditingKey(null);
            setError(ts(message));
            fetchAPIKeys();
          }}
        />
      )}

      {rotatingKey?.serviceAccountId && (
        <RotateKeyDialog
          accountId={rotatingKey.serviceAccountId}
          apiKey={rotatingKey}
          onClose={() => setRotatingKey(null)}
          onDone={() => {
            setRotatingKey(null);
            fetchAPIKeys();
          }}
          onGone={(message) => {
            setRotatingKey(null);
            setError(ts(message));
            fetchAPIKeys();
          }}
        />
      )}

      {/* Delete Confirmation */}
      <I18nProps>
        <ConfirmModal
          title="Revoke API Key"
          buttonText="Revoke"
          visible={!!deletingKey}
          initialFocus="cancel"
          submitOnEnter={false}
          submitDisabled={revoking || revokeError}
          cancelDisabled={revoking}
          contentClassName="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-xl sm:max-w-lg"
          dismissModal={() => {
            if (revoking) return;
            setDeletingKey(null);
            if (revokeError) fetchAPIKeys();
          }}
          onSubmit={handleDeleteKey}
        >
          {deletingKey && (
            <div className="mb-3 space-y-2 rounded-md border bg-muted/30 p-3 text-xs [overflow-wrap:anywhere]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <code>{deletingKey.keyPrefix}…</code>
                <bdi>{appBarContext.selectedRemoteNode || 'local'}</bdi>
              </div>
              <p>
                {ts('Identity')} · {attributionLabel(deletingKey, ts)}
              </p>
              <p>
                {ts('Surfaces')} ·{' '}
                {deletingKey.allowedSurfaces?.map(surfaceLabel).join(' / ')}
              </p>
              <KeyAccess apiKey={deletingKey} />
            </div>
          )}
          <p className="text-sm [overflow-wrap:anywhere]">
            <I18nTemplate
              text={
                'Are you sure you want to revoke the API key "{name}"? Any applications using this key will immediately lose access.'
              }
              values={{ name: deletingKey?.name }}
            />
          </p>
          {revokeError && (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {ts(
                'Revocation could not be confirmed. Refresh the list before retrying.'
              )}
            </p>
          )}
        </ConfirmModal>
      </I18nProps>
    </div>
  );
}
