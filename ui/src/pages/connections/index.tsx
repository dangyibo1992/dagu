// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  ConnectionGrant,
  ConnectionProviderName,
  ConnectionStatus,
} from '@/api/v1/schema';
import { InlineLoadError } from '@/components/PageStates';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import Title from '@/components/ui/title';
import { ToggleButton, ToggleGroup } from '@/components/ui/toggle-group';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useIsAdmin } from '@/contexts/AuthContext';
import { useProjects } from '@/contexts/ProjectContext';
import { useClient, useQuery } from '@/hooks/api';
import { useCliProviders } from '@/hooks/useCliProviders';
import type { CliProvider } from '@/lib/cliProviders';
import { whenEnabled } from '@/hooks/queryUtils';
import { useI18n } from '@/i18n/I18nProvider';
import { Plus, Search, X } from 'lucide-react';
import React, { useContext, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  type Connection,
  type ConnectionPageState,
  ConnectionStatusBadge,
  GLOBAL_WORKSPACE,
  LOCAL_NODE,
  PROVIDER_LABELS,
  RemoteNodeNotice,
  SIGN_IN_WARNING_MS,
  SignInEnds,
  connectRoute,
  connectionPath,
  useConnectionAccess,
  useConnectionWorkspace,
  workspaceForSelection,
} from './shared';
import { KubernetesDialog } from './KubernetesConnection';
import { KeyState } from './ModelSettings';
import { NewConnectionDialog } from './NewConnectionDialog';
import { SharedKeyList } from './SharedKeys';
import { StaticSummary, toolListingFetch } from './StaticMCP';
import { worksWith } from './model';

const COLUMN_COUNT = 4;

// Keep the filter in sync with the warnings displayed in the rows.
function needsAttention(connection: Connection, now: number): boolean {
  return (
    !!connection.kubernetes?.disabled ||
    connection.status !== ConnectionStatus.connected ||
    (connection.grant === ConnectionGrant.static &&
      !!connection.catalog?.error) ||
    (!!connection.refreshTokenExpiresAt &&
      Date.parse(connection.refreshTokenExpiresAt) <= now + SIGN_IN_WARNING_MS)
  );
}

/**
 * Lists the connections of one workspace with their provider, account, and
 * status. The workspace comes from the address, else the app bar. While
 * projects are on, it lists the connections of the page's project.
 */
export default function ConnectionsPage(): React.ReactElement {
  const appBarContext = useContext(AppBarContext);
  const { t } = useI18n();
  const [searchParams] = useSearchParams();
  const { enabled, project } = useProjects();
  const workspace = useConnectionWorkspace(
    searchParams.get('workspace'),
    workspaceForSelection(appBarContext.workspaceSelection)
  );
  const remote =
    !!appBarContext.selectedRemoteNode &&
    appBarContext.selectedRemoteNode !== LOCAL_NODE;

  useEffect(() => {
    appBarContext.setTitle(t('navigation.connections'));
  }, [appBarContext, t]);

  if (remote) return <RemoteNodeNotice />;
  // Don't carry account searches or an open wizard into another scope.
  return (
    <ConnectionList
      key={enabled ? `project:${project}` : workspace}
      workspace={workspace}
    />
  );
}

function ConnectionList({
  workspace,
}: {
  workspace: string;
}): React.ReactElement {
  const appBarContext = useContext(AppBarContext);
  const { t, ts, locale } = useI18n();
  const [, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const client = useClient();
  const { enabled: projectsEnabled } = useProjects();
  const { data, error, isLoading, mutate } = useQuery('/connections', {
    params: { query: { workspace, remoteNode: LOCAL_NODE } },
  });
  const connections = data?.connections ?? [];
  const { canTest, canManage } = useConnectionAccess(workspace);
  const [cluster, setCluster] = useState(false);
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState('');
  const [attentionOnly, setAttentionOnly] = useState(false);
  const query = search.trim().toLowerCase();
  const matches = query
    ? connections.filter((connection) =>
        [
          connection.name,
          connection.provider,
          ts(PROVIDER_LABELS[connection.provider] ?? connection.provider),
          connection.preset,
          connection.account,
          connection.host,
          connection.kubernetes?.server,
          connection.kubernetes?.defaultNamespace,
        ].some((value) => value?.toLowerCase().includes(query))
      )
    : connections;
  const now = Date.now();
  const attention = matches.filter((connection) =>
    needsAttention(connection, now)
  );
  const visible = attentionOnly ? attention : matches;
  function clearFilters() {
    setSearch('');
    setAttentionOnly(false);
  }
  // Shared keys are apps of the server, which only an admin manages.
  const isAdmin = useIsAdmin();
  const {
    data: appList,
    error: appsError,
    mutate: reloadApps,
  } = useQuery(
    '/oauth-apps',
    whenEnabled(isAdmin, { params: { query: { remoteNode: LOCAL_NODE } } })
  );
  const sharedKeys = (appList?.apps ?? []).filter(
    (app) => app.provider === ConnectionProviderName.model
  );
  const clis = useCliProviders() ?? [];

  /**
   * Lists the tools of created, a static mcp connection, once, and reloads
   * the list. The create's probe keeps nothing that the server returned,
   * so this listing stores the catalog that the new row shows.
   */
  async function listCreated(created: Connection) {
    if (canTest && created.status === ConnectionStatus.connected) {
      // A failed listing is held by the server, and the row shows it.
      await client
        .GET('/connections/{name}/tools', {
          params: {
            path: { name: created.name },
            query: { workspace: created.workspace, remoteNode: LOCAL_NODE },
          },
          // The row reads the catalog once the listing has stored it.
          fetch: toolListingFetch,
        })
        .catch(() => undefined);
    }
    await mutate();
  }

  function message(text: React.ReactNode): React.ReactElement {
    return (
      <TableRow className="@max-2xl:block">
        <TableCell
          colSpan={COLUMN_COUNT}
          className="py-8 text-center text-muted-foreground @max-2xl:block"
        >
          {text}
        </TableCell>
      </TableRow>
    );
  }

  return (
    <div className="@container flex h-full min-h-0 flex-col gap-4 overflow-auto p-0.5">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <Title>{t('navigation.connections')}</Title>
          <p className="mt-1 text-sm text-muted-foreground">
            {projectsEnabled
              ? ts(
                  'Accounts that DAGs in this project use by name. Dagu keeps and refreshes their tokens.'
                )
              : ts(
                  'Accounts that DAGs in this workspace use by name. Dagu keeps and refreshes their tokens.'
                )}
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2 @max-lg:w-full">
          {!projectsEnabled && (
            <Select
              value={workspace}
              onValueChange={(value) => setSearchParams({ workspace: value })}
            >
              <SelectTrigger
                className="h-9 w-44 min-w-0 max-w-full @max-lg:flex-[1_1_8rem]"
                aria-label={ts('Workspace')}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={GLOBAL_WORKSPACE}>{ts('Global')}</SelectItem>
                {(appBarContext.workspaces ?? []).map((item) => (
                  <SelectItem key={item.id} value={item.name}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {canManage && (
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" className="h-4 w-4" />
              {ts('New connection')}
            </Button>
          )}
        </div>
      </div>
      {canManage && isAdmin && cluster && (
        <KubernetesDialog
          workspace={workspace}
          existingNames={connections.map((connection) => connection.name)}
          close={() => setCluster(false)}
          saved={(c) => {
            setCluster(false);
            void mutate();
            navigate(connectionPath(c.name, workspace));
          }}
        />
      )}
      {canManage && (
        <NewConnectionDialog
          onKubernetes={
            isAdmin
              ? () => {
                  setAdding(false);
                  setCluster(true);
                }
              : undefined
          }
          workspace={workspace}
          existing={connections.map((connection) => connection.name)}
          open={adding}
          onClose={() => {
            setAdding(false);
            // The dialog may have created a shared key, shared or not.
            if (isAdmin) void reloadApps();
          }}
          // A new connection's page opens, signing in at once when it needs
          // to. A static mcp connection stays in the list, whose row shows
          // its tools or why they could not be listed.
          onCreated={(created) => {
            if (created.grant === ConnectionGrant.static) {
              clearFilters();
              void listCreated(created);
              return;
            }
            navigate(connectionPath(created.name, workspace), {
              state: {
                connect: connectRoute(created) === 'sign-in',
              } as ConnectionPageState,
            });
          }}
          onShared={(shared) => {
            if (shared.here) navigate(connectionPath(shared.name, workspace));
            else void mutate();
          }}
        />
      )}

      {(connections.length > 0 || search || attentionOnly) && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="relative min-w-0 grow basis-64 @2xl:max-w-sm">
            <Search
              aria-hidden="true"
              className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              aria-label={ts('Search connections')}
              placeholder={ts('Name, provider or account')}
              className="h-9 px-9"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key === 'Escape' &&
                  search &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  event.stopPropagation();
                  setSearch('');
                }
              }}
            />
            {search && (
              <IconButton
                icon={X}
                size="sm"
                label={ts('Clear search (Esc)')}
                className="absolute right-1 top-1/2 -translate-y-1/2"
                onClick={() => setSearch('')}
              />
            )}
          </div>
          <ToggleGroup
            aria-label={ts('Filter connections by status')}
            className="min-h-9 flex-wrap @max-2xl:grow"
          >
            <ToggleButton
              value="all"
              groupValue={attentionOnly ? 'attention' : 'all'}
              onClick={() => setAttentionOnly(false)}
              className="grow gap-2 tabular-nums"
            >
              {ts('All')} {matches.length.toLocaleString(locale)}
            </ToggleButton>
            <ToggleButton
              value="attention"
              groupValue={attentionOnly ? 'attention' : 'all'}
              onClick={() => setAttentionOnly(true)}
              className="grow gap-2 tabular-nums"
              title={ts(
                'Disconnected, sign-in expiring within two days, or tool listing failed'
              )}
            >
              {ts('Needs attention')} {attention.length.toLocaleString(locale)}
            </ToggleButton>
          </ToggleGroup>
        </div>
      )}
      <div className="shrink-0">
        <Table className="table-fixed text-xs @max-2xl:block">
          <TableHeader className="@max-2xl:sr-only">
            <TableRow>
              <TableHead className="w-1/4">{ts('Name')}</TableHead>
              <TableHead className="w-1/5">{ts('Provider')}</TableHead>
              <TableHead>{ts('Account or credential')}</TableHead>
              <TableHead className="w-[22%]">{ts('Status')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="@max-2xl:block">
            {isLoading ? (
              message(ts('Loading connections…'))
            ) : error && !data ? (
              <TableRow className="@max-2xl:block">
                <TableCell
                  colSpan={COLUMN_COUNT}
                  className="py-8 @max-2xl:block"
                >
                  <InlineLoadError
                    error={error}
                    onRetry={() => void mutate()}
                  />
                </TableCell>
              </TableRow>
            ) : connections.length === 0 ? (
              message(
                projectsEnabled
                  ? ts('No connections in this project.')
                  : ts('No connections in this workspace.')
              )
            ) : !visible.length ? (
              message(
                <div className="flex flex-col items-center gap-2">
                  <span role="status">{ts('No matching connections')}</span>
                  <Button variant="outline" size="sm" onClick={clearFilters}>
                    {ts('Clear all filters')}
                  </Button>
                </div>
              )
            ) : (
              visible.map((connection) => (
                <TableRow
                  key={connection.name}
                  className="whitespace-normal [overflow-wrap:anywhere] @max-2xl:grid @max-2xl:grid-cols-[1fr_auto] @max-2xl:items-start @max-2xl:gap-x-2 @max-2xl:gap-y-1 @max-2xl:p-3 @max-2xl:[&>td]:p-0"
                >
                  <TableCell className="py-3">
                    <Link
                      to={connectionPath(connection.name, connection.workspace)}
                      className="font-semibold text-foreground hover:underline"
                    >
                      {connection.name}
                    </Link>
                  </TableCell>
                  <TableCell className="text-xs @max-2xl:col-span-2 @max-2xl:text-muted-foreground">
                    {ts(
                      PROVIDER_LABELS[connection.provider] ??
                        connection.provider
                    )}
                    {connection.preset && (
                      <span className="text-muted-foreground">
                        {' · '}
                        {connection.preset}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs @max-2xl:col-span-2">
                    {connection.kubernetes ? (
                      <span className="break-all">
                        {connection.kubernetes.server} ·{' '}
                        {connection.kubernetes.defaultNamespace}
                      </span>
                    ) : connection.provider === ConnectionProviderName.model ? (
                      // A model connection has no account: its row shows
                      // when its key was set and what can use it.
                      <ModelSummary connection={connection} clis={clis} />
                    ) : connection.grant === ConnectionGrant.static ? (
                      <StaticSummary connection={connection} />
                    ) : (
                      connection.account || (
                        <span className="text-muted-foreground">—</span>
                      )
                    )}
                  </TableCell>
                  <TableCell className="text-xs @max-2xl:col-start-2 @max-2xl:row-start-1 @max-2xl:max-w-40 @max-2xl:text-right [&_[data-slot=badge]]:h-auto [&_[data-slot=badge]]:max-w-full [&_[data-slot=badge]]:whitespace-normal">
                    {connection.kubernetes && !connection.kubernetes.server ? (
                      ts('Cluster connection unavailable')
                    ) : connection.kubernetes &&
                      !connection.kubernetes.disabled ? (
                      ts('Configured')
                    ) : connection.kubernetes?.disabled ? (
                      ts('Connection disabled')
                    ) : (
                      <ConnectionStatusBadge
                        status={connection.status}
                        provider={connection.provider}
                        grant={connection.grant}
                      />
                    )}
                    {/* As on the badge, only a connected sign-in counts
                        down; another status already says what to do. */}
                    {connection.status === ConnectionStatus.connected &&
                      connection.refreshTokenExpiresAt && (
                        <SignInEnds
                          expiresAt={connection.refreshTokenExpiresAt}
                          className="mt-1 block whitespace-normal"
                        />
                      )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      {isAdmin && (
        <SharedKeyList
          apps={sharedKeys}
          loadError={appList ? undefined : appsError}
          onRetry={() => void reloadApps()}
          onChanged={() => {
            void reloadApps();
            void mutate();
          }}
        />
      )}
    </div>
  );
}

function ModelSummary({
  connection,
  clis,
}: {
  connection: Connection;
  clis: CliProvider[];
}): React.ReactElement {
  const { ts } = useI18n();
  const consumers = worksWith(connection, clis);
  return (
    <>
      <KeyState connection={connection} />
      {consumers.length > 0 && (
        <span className="text-muted-foreground">
          {' · '}
          {ts('Works with {consumers}', { consumers: consumers.join(', ') })}
        </span>
      )}
    </>
  );
}
