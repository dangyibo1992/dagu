// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type FieldProps } from '@rjsf/utils';
import { ConnectionProviderName } from '@/api/v1/schema';
import { useI18n } from '@/i18n/I18nProvider';
import { contextConnections } from './ConnectionField';
import type { InspectorFormContext } from './index';

export function ClusterField(props: FieldProps) {
  const { fieldPathId, registry, formData, onChange, disabled, readonly } =
    props;
  const { ts } = useI18n();
  const path = fieldPathId.path;
  const field = String(path[path.length - 1]);
  const ctx = registry.formContext as InspectorFormContext;
  const fields = ctx.clusterFields ?? {};
  const connections = contextConnections(ctx);
  const clusters =
    connections.state === 'ready' && !connections.readFailed
      ? connections.list.filter(
          (c) =>
            c.provider === ConnectionProviderName.kubernetes &&
            c.status === 'connected' &&
            c.kubernetes &&
            !c.kubernetes.disabled
        )
      : [];
  const selected = clusters.find(
    (c) => c.name === fields.connection
  )?.kubernetes;
  const value = String(formData ?? '');
  const locked = !!(disabled || readonly);
  const conflict =
    fields.kubeconfig !== undefined || fields.context !== undefined;
  const send = (s: string) => onChange(s || undefined, path);
  const select =
    'h-7 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs text-foreground disabled:opacity-60';
  const label = 'grid min-w-0 gap-1.5 text-xs font-medium';
  if (field === 'connection') {
    return (
      <label className={label}>
        {ts('Cluster connection')}
        <select
          id={fieldPathId.$id}
          className={select}
          disabled={locked || (conflict && !value)}
          value={value}
          onChange={(e) => send(e.target.value)}
        >
          <option value="">
            {String(
              ctx.clusterDefaults?.connection ?? ts('Runner configuration')
            )}
          </option>
          {value && !selected && (
            <option disabled value={value}>
              {value} · {ts('Cluster connection unavailable')}
            </option>
          )}
          {clusters.map((c) => (
            <option key={c.name} disabled={conflict} value={c.name}>
              {c.name} · {c.kubernetes?.defaultNamespace}
            </option>
          ))}
        </select>
        {conflict && (
          <span className="text-muted-foreground">
            {ts('Remove kubeconfig and context before selecting a connection.')}
          </span>
        )}
        {fields.connection && !selected ? (
          <span role="alert">{ts('Cluster connection unavailable')}</span>
        ) : null}
        {selected && (
          <code className="break-all font-normal text-muted-foreground">
            {selected.server}
          </code>
        )}
      </label>
    );
  }
  if (field === 'namespace' && fields.connection) {
    const choices = selected
      ? Array.from(
          new Set([selected.defaultNamespace, ...selected.allowedNamespaces])
        )
      : [];
    const effective = String(
      fields.namespace || selected?.defaultNamespace || ''
    );
    const invalid = !!effective && !choices.includes(effective);
    return (
      <label className={label}>
        {ts('Namespace')}
        <select
          id={fieldPathId.$id}
          className={select}
          value={value}
          disabled={
            locked ||
            !selected ||
            (!value &&
              !selected.allowedNamespaces.length &&
              !ctx.clusterDefaults?.namespace)
          }
          onChange={(e) => send(e.target.value)}
        >
          <option value="">
            {String(
              ctx.clusterDefaults?.namespace ||
                selected?.defaultNamespace ||
                '—'
            )}
          </option>
          {value && invalid && (
            <option disabled value={value}>
              {value}
            </option>
          )}
          {choices
            .filter(
              (ns) =>
                ns !== selected?.defaultNamespace ||
                value === ns ||
                ctx.clusterDefaults?.namespace
            )
            .map((ns) => (
              <option key={ns}>{ns}</option>
            ))}
        </select>
        {invalid && selected && (
          <span role="alert">{ts('Namespace not permitted')}</span>
        )}
      </label>
    );
  }
  // Keep the legacy reference picker. Hide unused conflicting fields,
  // but let authors clear conflicts already present in the document.
  if (fields.connection && !value) return null;
  const StringField = registry.fields.StringField!;
  return (
    <div className={label}>
      <label htmlFor={fieldPathId.$id}>
        {field === 'namespace'
          ? ts('Namespace')
          : field === 'context'
            ? ts('Cluster context')
            : field}
      </label>
      <StringField {...props} />
    </div>
  );
}
