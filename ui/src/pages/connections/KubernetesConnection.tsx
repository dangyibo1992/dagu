// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { KubernetesDraftMode as Mode, type components } from '@/api/v1/schema';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { useIsAdmin } from '@/contexts/AuthContext';
import { whenEnabled } from '@/hooks/queryUtils';
import { useClient, useQuery } from '@/hooks/api';
import { useI18n } from '@/i18n/I18nProvider';
import { useId, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  connectionsPath,
  LOCAL_NODE,
  useConnectionAccess,
  type Connection,
} from './shared';

type Settings = components['schemas']['KubernetesSettings'];
type Result = components['schemas']['KubernetesResult'];
type Usage = components['schemas']['KubernetesUsage'];
type Draft = components['schemas']['KubernetesDraft'];
const clusterSelect =
  'h-7 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs text-foreground disabled:opacity-60';
const field = 'grid min-w-0 gap-1.5 font-medium';
const hint = 'text-xs font-normal text-muted-foreground';

export function KubernetesDialog({
  workspace,
  close,
  saved,
}: {
  workspace: string;
  close: () => void;
  saved: (c: Connection) => void;
}) {
  const { ts } = useI18n();
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Kubernetes</DialogTitle>
          <DialogDescription>
            {ts('Run Jobs with a ServiceAccount or imported kubeconfig.')}
          </DialogDescription>
        </DialogHeader>
        <KubernetesConnection
          workspace={workspace}
          saved={saved}
          close={close}
        />
      </DialogContent>
    </Dialog>
  );
}

export function KubernetesConnection({
  connection,
  workspace,
  close,
  saved,
}: {
  connection?: Connection;
  workspace: string;
  close?: () => void;
  saved: (c: Connection) => void;
}) {
  const { ts } = useI18n();
  const client = useClient();
  const navigate = useNavigate();
  const admin = useIsAdmin();
  const { canManage } = useConnectionAccess(workspace);
  const manage = admin && canManage;
  const broken = !!connection && !connection.kubernetes?.server;
  const existing = connection?.kubernetes;
  const [name, setName] = useState(connection?.name ?? '');
  const initial = existing?.secretRef
    ? 'secretRef'
    : existing?.mode === Mode.inCluster
      ? Mode.inCluster
      : Mode.kubeconfig;
  const [mode, setMode] = useState<Mode | 'secretRef'>(initial);
  const [secretRef, setRef] = useState(existing?.secretRef ?? '');
  const listId = useId();
  const { data: registry } = useQuery(
    '/secrets',
    whenEnabled(manage && mode === 'secretRef', {
      params: { query: { workspace, remoteNode: LOCAL_NODE, limit: 500 } },
    })
  );
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<Settings | undefined>(
    broken ? undefined : existing
  );
  const [ns, setNs] = useState(existing?.defaultNamespace ?? '');
  const [allowed, setAllowed] = useState(
    existing?.allowedNamespaces.join(', ') ?? ''
  );
  const [disabled, setDisabled] = useState(existing?.disabled ?? false);
  const [testNS, setTestNS] = useState(existing?.defaultNamespace ?? '');
  const [cloud, setCloud] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result>();
  const [usage, setUsage] = useState<Usage>();
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (result || usage || error)
      feedback.current?.scrollIntoView({ block: 'nearest' });
  }, [result, usage, error]);
  const query = { workspace, remoteNode: LOCAL_NODE };
  const params = { path: { name }, query };
  const description = {
    ok: ts('Identity and permissions verified'),
    connectivity: ts('Cluster unreachable'),
    tls: ts('TLS verification failed'),
    authentication: ts('Cluster authentication failed'),
    permissions: ts('Missing permissions'),
    unsupported: ts('Self-review unavailable'),
  };
  async function run(fn: () => Promise<void>) {
    setChecking(true);
    setResult(undefined);
    setError('');
    try {
      await fn();
    } catch {
      setError(ts('Check the cluster settings and your access, then retry.'));
    } finally {
      setChecking(false);
    }
  }
  async function draft(context?: string): Promise<Draft> {
    return {
      mode: mode === 'secretRef' ? Mode.kubeconfig : mode,
      secretRef: mode === 'secretRef' ? secretRef.trim() : undefined,
      context,
      kubeconfig:
        mode === Mode.kubeconfig && file ? await file.text() : undefined,
    };
  }
  function inspect(context?: string) {
    setPreview(undefined);
    void run(async () => {
      const { data } = await client.POST('/connection-kubernetes/preview', {
        params: { query },
        body: await draft(context),
      });
      if (!data) throw new Error();
      setPreview(data);
      setNs(data.defaultNamespace);
    });
  }
  function save() {
    if (!preview) return;
    void run(async () => {
      const body = {
        ...(await draft(preview.context || undefined)),
        defaultNamespace: ns,
        allowedNamespaces: allowed
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        disabled,
        id: existing?.id,
        generation: connection?.generation,
      };
      const { data, response } = await client.PUT(
        '/connection-kubernetes/{name}',
        { params, body }
      );
      if (!data) {
        if (response.status === 409) {
          setError(ts('Connection changed. Reload before editing.'));
          return;
        }
        throw new Error();
      }
      setFile(undefined);
      saved(data);
    });
  }
  function test() {
    void run(async () => {
      const { data } = await client.POST('/connection-kubernetes/{name}/test', {
        params,
        body: { namespace: testNS, cloudTools: cloud },
      });
      if (!data) throw new Error();
      setResult(data);
    });
  }
  function impact() {
    void run(async () => {
      const { data } = await client.GET('/connection-kubernetes/{name}/usage', {
        params,
      });
      if (!data) throw new Error();
      setUsage(data);
    });
  }
  function remove() {
    if (!existing || !usage) return;
    void run(async () => {
      const { response } = await client.DELETE(
        '/connection-kubernetes/{name}',
        { params: { ...params, query: { ...query, id: existing.id } } }
      );
      if (!response.ok) throw new Error();
      navigate(connectionsPath(workspace), { replace: true });
    });
  }
  const large = (file?.size ?? 0) > 1048576;
  return (
    <section
      className={
        connection
          ? 'mx-auto grid w-full max-w-2xl gap-5 p-4 text-sm'
          : 'grid gap-4 text-sm'
      }
      aria-busy={checking}
    >
      {connection && (
        <header className="grid gap-2">
          <Link
            className={hint + ' hover:underline'}
            to={connectionsPath(workspace)}
          >
            ← {ts('Back to connections')}
          </Link>
          <h2 className="break-all text-lg font-semibold">
            {name} <span className={hint}>Kubernetes · {workspace}</span>
          </h2>
        </header>
      )}
      {broken && (
        <p role="alert" className="text-sm text-destructive">
          {ts('Cluster connection unavailable')}
        </p>
      )}
      {!broken && (
        <fieldset disabled={checking || !!usage} className="grid min-w-0 gap-3">
          {!connection && (
            <label className={field}>
              {ts('Name')}
              <Input
                className="h-7 min-w-0 text-xs file:text-xs"
                value={name}
                placeholder="build-cluster"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          {manage && (
            <>
              <label className={field}>
                {ts('Authentication')}
                <select
                  className={clusterSelect}
                  value={mode}
                  onChange={(e) => {
                    const next = e.target.value as typeof mode;
                    setMode(next);
                    setFile(undefined);
                    setRef(existing?.secretRef ?? '');
                    setPreview(next === initial ? existing : undefined);
                    setError('');
                    setResult(undefined);
                  }}
                >
                  <option value={Mode.kubeconfig}>
                    {ts('Import kubeconfig')}
                  </option>
                  <option value="secretRef">Dagu Secret (secretRef)</option>
                  <option value={Mode.inCluster}>
                    {ts('In-cluster ServiceAccount')}
                  </option>
                </select>
              </label>
              {mode === 'secretRef' && (
                <label className={field}>
                  secretRef · kubeconfig
                  <Input
                    list={listId}
                    placeholder="clusters/production"
                    value={secretRef}
                    onChange={(e) => {
                      setRef(e.target.value);
                      setPreview(undefined);
                      setResult(undefined);
                      setError('');
                    }}
                  />
                  <datalist id={listId}>
                    {registry?.secrets
                      .filter(
                        (s) =>
                          s.status !== 'disabled' &&
                          s.hasValue &&
                          s.providerType === 'dagu-managed'
                      )
                      .map((s) => (
                        <option key={s.id} value={s.ref} />
                      ))}
                  </datalist>
                </label>
              )}
              {mode === Mode.kubeconfig && (
                <label className={field}>
                  kubeconfig
                  <Input
                    className="h-7 min-w-0 text-xs file:text-xs"
                    type="file"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      setFile(f);
                      setPreview(
                        !f && initial === mode && existing
                          ? existing
                          : undefined
                      );
                      setError('');
                      setResult(undefined);
                    }}
                  />
                  <span className={hint}>
                    {initial === mode &&
                      existing &&
                      ts(
                        'Keep the current credentials by leaving the file empty.'
                      )}{' '}
                    {ts(
                      'Use embedded credentials. Commands and local paths are blocked.'
                    )}
                  </span>
                </label>
              )}
              {large && (
                <p role="alert" className="text-sm text-destructive">
                  {ts('Kubeconfig must be 1 MiB or smaller.')}
                </p>
              )}
              {!preview && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={
                    mode === 'secretRef'
                      ? !secretRef.trim()
                      : mode === Mode.kubeconfig && (!file || large)
                  }
                  onClick={() => inspect()}
                >
                  {ts('Preview cluster')}
                </Button>
              )}
            </>
          )}
          {preview && (
            <>
              <div className="grid gap-3 rounded-md border border-border bg-muted/40 p-3 sm:grid-cols-2">
                {preview.context && (
                  <label className={field}>
                    {ts('Cluster context')}
                    {preview.contexts.length > 1 ? (
                      <select
                        className={clusterSelect}
                        value={preview.context}
                        onChange={(e) => inspect(e.target.value)}
                      >
                        {preview.contexts.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    ) : (
                      <code className="break-all">{preview.context}</code>
                    )}
                  </label>
                )}
                <div className={field}>
                  {ts('API server')}
                  <code className="break-all font-normal">
                    {preview.server}
                  </code>
                </div>
                {manage && existing?.mode === Mode.kubeconfig && (
                  <div className={hint + ' sm:col-span-2'}>
                    {ts('Worker mount filename')}{' '}
                    <code className="break-all">{existing.id}.yaml</code>
                  </div>
                )}
              </div>
              <div className="grid items-end gap-3 sm:grid-cols-2">
                <label className={field}>
                  {ts('Default namespace')}
                  <Input
                    className="h-7 min-w-0 text-xs file:text-xs"
                    readOnly={!manage}
                    value={ns}
                    onChange={(e) => setNs(e.target.value)}
                  />
                </label>
                <label className={field}>
                  {ts('Additional namespaces (comma-separated)')}
                  <Input
                    className="h-7 min-w-0 text-xs file:text-xs"
                    readOnly={!manage}
                    value={allowed}
                    onChange={(e) => setAllowed(e.target.value)}
                  />
                </label>
              </div>
              {manage ? (
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={disabled}
                    onChange={(e) => setDisabled(e.target.checked)}
                  />
                  {ts('Disable connection')}
                </label>
              ) : (
                disabled && <p>{ts('Connection disabled')}</p>
              )}
            </>
          )}
          {manage && (
            <div className="flex justify-end gap-2">
              {close && (
                <Button size="sm" variant="outline" onClick={close}>
                  {ts('Cancel')}
                </Button>
              )}
              <Button
                size="sm"
                disabled={
                  !preview ||
                  !ns.trim() ||
                  !/^[a-z0-9][a-z0-9-]{0,62}$/.test(name) ||
                  large
                }
                variant="primary"
                onClick={save}
              >
                {ts('Save')}
              </Button>
            </div>
          )}
        </fieldset>
      )}
      {manage && existing && !usage && (
        <fieldset
          disabled={checking}
          className="grid min-w-0 gap-3 border-t pt-4"
        >
          {!broken && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  className={clusterSelect + ' sm:max-w-48'}
                  aria-label={ts('Namespace')}
                  value={testNS}
                  onChange={(e) => {
                    setTestNS(e.target.value);
                    setResult(undefined);
                  }}
                >
                  {Array.from(
                    new Set([
                      existing.defaultNamespace,
                      ...existing.allowedNamespaces,
                    ])
                  ).map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={test}
                  disabled={existing.disabled}
                >
                  {ts('Check saved connection')}
                </Button>
              </div>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={cloud}
                  onChange={(e) => {
                    setCloud(e.target.checked);
                    setResult(undefined);
                  }}
                />
                {ts('Include CloudTools permissions')}
              </label>
            </>
          )}
          {result && (
            <div
              ref={feedback}
              role="status"
              className={
                'grid gap-1 rounded-md border p-3 ' +
                (result.result === 'ok'
                  ? 'status-success'
                  : result.result === 'unsupported'
                    ? 'status-warning'
                    : 'status-error')
              }
            >
              <strong>{description[result.result]}</strong>
              <p className={hint}>
                {ts('Checked on the Dagu server')} · {result.namespace}
              </p>
              <code>{result.missing.join(', ')}</code>
            </div>
          )}
          <div className="border-t pt-4">
            <Button size="sm" variant="outline" onClick={impact}>
              {ts('Delete')}
            </Button>
          </div>
        </fieldset>
      )}
      {usage && (
        <div ref={feedback} className="grid gap-2 rounded-md border p-4">
          <strong>
            {ts('Affected workflows')} · {usage.workflows.length}
          </strong>
          <ul className="max-h-48 overflow-auto">
            {usage.workflows.map((w) => (
              <li className="break-all" key={w}>
                {w}
              </li>
            ))}
          </ul>
          {usage.incomplete && (
            <p role="alert" className="text-sm text-warning">
              {ts('Some workflows could not be checked.')}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={checking}
              onClick={() => setUsage(undefined)}
            >
              {ts('Cancel')}
            </Button>
            <Button
              size="sm"
              disabled={checking}
              variant="destructive"
              onClick={remove}
            >
              {ts('Confirm removal')}
            </Button>
          </div>
        </div>
      )}
      {checking && (
        <p className={hint} role="status">
          {ts('Loading...')}
        </p>
      )}
      {error && (
        <div ref={feedback} className="text-sm text-destructive" role="alert">
          {error}
        </div>
      )}
    </section>
  );
}
