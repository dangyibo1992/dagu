// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  ConnectionAccess,
  ConnectionGrant,
  ConnectionProviderName,
  ConnectionStatus,
  type components,
} from '@/api/v1/schema';
import {
  LoadErrorState,
  NotFoundState,
  PageLoading,
} from '@/components/PageStates';
import { KubernetesConnection } from './KubernetesConnection';
import { Button } from '@/components/ui/button';
import ConfirmModal from '@/components/ui/confirm-dialog';
import Title from '@/components/ui/title';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useProjectLabel, useProjects } from '@/contexts/ProjectContext';
import { useClient, useQuery } from '@/hooks/api';
import { whenEnabled } from '@/hooks/queryUtils';
import { useI18n } from '@/i18n/I18nProvider';
import { isNotFoundQueryError } from '@/lib/queryErrors';
import {
  ArrowLeft,
  CircleAlert,
  KeyRound,
  ListRestart,
  Loader2,
  PlugZap,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import React, { useContext, useEffect, useState } from 'react';
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { ConnectDialog, ProbeResults, ScopeList } from './ConnectDialog';
import { ConnectionTools } from './ConnectionTools';
import { MCPSettings } from './MCPSettings';
import {
  ModelSettings,
  RotateKeyDialog,
  modelReadFetch,
  useModelCatalog,
} from './ModelSettings';
import { hasModelsUrl } from './model';
import { OAuth2Settings } from './OAuth2Settings';
import { RotateCredentialsDialog, StaticSettings } from './StaticMCP';
import {
  type Connection,
  type ConnectionPageState,
  ConnectionStatusBadge,
  GLOBAL_WORKSPACE,
  LOCAL_NODE,
  PROVIDER_LABELS,
  RemoteNodeNotice,
  SignInEnds,
  connectRoute,
  connectionsPath,
  useConnectionAccess,
  useConnectionWorkspace,
  useFetchToken,
} from './shared';

type ConnectionProbe = components['schemas']['ConnectionProbe'];

/**
 * Shows one connection: its status and why, its account, services, and
 * granted scopes, and the tools of its MCP services. Managers reconnect and
 * remove it; developers test it.
 */
export default function ConnectionPage(): React.ReactElement {
  const appBarContext = useContext(AppBarContext);
  const { t } = useI18n();
  const remote =
    !!appBarContext.selectedRemoteNode &&
    appBarContext.selectedRemoteNode !== LOCAL_NODE;

  useEffect(() => {
    appBarContext.setTitle(t('navigation.connections'));
  }, [appBarContext, t]);

  if (remote) return <RemoteNodeNotice />;
  return <ConnectionDetails />;
}

function ConnectionDetails(): React.ReactElement {
  const { name = '' } = useParams();
  const [searchParams] = useSearchParams();
  const { enabled: projectsEnabled, project } = useProjects();
  const workspace = useConnectionWorkspace(searchParams.get('workspace'));
  const { ts } = useI18n();
  const { data, error, isLoading, mutate } = useQuery('/connections/{name}', {
    params: {
      path: { name },
      query: { workspace, remoteNode: LOCAL_NODE },
    },
  });

  if (isLoading) return <PageLoading />;
  if (error && !data) {
    if (isNotFoundQueryError(error)) {
      return (
        <NotFoundState
          title={ts('Connection not found')}
          description={
            projectsEnabled
              ? ts('No connection {name} in this project.', { name })
              : ts('No connection {name} in workspace {workspace}.', {
                  name,
                  workspace,
                })
          }
          action={{
            to: connectionsPath(workspace),
            label: ts('Back to connections'),
          }}
        />
      );
    }
    return (
      <LoadErrorState
        title={ts("Couldn't load the connection.")}
        error={error}
        onRetry={() => void mutate()}
      />
    );
  }
  if (!data) return <PageLoading />;
  if (data.provider === ConnectionProviderName.kubernetes)
    return (
      <KubernetesConnection
        key={`${project}/${workspace}/${name}/${data.generation}`}
        workspace={workspace}
        connection={data}
        saved={(next) => void mutate(next, { revalidate: false })}
      />
    );
  return (
    <ConnectionView
      // Another connection's page starts afresh, so no dialog, field, or
      // result of the last one carries over.
      key={`${project}/${data.workspace}/${data.name}`}
      connection={data}
      onChanged={() => void mutate()}
      // A failed read keeps the last data, so a removed connection is
      // dropped from the cache rather than read again.
      onGone={() => void mutate(undefined, { revalidate: false })}
    />
  );
}

function ConnectionView({
  connection,
  onChanged,
  onGone,
}: {
  connection: Connection;
  onChanged: () => void;
  onGone: () => void;
}): React.ReactElement {
  const client = useClient();
  const navigate = useNavigate();
  const { ts, locale } = useI18n();
  const { canTest, canManage } = useConnectionAccess(connection.workspace);
  const { enabled: projectsEnabled } = useProjects();
  const projectLabel = useProjectLabel();
  const location = useLocation();
  // The wizard opens a new connection's page to sign in at once.
  const [connecting, setConnecting] = useState(
    () => (location.state as ConnectionPageState | null)?.connect === true
  );
  useEffect(() => {
    if ((location.state as ConnectionPageState | null)?.connect) {
      // A reload of the page does not start signing in again.
      navigate(`${location.pathname}${location.search}`, {
        replace: true,
        state: null,
      });
    }
  }, [location, navigate]);
  const [removing, setRemoving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [probes, setProbes] = useState<ConnectionProbe[] | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const formatDate = (value: string) =>
    new Date(value).toLocaleString(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  // Advances on each confirmed reconnect, which may sign in another account,
  // so the tools panel lists that account's tools.
  const [reconnects, setReconnects] = useState(0);
  const params = {
    path: { name: connection.name },
    query: { workspace: connection.workspace, remoteNode: LOCAL_NODE },
  };
  const connected = connection.status === ConnectionStatus.connected;
  const route = connectRoute(connection);
  const fetchToken = useFetchToken();
  const isModel = connection.provider === ConnectionProviderName.model;
  const isStatic = connection.grant === ConnectionGrant.static;
  // The presets tell whether a model connection has a models URL, which
  // Reload and Test read.
  const { data: providers } = useQuery(
    '/connection-providers',
    whenEnabled(isModel, { params: { query: { remoteNode: LOCAL_NODE } } })
  );
  const hasModels = isModel
    ? hasModelsUrl(
        connection,
        providers?.providers.find(
          (provider) => provider.name === ConnectionProviderName.model
        )?.modelPresets
      )
    : false;
  const models = useModelCatalog(connection, canTest && hasModels === true);
  const [rotating, setRotating] = useState(false);
  const [rotatingCredentials, setRotatingCredentials] = useState(false);
  // A model connection's test reads its models, which tells why a rejected
  // key fails, so it needs a models URL, not connected. A static
  // connection's test lists its tools, which connects a pending one, while
  // one whose credential was rejected needs a rotation.
  const testable = isModel
    ? hasModels
    : isStatic
      ? connected || connection.status === ConnectionStatus.pending
      : connected;

  // A check applies only to the credentials and scopes used for that check.
  function settingsChanged() {
    setActionError(null);
    setProbes(null);
    onChanged();
  }

  async function reload() {
    setActionError(null);
    const failed = await models.reload();
    if (failed) setActionError(failed);
  }

  async function reconnectWithToken() {
    setFetching(true);
    setActionError(null);
    setProbes(null);
    const failed = await fetchToken(connection);
    setFetching(false);
    if (failed) setActionError(failed);
    else onChanged();
  }

  async function test() {
    setTesting(true);
    setActionError(null);
    setProbes(null);
    try {
      const { data, error } = await client.POST('/connections/{name}/test', {
        params,
        // A model connection's test reads its models, which can outlast
        // the default timeout.
        ...(isModel ? { fetch: modelReadFetch } : {}),
      });
      if (error || !data) {
        throw new Error(error?.message || ts('The test failed.'));
      }
      // A model connection's one result is its read of the models, which
      // also saved the catalog; a static connection's is its listing of
      // the tools, which may change its status.
      setProbes(data.services);
      if (isModel) models.refresh();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : ts('The test failed.')
      );
    } finally {
      setTesting(false);
      // A static connection's test may change its status, also when it
      // fails, as after a rejected credential.
      if (isStatic) {
        setReconnects((count) => count + 1);
        onChanged();
      }
    }
  }

  async function remove() {
    setActionError(null);
    const failed = ts('Could not remove the connection.');
    try {
      const { error } = await client.DELETE('/connections/{name}', { params });
      if (error) throw new Error(error.message || failed);
    } catch (err) {
      setRemoving(false);
      setActionError(
        err instanceof Error && err.message ? err.message : failed
      );
      return;
    }
    navigate(connectionsPath(connection.workspace));
  }

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col gap-3 overflow-auto p-1 [&>*]:shrink-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="icon-sm">
            <Link
              to={connectionsPath(connection.workspace)}
              aria-label={ts('Back to connections')}
              title={ts('Back to connections')}
            >
              <ArrowLeft aria-hidden />
            </Link>
          </Button>
          <Title className="min-w-0 text-xl [overflow-wrap:anywhere]">
            {connection.name}
          </Title>
          <ConnectionStatusBadge
            status={connection.status}
            provider={connection.provider}
            grant={connection.grant}
          />
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {canManage && route && (
            <Button
              size="sm"
              variant={connected ? 'outline' : 'primary'}
              disabled={fetching || testing}
              onClick={() =>
                route === 'token'
                  ? void reconnectWithToken()
                  : setConnecting(true)
              }
            >
              {fetching ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <PlugZap className="h-4 w-4" />
              )}
              {connection.status === ConnectionStatus.pending
                ? ts('Connect')
                : ts('Reconnect')}
            </Button>
          )}
          {/* A shared key's admin rotates it, not its connections. */}
          {canManage &&
            isModel &&
            connection.grant === ConnectionGrant.api_key &&
            !connection.sharedKey && (
              <Button
                size="sm"
                variant={connected ? 'default' : 'primary'}
                disabled={testing}
                onClick={() => setRotating(true)}
              >
                <KeyRound className="h-4 w-4" />
                {ts('Rotate key')}
              </Button>
            )}
          {canManage && isStatic && (
            <Button
              size="sm"
              variant={connected ? 'default' : 'primary'}
              disabled={testing}
              onClick={() => setRotatingCredentials(true)}
            >
              <KeyRound className="h-4 w-4" />
              {ts('Rotate credentials')}
            </Button>
          )}
          {canTest && hasModels && (
            <Button
              size="sm"
              disabled={models.reloading || testing}
              onClick={() => void reload()}
            >
              {models.reloading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ListRestart className="h-4 w-4" />
              )}
              {ts('Reload')}
            </Button>
          )}
          {canTest && testable && (
            <Button
              size="sm"
              variant={connected ? 'primary' : 'outline'}
              disabled={testing || fetching || models.reloading}
              aria-busy={testing}
              onClick={() => void test()}
            >
              {testing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              {ts('Test')}
            </Button>
          )}
          {canManage && (
            <Button
              size="sm"
              variant="ghost"
              className="hover:text-destructive"
              onClick={() => setRemoving(true)}
            >
              <Trash2 className="h-4 w-4" />
              {ts('Remove')}
            </Button>
          )}
        </div>
      </div>

      {connection.statusReason && (
        <p
          role="status"
          className="flex items-start gap-2 rounded-lg border bg-card px-3 py-2 text-sm [overflow-wrap:anywhere]"
        >
          <CircleAlert
            aria-hidden
            className="mt-0.5 size-4 shrink-0 text-warning"
          />
          {connection.statusReason}
        </p>
      )}
      {actionError && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg border bg-card px-3 py-2 text-sm [overflow-wrap:anywhere]"
        >
          <CircleAlert
            aria-hidden
            className="mt-0.5 size-4 shrink-0 text-destructive"
          />
          {actionError}
        </p>
      )}
      {canTest && testing && (
        <p role="status" className="text-sm text-muted-foreground">
          {ts('Testing connection…')}
        </p>
      )}
      {canTest && probes && (
        <section
          className="rounded-lg border bg-card text-sm"
          aria-live="polite"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-lg bg-muted/40 px-3 py-2">
            <h2 className="font-semibold">{ts('Test results')}</h2>
            <span className="text-xs tabular-nums text-muted-foreground">
              {probes.length
                ? ts('{passed} of {total} checks passed', {
                    passed: probes.filter((probe) => probe.ok).length,
                    total: probes.length,
                  })
                : ts('No service checks returned')}
            </span>
          </div>
          {probes.length > 0 && (
            <div className="border-t px-3 py-2 [overflow-wrap:anywhere]">
              <ProbeResults
                probes={probes.map((probe) => ({
                  ...probe,
                  service:
                    probe.service ||
                    (isModel ? ts('Models') : ts('MCP server')),
                }))}
              />
            </div>
          )}
        </section>
      )}

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border bg-card p-3 sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
        <Detail label={ts('Provider')}>
          {ts(PROVIDER_LABELS[connection.provider] ?? connection.provider)}
        </Detail>
        <Detail label={ts('Account')}>
          {connection.account || (
            <span className="text-muted-foreground">{ts('None')}</span>
          )}
        </Detail>
        {projectsEnabled ? (
          <Detail label={ts('Project')}>{projectLabel}</Detail>
        ) : (
          <Detail label={ts('Workspace')}>
            {connection.workspace === GLOBAL_WORKSPACE
              ? ts('Global')
              : connection.workspace}
          </Detail>
        )}
        {connection.refreshedAt && (
          <Detail label={ts('Last refreshed')}>
            {formatDate(connection.refreshedAt)}
          </Detail>
        )}
        {connection.refreshTokenExpiresAt && (
          <Detail label={ts('Sign-in ends')}>
            {formatDate(connection.refreshTokenExpiresAt)}{' '}
            {/* As on the list, only a connected sign-in counts down. */}
            {connected && (
              <SignInEnds expiresAt={connection.refreshTokenExpiresAt} bare />
            )}
          </Detail>
        )}
      </dl>

      {connection.provider === ConnectionProviderName.oauth2 ? (
        // Remounted on each confirmed reconnect, which asks for the stored
        // scopes, so no earlier reconnect notice stays.
        <OAuth2Settings
          key={reconnects}
          connection={connection}
          onChanged={settingsChanged}
        />
      ) : isStatic ? (
        <StaticSettings connection={connection} />
      ) : connection.provider === ConnectionProviderName.mcp ? (
        <MCPSettings connection={connection} />
      ) : isModel ? (
        <ModelSettings
          connection={connection}
          models={
            canTest
              ? {
                  hasModels,
                  catalog: models.catalog,
                  loadError: models.loadError,
                }
              : undefined
          }
        />
      ) : (
        <section className="card-obsidian p-3 text-sm">
          <h2 className="mb-2 text-sm font-semibold">{ts('Services')}</h2>
          <ul className="divide-y">
            {connection.services.map((service) => (
              <li key={service.name} className="py-2 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-medium [overflow-wrap:anywhere]">
                    {service.name}
                  </span>
                  <span className="rounded-md border bg-muted/40 px-2 py-0.5 text-xs">
                    {service.access === ConnectionAccess.write
                      ? ts('Read and write')
                      : ts('Read')}
                  </span>
                </div>
                {service.missingScopes.length > 0 && (
                  <div className="mt-2 space-y-1.5 rounded-md border-l-2 border-warning bg-muted/40 p-2">
                    <p>
                      {ts(
                        'Not granted. Reconnect to ask for the missing scopes:'
                      )}
                    </p>
                    <ScopeList scopes={service.missingScopes} />
                  </div>
                )}
              </li>
            ))}
          </ul>
          {connection.grantedScopes.length > 0 && (
            <div className="mt-3 space-y-1">
              <h3 className="text-xs font-medium text-muted-foreground">
                {ts('Granted scopes')}
              </h3>
              <ScopeList scopes={connection.grantedScopes} />
            </div>
          )}
        </section>
      )}

      {canTest && connected && !isModel && (
        <section className="card-obsidian p-3">
          <h2 className="mb-2 text-sm font-semibold">{ts('Tools')}</h2>
          <ConnectionTools
            key={reconnects}
            name={connection.name}
            workspace={connection.workspace}
          />
        </section>
      )}

      {canManage && route === 'sign-in' && (
        <ConnectDialog
          connection={connection}
          open={connecting}
          onClose={() => setConnecting(false)}
          onConnected={() => {
            setReconnects((count) => count + 1);
            settingsChanged();
          }}
          onReplaced={settingsChanged}
          onRemoved={() => {
            onGone();
            navigate(connectionsPath(connection.workspace));
          }}
        />
      )}

      {canManage && isModel && (
        <RotateKeyDialog
          owner={connection}
          open={rotating}
          onClose={() => setRotating(false)}
          onRotated={() => {
            settingsChanged();
            if (hasModels) models.refresh();
          }}
        />
      )}

      {canManage && isStatic && rotatingCredentials && (
        <RotateCredentialsDialog
          connection={connection}
          onClose={() => setRotatingCredentials(false)}
          onSettled={() => {
            // A rotation that wrote the values changed the status, also
            // when its answer is an error.
            setReconnects((count) => count + 1);
            settingsChanged();
          }}
        />
      )}

      <ConfirmModal
        title={ts('Remove connection')}
        buttonText={ts('Remove')}
        visible={removing}
        dismissModal={() => setRemoving(false)}
        onSubmit={() => void remove()}
        initialFocus="cancel"
      >
        <div className="space-y-2 text-sm text-muted-foreground">
          {connection.sharedKey ? (
            <p>
              {ts(
                'Remove {name}? DAGs that name it fail when they start. The shared key {key} and its other connections stay.',
                { name: connection.name, key: connection.sharedKey }
              )}
            </p>
          ) : isModel ? (
            <p>
              {ts(
                'Remove {name}? Its key and model list are deleted, and DAGs that name it fail when they start.',
                { name: connection.name }
              )}
            </p>
          ) : isStatic ? (
            <p>
              {ts(
                'Remove {name}? Its credential and tool list are deleted, and DAGs that name it fail when they start.',
                { name: connection.name }
              )}
            </p>
          ) : (
            <>
              <p>
                {ts(
                  'Remove {name}? Its tokens and tool lists are deleted, and DAGs that name it fail when they start.',
                  { name: connection.name }
                )}
              </p>
              <p>
                {connection.provider === ConnectionProviderName.google
                  ? ts(
                      'Dagu also revokes its sign-in at Google, so connections on other servers that use a client of the same Google Cloud project may lose access.'
                    )
                  : ts(
                      'Dagu also revokes its sign-in at the provider, so connections on other servers that use the same client may lose access.'
                    )}
              </p>
            </>
          )}
        </div>
      </ConfirmModal>
    </div>
  );
}

function Detail({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium tabular-nums">{children}</dd>
    </div>
  );
}
