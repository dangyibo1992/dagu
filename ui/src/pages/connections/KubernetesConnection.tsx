// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { KubernetesDraftMode as Mode, type components } from '@/api/v1/schema';
import { Button } from '@/components/ui/button';
import { FieldSelect } from '@/components/ui/field-select';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { useIsAdmin } from '@/contexts/AuthContext';
import { useClient, useInfinite } from '@/hooks/api';
import { useI18n } from '@/i18n/I18nProvider';
import { useId, useEffect, useMemo, useRef, useState } from 'react';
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
const clusterSelect = 'h-7 w-full min-w-0 px-2 text-xs';
const field = 'grid min-w-0 gap-1.5 font-medium';
const hint = 'text-xs font-normal text-muted-foreground';
const secretPageSize = 500;
// Keep this in sync with secret.ValidateRef and the Secret editor.
const refPattern = /^[a-z0-9][a-z0-9-]*(\/[a-z0-9][a-z0-9-]*)*$/;

function KubeconfigSecret({
  workspace,
  value,
  onChange,
}: {
  workspace: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { ts } = useI18n();
  const id = useId();
  const { data, error, isValidating, setSize } = useInfinite(
    '/secrets',
    (index, previous: components['schemas']['SecretListResponse'] | null) => {
      const offset = index * secretPageSize;
      if (previous && (!previous.secrets?.length || offset >= previous.total)) {
        return null;
      }
      return {
        params: {
          query: {
            workspace,
            remoteNode: LOCAL_NODE,
            limit: secretPageSize,
            offset,
          },
        },
      };
    },
    {
      revalidateFirstPage: false,
      revalidateOnFocus: false,
      shouldRetryOnError: false,
    }
  );
  const query = value.trim();
  const invalid = !!query && !refPattern.test(query);
  const refs = useMemo(() => {
    const available = new Set<string>();
    for (const page of data ?? []) {
      for (const s of page.secrets ?? []) {
        if (
          s.status !== 'disabled' &&
          s.hasValue &&
          s.providerType === 'dagu-managed'
        ) {
          available.add(s.ref);
        }
      }
    }
    return available;
  }, [data]);
  const pages = data?.length ?? 0;
  const last = data?.[pages - 1];
  const more = !!last?.secrets?.length && pages * secretPageSize < last.total;
  // Search by reference locally. The list endpoint only takes limit and offset.
  // Do not scan the entire workspace just because the dialog was opened.
  useEffect(() => {
    if (
      more &&
      query &&
      !invalid &&
      !refs.has(query) &&
      !isValidating &&
      !error
    ) {
      const timer = setTimeout(() => void setSize(pages + 1), 250);
      return () => clearTimeout(timer);
    }
  }, [more, query, invalid, refs, isValidating, error, setSize, pages]);
  return (
    <div className={field}>
      <label htmlFor={id}>{ts('Kubeconfig secret reference')}</label>
      <Input
        id={id}
        className="h-7 min-w-0 text-xs"
        list={id + '-list'}
        placeholder="clusters/production"
        value={value}
        autoComplete="off"
        spellCheck={false}
        aria-invalid={invalid}
        aria-describedby={id + '-help ' + id + '-status'}
        onChange={(e) => onChange(e.target.value)}
      />
      <datalist id={id + '-list'}>
        {Array.from(
          refs,
          (ref) => ref.includes(query) && <option key={ref} value={ref} />
        )}
      </datalist>
      <p id={id + '-help'} className={hint}>
        {ts(
          'Select or enter the reference of a Dagu secret containing a complete kubeconfig.'
        )}
      </p>
      <div
        id={id + '-status'}
        role="status"
        className={
          invalid ? 'text-xs text-destructive' : hint + ' empty:hidden'
        }
      >
        {invalid
          ? ts(
              'Use lowercase letters, numbers and hyphens. Separate names with a slash and start each with a letter or number.'
            )
          : error
            ? ts('Suggestions unavailable. You can still enter a reference.')
            : isValidating
              ? ts('Loading secret refs...')
              : !more && refs.size === 0
                ? ts('No secret refs found.')
                : null}
      </div>
      {more && !error && (
        <Button
          type="button"
          className="justify-self-start"
          size="sm"
          variant="outline"
          disabled={isValidating}
          onClick={() => void setSize(pages + 1)}
        >
          {ts('Load more')}
        </Button>
      )}
    </div>
  );
}

export function KubernetesDialog({
  workspace,
  existingNames,
  close,
  saved,
}: {
  workspace: string;
  existingNames: string[];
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
            {ts(
              'Run Jobs using a kubeconfig file, a Dagu secret or a ServiceAccount.'
            )}
          </DialogDescription>
        </DialogHeader>
        <KubernetesConnection
          workspace={workspace}
          existingNames={existingNames}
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
  existingNames = [],
  close,
  saved,
}: {
  connection?: Connection;
  workspace: string;
  existingNames?: string[];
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
  const nameErrorId = useId();
  const nameValid = /^[a-z0-9][a-z0-9-]{0,62}$/.test(name);
  const taken = !connection && existingNames.includes(name);
  const nameError = taken
    ? ts('A connection named {name} already exists.', { name })
    : name && !nameValid
      ? ts(
          'Use only lowercase letters, digits, and hyphens, and start with a letter or digit.'
        )
      : '';
  const initial = existing?.secretRef
    ? 'secretRef'
    : existing?.mode === Mode.inCluster
      ? Mode.inCluster
      : Mode.kubeconfig;
  const [mode, setMode] = useState<Mode | 'secretRef'>(initial);
  const [secretRef, setRef] = useState(existing?.secretRef ?? '');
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
          <div
            className={
              'grid min-w-0 items-start gap-3' +
              (!connection && manage ? ' sm:grid-cols-2' : '')
            }
          >
            {!connection && (
              <label className={field}>
                {ts('Name')}
                <Input
                  className="h-7 min-w-0 text-xs file:text-xs"
                  value={name}
                  maxLength={63}
                  autoComplete="off"
                  aria-invalid={!!nameError}
                  aria-describedby={nameError ? nameErrorId : undefined}
                  placeholder="build-cluster"
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
            {manage && (
              <label className={field}>
                {ts('Authentication')}
                <FieldSelect
                  className={clusterSelect}
                  aria-label={ts('Authentication')}
                  value={mode}
                  onValueChange={(value) => {
                    const next = value as typeof mode;
                    setMode(next);
                    setFile(undefined);
                    setRef(existing?.secretRef ?? '');
                    setPreview(next === initial ? existing : undefined);
                    setNs(existing?.defaultNamespace ?? '');
                    setError('');
                    setResult(undefined);
                  }}
                  options={[
                    { value: Mode.kubeconfig, label: ts('Import kubeconfig') },
                    {
                      value: 'secretRef',
                      label: ts('Reference a Dagu secret'),
                    },
                    {
                      value: Mode.inCluster,
                      label: ts('In-cluster ServiceAccount'),
                    },
                  ]}
                />
              </label>
            )}
          </div>
          {!connection && nameError && (
            <p
              role="alert"
              id={nameErrorId}
              className="text-xs text-destructive"
            >
              {nameError}
            </p>
          )}
          {manage && (
            <>
              {mode === 'secretRef' && (
                <KubeconfigSecret
                  workspace={workspace}
                  value={secretRef}
                  onChange={(ref) => {
                    setRef(ref);
                    setPreview(undefined);
                    setResult(undefined);
                    setError('');
                  }}
                />
              )}
              {mode === Mode.inCluster && (
                <p className={hint}>
                  {ts(
                    'The server and each runner need a ServiceAccount in the same cluster.'
                  )}
                </p>
              )}
              {mode === Mode.kubeconfig && (
                <label className={field}>
                  {ts('Kubeconfig file')}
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
                      ? !refPattern.test(secretRef.trim())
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
                      <FieldSelect
                        className={clusterSelect}
                        aria-label={ts('Cluster context')}
                        value={preview.context}
                        onValueChange={inspect}
                        options={preview.contexts.map((value) => ({
                          value,
                          label: value,
                        }))}
                      />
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
                  !preview || !ns.trim() || !nameValid || taken || large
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
                <FieldSelect
                  className={clusterSelect + ' sm:max-w-48'}
                  aria-label={ts('Namespace')}
                  value={testNS}
                  onValueChange={(value) => {
                    setTestNS(value);
                    setResult(undefined);
                  }}
                  options={Array.from(
                    new Set([
                      existing.defaultNamespace,
                      ...existing.allowedNamespaces,
                    ]),
                    (value) => ({ value, label: value })
                  )}
                />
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
