// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { components } from '@/api/v1/schema';
import { useI18n } from '@/i18n/I18nProvider';
import type { TranslationKey } from '@/i18n/messages';
import { Check, CircleX, ShieldX } from 'lucide-react';

export type AuditEntry = components['schemas']['AuditEntry'];
type Translate = ReturnType<typeof useI18n>['t'];

const actions: Record<string, TranslationKey> = {
  dag_step_approve: 'localAudit.approve',
  dag_step_reject: 'localAudit.reject',
  dag_step_resume: 'localAudit.resume',
  dag_step_push_back: 'localAudit.pushBack',
  sub_dag_step_approve: 'localAudit.approve',
  sub_dag_step_reject: 'localAudit.reject',
  sub_dag_step_resume: 'localAudit.resume',
  sub_dag_step_push_back: 'localAudit.pushBack',
  dag_approval_resume: 'localAudit.resume',
  dag_execute: 'localAudit.execute',
  dag_execute_sync: 'localAudit.execute',
  dag_update: 'localAudit.update',
  dag_retry: 'localAudit.retry',
  dag_enqueue: 'localAudit.enqueue',
  auth_request_denied: 'localAudit.requestDenied',
  login: 'localAudit.login',
  login_failed: 'localAudit.login_failed',
  setup_admin: 'localAudit.setup_admin',
  connection_start: 'localAudit.connection_start',
  connection_end: 'localAudit.connection_end',
  command: 'localAudit.command',
  user_create: 'localAudit.user_create',
  user_update: 'localAudit.user_update',
  user_delete: 'localAudit.user_delete',
  password_reset: 'localAudit.password_reset',
  password_change: 'localAudit.password_change',
  secret_create: 'localAudit.secret_create',
  secret_update: 'localAudit.secret_update',
  secret_delete: 'localAudit.secret_delete',
  secret_enable: 'localAudit.secret_enable',
  secret_disable: 'localAudit.secret_disable',
  dag_create: 'localAudit.dag_create',
  dag_delete: 'localAudit.dag_delete',
  dag_rename: 'localAudit.dag_rename',
  webhook_create: 'localAudit.webhook_create',
  webhook_delete: 'localAudit.webhook_delete',
  webhook_toggle: 'localAudit.webhook_toggle',
  webhook_token_regenerate: 'localAudit.webhook_token_regenerate',
  api_key_create: 'localAudit.api_key_create',
  api_key_update: 'localAudit.api_key_update',
  api_key_delete: 'localAudit.api_key_delete',
  api_key_request_denied: 'localAudit.api_key_request_denied',
  service_account_create: 'localAudit.service_account_create',
  service_account_update: 'localAudit.service_account_update',
  service_account_delete: 'localAudit.service_account_delete',
  secret_value_write: 'localAudit.rotate',
  sync_pull: 'localAudit.pull',
  sync_publish: 'localAudit.publish',
  sync_publish_all: 'localAudit.publish',
  settings_save: 'localAudit.saveSettings',
  settings_delete: 'localAudit.deleteSettings',
  settings_enable: 'localAudit.enableSettings',
  settings_disable: 'localAudit.disableSettings',
  settings_test: 'localAudit.testSettings',
};

export function actionLabel(action: string, t: Translate) {
  const key =
    Object.prototype.hasOwnProperty.call(actions, action) && actions[action];
  return key ? t(key) : action;
}

export function sourceLabels(t: Translate): Record<string, string> {
  return {
    ui: 'Web',
    rest: 'REST API',
    mcp: 'MCP',
    feishu: t('localAudit.feishu'),
    scheduler: t('localAudit.scheduler'),
    cli: 'CLI',
    internal: t('localAudit.internal'),
    a2a: 'A2A',
  };
}

export const results: Record<string, string> = {
  succeeded: 'Succeeded',
  failed: 'Failed',
  denied: 'Denied',
  started: 'Started',
  received: 'Received',
};

export function AuditResult({ value }: { value?: string }) {
  const { ts, t } = useI18n();
  if (!value) return <>—</>;
  const status =
    value === 'success' ? 'succeeded' : value === 'failure' ? 'failed' : value;
  const Icon =
    status === 'failed'
      ? CircleX
      : status === 'denied'
        ? ShieldX
        : status === 'succeeded'
          ? Check
          : null;
  return (
    <span
      className={
        'inline-flex items-center gap-1 text-xs ' +
        (status === 'failed'
          ? 'text-destructive'
          : status === 'denied'
            ? 'text-warning'
            : 'text-muted-foreground')
      }
    >
      {Icon && <Icon aria-hidden className="size-3.5 shrink-0" />}
      {status === 'denied'
        ? t('localAudit.denied')
        : Object.prototype.hasOwnProperty.call(results, status)
          ? ts(results[status]!)
          : status}
    </span>
  );
}

export function auditMetadata(entry: AuditEntry) {
  let details: Record<string, unknown> = {};
  try {
    const decoded: unknown = JSON.parse(entry.details || '{}');
    if (decoded && typeof decoded === 'object' && !Array.isArray(decoded))
      details = decoded as Record<string, unknown>;
  } catch {
    // Legacy entries can carry a plain string, shown only in the drawer.
  }
  const text = (value: unknown) =>
    typeof value === 'string' ? value : undefined;
  const self = [
    'login',
    'login_failed',
    'setup_admin',
    'password_change',
  ].includes(entry.action);
  return {
    target:
      entry.resourceId ||
      text(details.target_username) ||
      (self ? entry.username || entry.userId : undefined) ||
      text(details.dag_name) ||
      text(details.resource_id) ||
      text(details.name) ||
      text(details.source_id) ||
      entry.mcpTool ||
      entry.resourceType,
    run: text(details.dag_run_id),
    step: text(details.step_name),
    details,
  };
}
