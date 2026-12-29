// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { useId } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { FieldSelect } from '@/components/ui/field-select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/i18n/I18nProvider';
import {
  botPrefix,
  feishuError,
  previewTemplate,
  previewTokens,
  type DeliveryDraft,
} from './notificationDrafts';

const selectStyle = 'h-9 w-full px-3 text-sm';
const example = '{workflow} · {event}\n{run} · {time}\n{url}';

export function FeishuFields({
  draft,
  onChange,
}: {
  draft: DeliveryDraft;
  onChange: (next: DeliveryDraft) => void;
}) {
  const { ts } = useI18n();
  const id = useId();
  const f = draft.feishu;
  const update = (change: Partial<typeof f>) =>
    onChange({ ...draft, feishu: { ...f, ...change } });
  const app = f.mode === 'app';
  const approval = f.format === 'approval';
  const error = feishuError(draft);
  const group = f.recipientType === 'chat_id';
  const approvalSample = [
    previewTokens.workflow,
    previewTokens.run,
    'Review sample request',
    previewTokens.url,
  ].join('\n');
  return (
    <div className="space-y-4">
      <div className="grid gap-3 @xl:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={id + 'mode'}>{ts('Delivery mode')}</Label>
          <FieldSelect
            className={selectStyle}
            id={id + 'mode'}
            value={f.mode}
            options={[
              { value: 'app', label: ts('Enterprise app') },
              { value: 'webhook', label: ts('Custom bot webhook') },
            ]}
            onValueChange={(mode) =>
              update({
                mode,
                format: approval ? 'card' : f.format,
                webhookUrl: '',
                signingSecret: '',
                clearSigningSecret: false,
              })
            }
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={id + 'format'}>{ts('Message format')}</Label>
          <FieldSelect
            className={selectStyle}
            id={id + 'format'}
            value={f.format}
            onValueChange={(format) => update({ format })}
            options={[
              { value: 'text', label: ts('Plain text') },
              { value: 'post', label: ts('Rich text') },
              { value: 'card', label: ts('Notification card') },
              { value: 'approval', label: ts('Approval card'), disabled: !app },
            ]}
          />
        </div>
      </div>
      {app ? (
        <>
          <p className="text-xs text-muted-foreground">
            {ts(
              'Use the app configured in Operations. Ask an administrator for its IDs and connection status.'
            )}
          </p>
          <div className="grid gap-3 @xl:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor={id + 'app'}>{ts('App ID')}</Label>
              <Input
                id={id + 'app'}
                required
                value={f.appId ?? ''}
                placeholder="cli_…"
                onChange={(e) => update({ appId: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={id + 'tenant'}>{ts('Tenant key')}</Label>
              <Input
                id={id + 'tenant'}
                required
                value={f.tenantKey ?? ''}
                onChange={(e) => update({ tenantKey: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={id + 'kind'}>{ts('Recipient')}</Label>
              <FieldSelect
                className={selectStyle}
                id={id + 'kind'}
                value={f.recipientType ?? ''}
                onValueChange={(recipientType) =>
                  update({ recipientType, recipientId: '' })
                }
                options={[
                  { value: 'chat_id', label: ts('Group') },
                  { value: 'open_id', label: ts('Person') },
                ]}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={id + 'recipient'}>
                {ts(group ? 'Group chat ID' : 'Open ID')}
              </Label>
              <Input
                id={id + 'recipient'}
                required
                value={f.recipientId ?? ''}
                placeholder={group ? 'oc_…' : 'ou_…'}
                onChange={(e) => update({ recipientId: e.target.value })}
              />
            </div>
          </div>
        </>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            {ts('Custom bots cannot receive approval actions.')}
          </p>
          <div className="space-y-2">
            <Label htmlFor={id + 'url'}>{ts('Bot webhook URL')}</Label>
            <Input
              id={id + 'url'}
              type="password"
              autoComplete="new-password"
              required={!f.webhookConfigured}
              value={f.webhookUrl}
              placeholder={
                f.webhookConfigured
                  ? ts('Leave blank to keep the saved value')
                  : botPrefix(draft.type) + '…'
              }
              onChange={(e) => update({ webhookUrl: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={id + 'secret'}>
              {ts('Signing secret (optional)')}
            </Label>
            <Input
              id={id + 'secret'}
              type="password"
              autoComplete="new-password"
              disabled={f.clearSigningSecret}
              value={f.signingSecret}
              placeholder={
                f.signingConfigured && !f.webhookUrl
                  ? ts('Leave blank to keep the saved value')
                  : undefined
              }
              onChange={(e) => update({ signingSecret: e.target.value })}
            />
          </div>
          {f.signingConfigured &&
            (f.webhookUrl ? (
              <p className="text-sm text-warning">
                {ts(
                  'Changing the bot URL drops the old signing secret. Enter the new secret if signing is enabled.'
                )}
              </p>
            ) : (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={f.clearSigningSecret}
                  onCheckedChange={(v) =>
                    update({ clearSigningSecret: !!v, signingSecret: '' })
                  }
                />
                {ts('Remove saved signing secret')}
              </label>
            ))}
        </>
      )}
      {approval ? (
        <p className="text-sm text-muted-foreground">
          {ts(
            'Approval cards use a fixed layout. Choose an allowlisted waiting step in workflow notifications.'
          )}
        </p>
      ) : (
        <div className="space-y-2">
          <Label htmlFor={id + 'template'}>{ts('Message template')}</Label>
          <Textarea
            id={id + 'template'}
            value={f.template ?? ''}
            rows={3}
            placeholder={example}
            onChange={(e) => update({ template: e.target.value })}
          />
          <code className="block break-words text-xs">
            {'{workflow} {run} {event} {time} {url}'}
          </code>
        </div>
      )}
      <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3">
        <p className="text-xs font-medium">{ts('Sample preview')}</p>
        <p className="whitespace-pre-wrap break-words text-sm">
          {approval
            ? approvalSample
            : previewTemplate(f.template?.trim() || example)}
        </p>
      </div>
      {error && (
        <p className="text-sm text-destructive" role="status">
          {ts(error)}
        </p>
      )}
    </div>
  );
}
