// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type FieldProps } from '@rjsf/utils';
import { ConnectionProviderName } from '@/api/v1/schema';
import { FieldSelect } from '@/components/ui/field-select';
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
      <div className={label}>
        <label htmlFor={fieldPathId.$id}>{ts('Cluster connection')}</label>
        <FieldSelect
          id={fieldPathId.$id}
          className={select}
          disabled={locked || (conflict && !value)}
          value={value}
          onValueChange={send}
          options={[
            {
              value: '',
              label: String(
                ctx.clusterDefaults?.connection ?? ts('Runner configuration')
              ),
            },
            ...(value && !selected
              ? [
                  {
                    value,
                    disabled: true,
                    label: `${value} · ${ts('Cluster connection unavailable')}`,
                  },
                ]
              : []),
            ...clusters.map((c) => ({
              value: c.name,
              disabled: conflict,
              label: c.kubernetes?.defaultNamespace
                ? `${c.name} · ${c.kubernetes.defaultNamespace}`
                : c.name,
            })),
          ]}
        />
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
      </div>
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
      <div className={label}>
        <label htmlFor={fieldPathId.$id}>{ts('Namespace')}</label>
        <FieldSelect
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
          onValueChange={send}
          options={[
            {
              value: '',
              label: String(
                ctx.clusterDefaults?.namespace ||
                  selected?.defaultNamespace ||
                  '—'
              ),
            },
            ...(value && invalid
              ? [{ value, disabled: true, label: value }]
              : []),
            ...choices
              .filter(
                (ns) =>
                  ns !== selected?.defaultNamespace ||
                  value === ns ||
                  ctx.clusterDefaults?.namespace
              )
              .map((ns) => ({ value: ns, label: ns })),
          ]}
        />
        {invalid && selected && (
          <span role="alert">{ts('Namespace not permitted')}</span>
        )}
      </div>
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
