import {
  AlertTriangle,
  ArrowRight,
  MoreHorizontal,
  Search,
  Bell,
  CheckCircle2,
  FlaskConical,
  Link2,
  Loader2,
  Plus,
  Settings,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import ConfirmDialog from '@/components/ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  NotificationEventType,
  NotificationProviderType,
} from '../../../../../api/v1/schema';
import { FeishuFields } from './FeishuFields';
import {
  isApprovalChannel,
  isFeishu,
  feishuError,
  feishuDestination,
  blankChannel,
  CHANNEL_PROVIDER_OPTIONS,
  DEFAULT_COMMAND_PLACEHOLDER,
  DEFAULT_MESSAGE_TEMPLATE,
  DEFAULT_SUBJECT_TEMPLATE,
  DeliveryDraft,
  deliveryLabel,
  DraftChannel,
  DraftSettings,
  DraftSubscription,
  DraftTarget,
  EVENT_OPTIONS,
  isSlackIncomingWebhookURL,
  providerIcon,
  providerLabel,
  PROVIDER_OPTIONS,
  replaceDeliveryProvider,
  TestResult,
  WEBHOOK_BODY_TEMPLATE_PLACEHOLDER,
} from './notificationDrafts';
import type { EffectiveNotificationRoute } from './useNotificationSettings';
import { I18nText } from '@/i18n/I18nText';
import { I18nProps } from '@/i18n/I18nProps';
import { useI18n } from '@/i18n/I18nProvider';
import { I18nTemplate } from '@/i18n/I18nTemplate';
import { useRemoteNode } from '@/contexts/RemoteNodeContext';
import { useProjectLabel } from '@/contexts/ProjectContext';
import {
  useCanManageCommandChannels,
  useCommandChannelsEnabled,
} from '@/contexts/AuthContext';

type ProviderFieldsProps = {
  draft: DeliveryDraft;
  onChange: (next: DeliveryDraft) => void;
};

/**
 * Provider fields adapt to the width of their own box, as the same fields sit
 * in the narrow Workflow panel and in a dialog.
 */
function ProviderFields(props: ProviderFieldsProps) {
  return (
    <div className="@container">
      <ProviderFieldsBody {...props} />
    </div>
  );
}

function ProviderFieldsBody({ draft, onChange }: ProviderFieldsProps) {
  const { ts } = useI18n();
  const fieldId = useId();
  const update = (patch: Partial<DeliveryDraft>) =>
    onChange({ ...draft, ...patch });

  if (isFeishu(draft))
    return <FeishuFields draft={draft} onChange={onChange} />;
  if (draft.type === NotificationProviderType.email) {
    return (
      <div className="grid gap-3 @xl:grid-cols-2">
        <label className="block space-y-2">
          <span className="text-sm font-medium">
            <I18nText text={'To'} />
          </span>
          <I18nProps>
            <Input
              value={draft.email.to}
              placeholder="To"
              onChange={(event) =>
                update({ email: { ...draft.email, to: event.target.value } })
              }
            />
          </I18nProps>
        </label>
        <label className="block space-y-2">
          <span className="text-sm font-medium">
            <I18nText text={'From'} />
          </span>
          <I18nProps>
            <Input
              value={draft.email.from}
              placeholder="From"
              onChange={(event) =>
                update({ email: { ...draft.email, from: event.target.value } })
              }
            />
          </I18nProps>
        </label>
        <label className="block space-y-2">
          <span className="text-sm font-medium">
            <I18nText text={'Cc'} />
          </span>
          <I18nProps>
            <Input
              value={draft.email.cc}
              placeholder="Cc"
              onChange={(event) =>
                update({ email: { ...draft.email, cc: event.target.value } })
              }
            />
          </I18nProps>
        </label>
        <label className="block space-y-2">
          <span className="text-sm font-medium">
            <I18nText text={'Bcc'} />
          </span>
          <I18nProps>
            <Input
              value={draft.email.bcc}
              placeholder="Bcc"
              onChange={(event) =>
                update({ email: { ...draft.email, bcc: event.target.value } })
              }
            />
          </I18nProps>
        </label>
        <label className="block space-y-2">
          <span className="text-sm font-medium">
            <I18nText text={'Subject prefix'} />
          </span>
          <I18nProps>
            <Input
              value={draft.email.subjectPrefix}
              placeholder="Subject prefix"
              onChange={(event) =>
                update({
                  email: { ...draft.email, subjectPrefix: event.target.value },
                })
              }
            />
          </I18nProps>
        </label>
        <label className="block space-y-2 @xl:col-span-2">
          <span className="text-sm font-medium">
            <I18nText text={'Email subject template'} />
          </span>
          <I18nProps>
            <Textarea
              className="@xl:col-span-2"
              aria-label="Email subject template"
              value={draft.email.subjectTemplate}
              placeholder={DEFAULT_SUBJECT_TEMPLATE}
              onChange={(event) =>
                update({
                  email: {
                    ...draft.email,
                    subjectTemplate: event.target.value,
                  },
                })
              }
            />
          </I18nProps>
        </label>
        <label className="block space-y-2 @xl:col-span-2">
          <span className="text-sm font-medium">
            <I18nText text={'Email body template'} />
          </span>
          <I18nProps>
            <Textarea
              className="min-h-24 py-1 @xl:col-span-2"
              aria-label="Email body template"
              value={draft.email.bodyTemplate}
              placeholder={DEFAULT_MESSAGE_TEMPLATE}
              onChange={(event) =>
                update({
                  email: { ...draft.email, bodyTemplate: event.target.value },
                })
              }
            />
          </I18nProps>
        </label>
        <label className="flex h-9 items-center gap-2 rounded-md border border-border px-3 text-sm">
          <Checkbox
            checked={draft.email.attachLogs}
            onCheckedChange={(value) =>
              update({
                email: { ...draft.email, attachLogs: !!value },
              })
            }
          />
          <I18nText text={'Attach logs'} />
        </label>
      </div>
    );
  }

  if (draft.type === NotificationProviderType.webhook) {
    const hasSlackURL =
      isSlackIncomingWebhookURL(draft.webhook.url) ||
      isSlackIncomingWebhookURL(draft.webhook.urlPreview || '');
    const dropsSavedHeaders =
      Object.keys(draft.webhook.headerPreviews || {}).length > 0 &&
      !draft.webhook.headers.trim() &&
      !draft.webhook.clearHeaders;
    const dropsSavedHMAC =
      !!draft.webhook.hmacSecretConfigured &&
      !draft.webhook.hmacSecret.trim() &&
      !draft.webhook.clearHmacSecret;
    const dropsSavedSecrets =
      draft.webhook.url.trim() !== '' && (dropsSavedHeaders || dropsSavedHMAC);
    return (
      <div className="space-y-3">
        <div className="space-y-2">
          <Label htmlFor={`${fieldId}-webhook-url`}>
            <I18nText text={'Webhook endpoint URL'} />
          </Label>
          <Input
            id={`${fieldId}-webhook-url`}
            value={draft.webhook.url}
            placeholder={
              draft.webhook.urlConfigured
                ? ts('URL configured ({preview})', {
                    preview: draft.webhook.urlPreview || ts('saved'),
                  })
                : 'https://example.com/webhook'
            }
            onChange={(event) =>
              update({
                webhook: { ...draft.webhook, url: event.target.value },
              })
            }
          />
          {dropsSavedSecrets && (
            <p className="text-xs text-muted-foreground">
              <I18nText
                text={
                  'A new URL drops the saved headers and HMAC secret. Enter them again to keep them.'
                }
              />
            </p>
          )}
        </div>
        {hasSlackURL && (
          <div className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
            <I18nText
              text={
                'This is a Slack Incoming Webhook URL. Select Slack as the provider.'
              }
            />
          </div>
        )}
        {draft.webhook.headerPreviews &&
          Object.keys(draft.webhook.headerPreviews).length > 0 && (
            <div className="flex flex-wrap gap-2">
              {Object.entries(draft.webhook.headerPreviews).map(
                ([key, value]) => (
                  <Badge key={key} variant="outline">
                    {key}: {value}
                  </Badge>
                )
              )}
            </div>
          )}
        <label className="block space-y-2">
          <span className="text-sm font-medium">
            <I18nText text={'Headers'} />
          </span>
          <I18nProps>
            <Textarea
              value={draft.webhook.headers}
              placeholder="Header-Name: value"
              onChange={(event) =>
                update({
                  webhook: { ...draft.webhook, headers: event.target.value },
                })
              }
            />
          </I18nProps>
        </label>
        <label className="block space-y-2">
          <span className="text-sm font-medium">
            <I18nText text={'HMAC secret'} />
          </span>
          <I18nProps>
            <Input
              type="password"
              value={draft.webhook.hmacSecret}
              placeholder={
                draft.webhook.hmacSecretConfigured
                  ? ts('HMAC secret configured')
                  : ts('HMAC secret')
              }
              onChange={(event) =>
                update({
                  webhook: { ...draft.webhook, hmacSecret: event.target.value },
                })
              }
            />
          </I18nProps>
        </label>
        <div className="space-y-2">
          <Label htmlFor={`${fieldId}-webhook-message-template`}>
            <I18nText text={'Webhook message template'} />
          </Label>
          <Textarea
            id={`${fieldId}-webhook-message-template`}
            className="min-h-24 py-1"
            value={draft.webhook.messageTemplate}
            placeholder={DEFAULT_MESSAGE_TEMPLATE}
            onChange={(event) =>
              update({
                webhook: {
                  ...draft.webhook,
                  messageTemplate: event.target.value,
                },
              })
            }
          />
          <p className="text-xs text-muted-foreground">
            <I18nTemplate
              text="Supports tokens such as {dag}, {status}, {error}, and {link}."
              values={{
                dag: <code>{'{{dag.name}}'}</code>,
                status: <code>{'{{run.status}}'}</code>,
                error: <code>{'{{run.error}}'}</code>,
                link: <code>{'{{run.link}}'}</code>,
              }}
            />
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${fieldId}-webhook-body-template`}>
            <I18nText text={'Webhook JSON body template'} />
          </Label>
          <Textarea
            id={`${fieldId}-webhook-body-template`}
            className="min-h-24 py-1 font-mono"
            value={draft.webhook.bodyTemplate}
            placeholder={WEBHOOK_BODY_TEMPLATE_PLACEHOLDER}
            onChange={(event) =>
              update({
                webhook: {
                  ...draft.webhook,
                  bodyTemplate: event.target.value,
                },
              })
            }
          />
          <p className="text-xs text-muted-foreground">
            <I18nText
              text={
                'Optional. Replaces the default webhook payload and must render as valid JSON. Supports the message-template tokens plus'
              }
            />{' '}
            <code>{'{{message}}'}</code>
            <I18nText
              text={'. Leave blank to keep the default Dagu payload.'}
            />
          </p>
          <div className="rounded-md border border-border bg-muted/30 px-3 py-2 text-xs">
            <div className="mb-1 text-muted-foreground">
              <I18nText text={'Example'} />
            </div>
            <code>{'{"text": "{{message}}"}'}</code>
          </div>
        </div>
        <div className="grid gap-2 @xl:grid-cols-2">
          <label className="flex h-9 items-center gap-2 rounded-md border border-border px-3 text-sm">
            <Checkbox
              checked={draft.webhook.clearHeaders}
              onCheckedChange={(value) =>
                update({
                  webhook: { ...draft.webhook, clearHeaders: !!value },
                })
              }
            />
            <I18nText text={'Clear headers'} />
          </label>
          <label className="flex h-9 items-center gap-2 rounded-md border border-border px-3 text-sm">
            <Checkbox
              checked={draft.webhook.clearHmacSecret}
              onCheckedChange={(value) =>
                update({
                  webhook: { ...draft.webhook, clearHmacSecret: !!value },
                })
              }
            />
            <I18nText text={'Clear HMAC'} />
          </label>
          <label className="flex h-9 items-center gap-2 rounded-md border border-border px-3 text-sm">
            <Checkbox
              checked={draft.webhook.allowInsecureHttp}
              onCheckedChange={(value) =>
                update({
                  webhook: { ...draft.webhook, allowInsecureHttp: !!value },
                })
              }
            />
            <I18nText text={'Allow HTTP'} />
          </label>
          <label className="flex h-9 items-center gap-2 rounded-md border border-border px-3 text-sm">
            <Checkbox
              checked={draft.webhook.allowPrivateNetwork}
              onCheckedChange={(value) =>
                update({
                  webhook: { ...draft.webhook, allowPrivateNetwork: !!value },
                })
              }
            />
            <I18nText text={'Allow private network'} />
          </label>
        </div>
      </div>
    );
  }

  if (draft.type === NotificationProviderType.slack) {
    return (
      <div className="space-y-3">
        <label className="block space-y-2">
          <span className="text-sm font-medium">
            <I18nText text={'Slack webhook URL'} />
          </span>
          <I18nProps>
            <Input
              type="password"
              value={draft.slack.webhookUrl}
              placeholder={
                draft.slack.webhookUrlConfigured
                  ? ts('Webhook URL configured ({preview})', {
                      preview: draft.slack.webhookUrlPreview || ts('saved'),
                    })
                  : ts('Slack webhook URL')
              }
              onChange={(event) =>
                update({
                  slack: { ...draft.slack, webhookUrl: event.target.value },
                })
              }
            />
          </I18nProps>
        </label>
        <label className="block space-y-2">
          <span className="text-sm font-medium">
            <I18nText text={'Slack message template'} />
          </span>
          <I18nProps>
            <Textarea
              className="min-h-24 py-1"
              aria-label="Slack message template"
              value={draft.slack.messageTemplate}
              placeholder={DEFAULT_MESSAGE_TEMPLATE}
              onChange={(event) =>
                update({
                  slack: {
                    ...draft.slack,
                    messageTemplate: event.target.value,
                  },
                })
              }
            />
          </I18nProps>
        </label>
      </div>
    );
  }

  if (draft.type === NotificationProviderType.command) {
    return (
      <div className="space-y-2">
        <Label htmlFor={`${fieldId}-command`}>
          <I18nText text={'Command'} />
        </Label>
        <Textarea
          id={`${fieldId}-command`}
          className="min-h-24 py-1 font-mono text-xs"
          required
          spellCheck={false}
          value={draft.command.command}
          placeholder={DEFAULT_COMMAND_PLACEHOLDER}
          onChange={(event) =>
            update({
              command: { command: event.target.value },
            })
          }
        />
        <p className="text-xs text-muted-foreground">
          <I18nText
            text={
              'The Dagu server runs this command. Unix uses sh -c and Windows uses PowerShell. The server stops it after 30 seconds, and a non-zero exit fails delivery.'
            }
          />
        </p>
        <p className="text-xs text-muted-foreground">
          <I18nTemplate
            text="The command runs as written. Run values are environment variables, such as {dagEnv}, {statusEnv}, {errorEnv}, DAG_RUN_ID, and RUN_URL. Quote them, as in {quotedError}. {logEnv} is a temporary file with up to 1 MiB of the run log, including lifecycle-handler output, and is removed after the command exits. On Windows, PowerShell reads these as {windowsEnv} and so on."
            values={{
              dagEnv: <code>$DAG_NAME</code>,
              statusEnv: <code>$STATUS</code>,
              errorEnv: <code>$ERROR</code>,
              quotedError: <code>"$ERROR"</code>,
              logEnv: <code>$EXECUTION_LOG</code>,
              windowsEnv: <code>$env:ERROR</code>,
            }}
          />
        </p>
      </div>
    );
  }

  if (draft.type === NotificationProviderType.teams) {
    return (
      <div className="space-y-3">
        <div className="rounded-md border border-border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
          <I18nText
            text={
              'Create an incoming-webhook Workflow in Teams, select its destination, save it, and copy the generated URL. Dagu sends the compatible MessageCard format automatically.'
            }
          />{' '}
          <a
            className="font-medium text-primary underline-offset-4 hover:underline"
            href="https://support.microsoft.com/en-US/Workflows/send-messages-in-teams-using-incoming-webhooks"
            target="_blank"
            rel="noreferrer"
          >
            <I18nText text={'Open Microsoft setup guide'} />
          </a>
          .
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${fieldId}-teams-webhook-url`}>
            <I18nText text={'Teams webhook URL'} />
          </Label>
          <Input
            id={`${fieldId}-teams-webhook-url`}
            type="password"
            value={draft.teams.webhookUrl}
            placeholder={
              draft.teams.webhookUrlConfigured
                ? ts('Webhook URL configured ({preview})', {
                    preview: draft.teams.webhookUrlPreview || ts('saved'),
                  })
                : 'https://...'
            }
            onChange={(event) =>
              update({
                teams: { ...draft.teams, webhookUrl: event.target.value },
              })
            }
          />
          <p className="text-xs text-muted-foreground">
            <I18nText
              text={
                'Only HTTPS URLs are accepted. A saved URL remains configured unless it is replaced.'
              }
            />
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${fieldId}-teams-message-template`}>
            <I18nText text={'Teams message template'} />
          </Label>
          <Textarea
            id={`${fieldId}-teams-message-template`}
            className="min-h-24 py-1"
            value={draft.teams.messageTemplate}
            placeholder={DEFAULT_MESSAGE_TEMPLATE}
            onChange={(event) =>
              update({
                teams: {
                  ...draft.teams,
                  messageTemplate: event.target.value,
                },
              })
            }
          />
          <p className="text-xs text-muted-foreground">
            <I18nTemplate
              text="Supports tokens such as {dag}, {status}, {error}, and {link}."
              values={{
                dag: <code>{'{{dag.name}}'}</code>,
                status: <code>{'{{run.status}}'}</code>,
                error: <code>{'{{run.error}}'}</code>,
                link: <code>{'{{run.link}}'}</code>,
              }}
            />
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 @xl:grid-cols-2">
        <label className="block space-y-2">
          <span className="text-sm font-medium">
            <I18nText text={'Bot token'} />
          </span>
          <I18nProps>
            <Input
              type="password"
              value={draft.telegram.botToken}
              placeholder={
                draft.telegram.botTokenConfigured
                  ? ts('Bot token configured ({preview})', {
                      preview: draft.telegram.botTokenPreview || ts('saved'),
                    })
                  : ts('Bot token')
              }
              onChange={(event) =>
                update({
                  telegram: { ...draft.telegram, botToken: event.target.value },
                })
              }
            />
          </I18nProps>
        </label>
        <label className="block space-y-2">
          <span className="text-sm font-medium">
            <I18nText text={'Chat ID'} />
          </span>
          <I18nProps>
            <Input
              value={draft.telegram.chatId}
              placeholder="Chat ID"
              onChange={(event) =>
                update({
                  telegram: { ...draft.telegram, chatId: event.target.value },
                })
              }
            />
          </I18nProps>
        </label>
      </div>
      <label className="block space-y-2">
        <span className="text-sm font-medium">
          <I18nText text={'Telegram topic ID'} />
        </span>
        <I18nProps>
          <Input
            aria-label="Telegram topic ID"
            value={draft.telegram.topicId}
            placeholder="Topic ID (optional, for forum groups)"
            onChange={(event) =>
              update({
                telegram: { ...draft.telegram, topicId: event.target.value },
              })
            }
          />
        </I18nProps>
      </label>
      <label className="block space-y-2">
        <span className="text-sm font-medium">
          <I18nText text={'Telegram message template'} />
        </span>
        <I18nProps>
          <Textarea
            className="min-h-24 py-1"
            aria-label="Telegram message template"
            value={draft.telegram.messageTemplate}
            placeholder={DEFAULT_MESSAGE_TEMPLATE}
            onChange={(event) =>
              update({
                telegram: {
                  ...draft.telegram,
                  messageTemplate: event.target.value,
                },
              })
            }
          />
        </I18nProps>
      </label>
    </div>
  );
}

type EventFilterEditorProps = {
  events: NotificationEventType[];
  onChange: (events: NotificationEventType[]) => void;
};

function EventFilterEditor({ events, onChange }: EventFilterEditorProps) {
  return (
    <div className="flex flex-wrap gap-2">
      {EVENT_OPTIONS.map((event) => {
        const checked = events.includes(event.value);
        return (
          <label
            key={event.value}
            className="flex h-8 items-center gap-2 rounded-md border border-border px-3 text-xs"
          >
            <Checkbox
              checked={checked}
              onCheckedChange={(value) =>
                onChange(
                  value
                    ? [...events, event.value]
                    : events.filter((item) => item !== event.value)
                )
              }
            />
            <I18nText text={event.label} />
          </label>
        );
      })}
      {events.length > 0 && (
        <Button variant="ghost" size="sm" onClick={() => onChange([])}>
          <I18nText text={'Use workflow events'} />
        </Button>
      )}
    </div>
  );
}

function EventSummary({
  events,
  fallback,
}: {
  events: NotificationEventType[];
  fallback: string;
}) {
  const labels = EVENT_OPTIONS.filter((event) =>
    events.includes(event.value)
  ).map((event) => event.label);

  if (labels.length === 0) {
    return <I18nText text={fallback} />;
  }

  return labels.map((label, index) => (
    <span key={label}>
      {index > 0 ? ', ' : ''}
      <I18nText text={label} />
    </span>
  ));
}

type NotificationOverviewCardProps = {
  coverage: { value: NotificationEventType; label: string; count: number }[];
  draft: DraftSettings;
  isDAGConfigured: boolean;
  hasDAGDestinations: boolean;
  hasUnsavedChanges: boolean;
  inheritedSourceLabel: string;
  error: string | null;
  notice: string | null;
  testResults: TestResult[];
  onEnabledChange: (enabled: boolean) => void;
  onEventsChange: (events: NotificationEventType[]) => void;
};

export function NotificationOverviewCard({
  coverage,
  draft,
  isDAGConfigured,
  hasDAGDestinations,
  hasUnsavedChanges,
  inheritedSourceLabel,
  error,
  notice,
  testResults,
  onEnabledChange,
  onEventsChange,
}: NotificationOverviewCardProps) {
  const { ts } = useI18n();
  // While projects are on, the project's rules stand in for workspace and
  // Global ones.
  const projectLabel = useProjectLabel();
  return (
    <Card>
      <CardHeader className="grid-cols-[minmax(0,1fr)_auto]">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Bell className="h-4 w-4 shrink-0 text-muted-foreground" />
          <CardTitle className="text-sm">
            <I18nText text={'Notification source'} />
          </CardTitle>
          <Badge variant={isDAGConfigured ? 'outline' : 'default'}>
            {isDAGConfigured ? (
              <I18nText text={'Workflow override'} />
            ) : (
              <I18nText text={'Inherited'} />
            )}
          </Badge>
          {isDAGConfigured && (
            <Badge variant={draft.enabled ? 'outline' : 'default'}>
              {draft.enabled ? (
                <I18nText text={'Override on'} />
              ) : (
                <I18nText text={'Override off'} />
              )}
            </Badge>
          )}
          {hasUnsavedChanges && (
            <Badge variant="warning">
              <I18nText text={'Unsaved changes'} />
            </Badge>
          )}
        </div>
        <div className="flex items-center justify-end">
          {isDAGConfigured && (
            <I18nProps>
              <Switch
                checked={draft.enabled}
                onCheckedChange={onEnabledChange}
                aria-label="Toggle notifications"
              />
            </I18nProps>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        {error && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="flex items-start gap-2 rounded-md border border-success/30 bg-success/10 p-3 text-sm text-success">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {coverage.length > 0 && (
          <section
            data-testid="workflow-notification-coverage"
            className="space-y-2"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
              <h4 className="text-xs font-medium">
                <I18nText
                  text={
                    isDAGConfigured
                      ? 'Send notifications when this workflow is'
                      : 'Run events'
                  }
                />
              </h4>
              <span className="text-xs text-muted-foreground">
                <I18nText text="Matching routes per event" />
              </span>
            </div>
            <div
              data-testid="workflow-notification-events"
              className="grid grid-cols-2 gap-1.5 @lg:grid-cols-3"
            >
              {coverage.map(({ value, label, count }) => {
                const checked = draft.events.includes(value);
                const Row = isDAGConfigured ? 'label' : 'div';
                return (
                  <Row
                    key={value}
                    data-event={value}
                    className="flex min-h-8 min-w-0 items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs has-[[data-state=checked]]:bg-muted/60 has-[[role=checkbox]]:cursor-pointer has-[[role=checkbox]]:hover:border-foreground/40"
                  >
                    {isDAGConfigured && (
                      <Checkbox
                        className="shrink-0"
                        aria-label={ts(label)}
                        aria-description={
                          ts('Matching routes per event') + ' · ' + count
                        }
                        checked={checked}
                        onCheckedChange={(selected) =>
                          onEventsChange(
                            selected
                              ? [...draft.events, value]
                              : draft.events.filter((item) => item !== value)
                          )
                        }
                      />
                    )}
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                      <I18nText text={label} />
                    </span>
                    <span
                      className={
                        count
                          ? 'rounded bg-foreground px-1.5 font-medium tabular-nums text-background'
                          : 'px-1.5 tabular-nums text-muted-foreground'
                      }
                    >
                      {count}
                    </span>
                  </Row>
                );
              })}
            </div>
            <p
              role="status"
              className="text-xs leading-5 text-muted-foreground"
            >
              {isDAGConfigured && !draft.events.length ? (
                <I18nText text="Select at least one event to save." />
              ) : isDAGConfigured && !draft.enabled ? (
                <I18nText text="This override mutes notifications. Reset it to inherit rules." />
              ) : !coverage.some(
                  (event) =>
                    event.value === NotificationEventType.dag_run_failed &&
                    event.count
                ) ? (
                <I18nText text="No route matches failed runs." />
              ) : null}
            </p>
          </section>
        )}

        {isDAGConfigured ? (
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">
              <I18nText
                text={
                  projectLabel
                    ? 'This workflow override replaces the project rules for future runs. Send test verifies delivery now.'
                    : 'This workflow override replaces workspace and Global rules for future runs. Send test verifies delivery now.'
                }
              />
            </div>
            {!hasDAGDestinations && (
              <div className="rounded-md border border-border bg-muted/50 px-3 py-2 text-xs text-foreground">
                <I18nText
                  text={
                    'This workflow override has no destinations. Inherited rules are not used while the override exists.'
                  }
                />
              </div>
            )}
            {hasUnsavedChanges && (
              <div className="text-xs text-muted-foreground">
                <I18nText
                  text={
                    'Save changes before leaving this page or sending a test.'
                  }
                />
              </div>
            )}
          </div>
        ) : (
          <div>
            <div className="text-xs font-medium text-foreground">
              <I18nText
                text="This workflow inherits {source}."
                values={{ source: inheritedSourceLabel }}
              />
            </div>
            <div className="mt-1 text-xs leading-5 text-muted-foreground">
              <I18nText
                text={
                  projectLabel
                    ? 'Create a workflow override only when this workflow needs different events or destinations. The effective order is workflow, then project.'
                    : 'Create a workflow override only when this workflow needs different events or destinations. The effective order is workflow, then workspace, then Global.'
                }
              />
            </div>
          </div>
        )}

        {testResults.length > 0 && (
          <div className="grid gap-2 @xl:grid-cols-2">
            {testResults.map((result) => (
              <div
                key={`${result.targetId}-${result.provider}`}
                className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm"
              >
                {result.delivered ? (
                  <CheckCircle2 className="h-4 w-4 text-success" />
                ) : (
                  <XCircle className="h-4 w-4 text-destructive" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate">
                    {result.targetName || result.provider}
                  </div>
                  {result.error && (
                    <div className="truncate text-xs text-destructive">
                      {result.error}
                    </div>
                  )}
                </div>
                <Badge variant={result.delivered ? 'success' : 'error'}>
                  {result.delivered ? (
                    <I18nText text={'Delivered'} />
                  ) : (
                    <I18nText text={'Failed'} />
                  )}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

type InheritedNotificationRoutesCardProps = {
  sourceLabel: string;
  routes: EffectiveNotificationRoute[];
  manageRulesHref: string;
};

export function InheritedNotificationRoutesCard({
  sourceLabel,
  routes,
  manageRulesHref,
}: InheritedNotificationRoutesCardProps) {
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Link2 className="h-4 w-4 shrink-0 text-muted-foreground" />
          <CardTitle className="truncate text-sm">
            <I18nText text={'Effective Inherited Routes'} />
          </CardTitle>
          <Badge variant="default" className="max-w-full">
            <span className="truncate">{sourceLabel}</span>
          </Badge>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to={manageRulesHref}>
            <Settings className="h-4 w-4" />
            <I18nText text={'Manage rules'} />
          </Link>
        </Button>
      </CardHeader>
      <CardContent>
        {routes.length === 0 ? (
          <div className="text-sm text-muted-foreground">
            <I18nText
              text={'No inherited route is configured for this workflow.'}
            />
          </div>
        ) : (
          <div className="divide-y divide-border rounded-md border border-border">
            {routes.map((route) => {
              const Icon = providerIcon(route.provider);
              const active = route.enabled && route.channelEnabled;
              return (
                <div
                  key={route.id}
                  className="flex flex-col gap-2 px-3 py-3 text-sm @xl:flex-row @xl:items-center @xl:justify-between"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="truncate font-medium">
                      {route.channelName}
                    </span>
                    <Badge variant={active ? 'outline' : 'default'}>
                      {active ? (
                        <I18nText text={'Active'} />
                      ) : (
                        <I18nText text={'Inactive'} />
                      )}
                    </Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    <EventSummary events={route.events} fallback="No events" />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Explains why the current user cannot add, toggle, test, or edit local command
 * channels on the selected node, or returns undefined when they can.
 */
export function useCommandChannelLockReason(): string | undefined {
  const remoteNode = useRemoteNode();
  const enabled = useCommandChannelsEnabled();
  const canManage = useCanManageCommandChannels();
  // A remote node checks its own role and permissions, which this server's
  // configuration does not describe, so its API decides instead.
  if (canManage || remoteNode !== 'local') {
    return undefined;
  }
  return enabled
    ? 'Only admins can change or test local command channels.'
    : 'This server does not run local commands. Enable permissions.write_dags and permissions.run_dags to deliver to this channel.';
}

type NotificationChannelsSectionProps = {
  channels: DraftChannel[];
  emailConfigured: boolean;
  onSave: (channel: DraftChannel) => Promise<void>;
  onDelete: (channel: DraftChannel) => Promise<void>;
  onTest: (channelId: string) => Promise<TestResult | undefined>;
};

function channelDestination(channel: DraftChannel): string {
  switch (channel.type) {
    case NotificationProviderType.feishu:
    case NotificationProviderType.lark:
      return channel.feishu.mode === 'app'
        ? channel.feishu.recipientId || 'Enterprise app'
        : 'Custom bot webhook';
    case NotificationProviderType.email:
      return channel.email.to;
    case NotificationProviderType.slack:
    case NotificationProviderType.teams:
      return 'Incoming webhook';
    case NotificationProviderType.telegram:
      return 'Bot destination';
    case NotificationProviderType.webhook:
      try {
        return new URL(channel.webhook.urlPreview || '').hostname;
      } catch {
        return 'Webhook destination';
      }
    case NotificationProviderType.command:
      // The command can contain credentials, including on the first line.
      return 'Command hidden';
  }
}

export function TestDeliveryDialog({
  destinations,
  disabled,
  onClose,
  onConfirm,
}: {
  destinations: DraftChannel[];
  disabled: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { ts } = useI18n();
  return (
    <ConfirmDialog
      title={ts('Confirm test delivery')}
      buttonText={ts('Send test')}
      visible
      submitOnEnter={false}
      initialFocus="cancel"
      restoreFocus
      dismissModal={onClose}
      submitDisabled={disabled || !destinations.length}
      onSubmit={onConfirm}
    >
      <div
        data-testid="channel-test-preview"
        className="max-h-[55vh] space-y-3 overflow-y-auto text-sm"
      >
        {destinations.map((channel, index) => (
          <div key={index} className="space-y-2">
            <div className="space-y-1 rounded-md border bg-muted/40 p-3 [overflow-wrap:anywhere]">
              <p className="font-medium">{deliveryLabel(channel)}</p>
              <p className="text-xs text-muted-foreground">
                {ts(providerLabel(channel.type))} ·{' '}
                {ts(channelDestination(channel))}
              </p>
            </div>
            <p className="[overflow-wrap:anywhere]">
              {isFeishu(channel)
                ? ts('Send a read-only sample to {destination}?', {
                    destination: feishuDestination(channel),
                  })
                : channel.type === NotificationProviderType.command
                  ? ts('Testing runs the saved command on the selected server.')
                  : ts(
                      'This sends a real test message to the saved destination.'
                    )}
            </p>
            {!channel.enabled && (
              <p className="text-xs text-muted-foreground">
                {ts('The channel will stay disabled after the test.')}
              </p>
            )}
          </div>
        ))}
      </div>
    </ConfirmDialog>
  );
}

function ChannelListRow({
  channel,
  emailMissing,
  lockedReason,
  onEdit,
  onDelete,
  onSave,
  onTest,
}: {
  channel: DraftChannel;
  emailMissing: boolean;
  // lockedReason explains why the channel cannot be toggled, tested, or edited.
  lockedReason?: string;
  onEdit: () => void;
  onDelete: () => void;
  onSave: NotificationChannelsSectionProps['onSave'];
  onTest: NotificationChannelsSectionProps['onTest'];
}) {
  const { ts } = useI18n();
  const Icon = providerIcon(channel.type);
  const label = deliveryLabel(channel);
  const [pending, setPending] = useState<'toggle' | 'test' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [delivered, setDelivered] = useState(false);
  const [review, setReview] = useState<DraftChannel | null>(null);
  useEffect(() => {
    setDelivered(false);
    setError(null);
    setReview(null);
  }, [channel]);

  const toggle = async (enabled: boolean) => {
    setPending('toggle');
    setError(null);
    try {
      await onSave({ ...channel, enabled });
    } catch (error) {
      setError(
        error instanceof Error ? error.message : ts('Failed to save channel')
      );
    } finally {
      setPending(null);
    }
  };
  const testBlocked =
    pending !== null ||
    lockedReason !== undefined ||
    emailMissing ||
    (isFeishu(channel) && !channel.enabled);
  const test = async () => {
    if (testBlocked || review !== channel) return;
    setReview(null);
    setPending('test');
    setError(null);
    setDelivered(false);
    try {
      const result = await onTest(channel.id!);
      if (!result?.delivered) {
        throw new Error(result?.error || ts('Delivery failed'));
      }
      setDelivered(true);
    } catch (error) {
      setError(
        !isFeishu(channel) && error instanceof Error
          ? error.message
          : ts('Failed to send test notification')
      );
    } finally {
      setPending(null);
    }
  };

  return (
    <li
      aria-label={label}
      className="flex min-w-0 flex-col gap-2 p-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
    >
      <div className="flex min-w-0 items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-muted/50 text-foreground">
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 space-y-0.5 [overflow-wrap:anywhere]">
          <h3 className="break-words text-sm font-medium">{label}</h3>
          <p className="break-words text-xs text-muted-foreground">
            <I18nText text={providerLabel(channel.type)} /> ·{' '}
            <I18nText text={channelDestination(channel)} />
          </p>
          {emailMissing && (
            <p className="flex items-start gap-1 text-xs">
              <AlertTriangle className="size-3.5 shrink-0" />
              {ts('Configure email delivery before testing an email channel.')}
            </p>
          )}
          {delivered && (
            <p
              role="status"
              className="flex items-center gap-2 text-sm text-success"
            >
              <CheckCircle2 className="size-4" />
              <I18nText text={'Test delivered'} />
            </p>
          )}
          {error && (
            <p role="alert" className="break-words text-sm text-destructive">
              {error}
            </p>
          )}
          {lockedReason && (
            <p className="break-words text-sm text-warning">
              <I18nText text={lockedReason} />
            </p>
          )}
        </div>
      </div>
      <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">
        <label className="flex min-h-9 items-center gap-3 text-sm text-muted-foreground">
          <I18nText text={channel.enabled ? 'Enabled' : 'Disabled'} />
          <Switch
            checked={channel.enabled}
            disabled={pending !== null || lockedReason !== undefined}
            onCheckedChange={toggle}
            aria-label={ts('Toggle {title}', { title: label })}
          />
          {pending === 'toggle' && <Loader2 className="size-4 animate-spin" />}
        </label>
        <Button
          variant="outline"
          size="sm"
          disabled={testBlocked}
          onClick={() => setReview(channel)}
        >
          {pending === 'test' && <Loader2 className="size-4 animate-spin" />}
          <I18nText text={pending === 'test' ? 'Sending...' : 'Test'} />
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={pending !== null || lockedReason !== undefined}
          onClick={onEdit}
        >
          <I18nText text={'Edit'} />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              disabled={pending !== null}
              aria-label={ts('Channel actions for {channel}', {
                channel: label,
              })}
            >
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onSelect={onDelete}
              className="gap-2 text-destructive"
            >
              <Trash2 className="size-4" />
              <I18nText text={'Delete channel'} />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {review === channel && (
        <TestDeliveryDialog
          destinations={[channel]}
          disabled={testBlocked}
          onClose={() => setReview(null)}
          onConfirm={test}
        />
      )}
    </li>
  );
}

export function NotificationChannelsSection({
  channels,
  emailConfigured,
  onSave,
  onDelete,
  onTest,
}: NotificationChannelsSectionProps) {
  const { ts } = useI18n();
  const fieldId = useId();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'enabled' | 'disabled'>('all');
  const [editor, setEditor] = useState<DraftChannel | null>(null);
  const [deleting, setDeleting] = useState<DraftChannel | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const commandLockReason = useCommandChannelLockReason();
  const providerOptions = CHANNEL_PROVIDER_OPTIONS.filter(
    (provider) =>
      provider.value !== NotificationProviderType.command ||
      commandLockReason === undefined
  );
  const editorIncomplete =
    !editor?.name.trim() ||
    !!feishuError(editor) ||
    (editor.type === NotificationProviderType.command &&
      !editor.command.command.trim());
  const query = search.trim().toLocaleLowerCase();
  const matches = channels.filter((channel) =>
    [
      deliveryLabel(channel),
      ts(providerLabel(channel.type)),
      ts(channelDestination(channel)),
    ].some((value) => value.toLocaleLowerCase().includes(query))
  );
  const enabled = matches.filter((channel) => channel.enabled).length;
  const filters = [
    ['all', ts('All'), matches.length],
    ['enabled', ts('Enabled'), enabled],
    ['disabled', ts('Disabled'), matches.length - enabled],
  ] as const;
  const filteredChannels = matches.filter(
    (channel) => filter === 'all' || channel.enabled === (filter === 'enabled')
  );
  const edit = (channel: DraftChannel) => {
    setError(null);
    setEditor(channel);
  };
  const save = async () => {
    if (!editor || editorIncomplete) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(editor);
      setEditor(null);
      setSearch('');
      setFilter('all');
    } catch (error) {
      setError(
        error instanceof Error ? error.message : ts('Failed to save channel')
      );
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    if (!deleting) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onDelete(deleting);
      setDeleting(null);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : ts('Failed to delete channel')
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      className="@container min-w-0 space-y-3"
      aria-label={ts('Notification Channels')}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold">
              <I18nText text={'Channels'} />
            </h2>
            <span className="text-sm text-muted-foreground">
              {ts(
                channels.length === 1 ? '{count} channel' : '{count} channels',
                { count: channels.length }
              )}
            </span>
          </div>
          <p className="text-sm text-muted-foreground">
            <I18nText
              text={
                'Create reusable destinations, then choose events in Rules.'
              }
            />
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="sm"
            className="bg-foreground text-background hover:bg-foreground/90"
            onClick={() => edit(blankChannel(NotificationProviderType.slack))}
          >
            <Plus className="size-4" />
            <I18nText text={'Add channel'} />
          </Button>
          <Link
            to="/notification-rules"
            className="inline-flex items-center gap-2 text-xs text-foreground hover:underline"
          >
            <I18nText text={'View rules'} />
            <ArrowRight className="size-4" />
          </Link>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-56 @3xl:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label={ts('Search channels')}
            placeholder={ts('Search channels')}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="h-8 pl-9 text-xs"
          />
        </div>
        <div className="flex flex-wrap gap-1 rounded-md bg-muted p-1">
          {filters.map(([key, title, count]) => (
            <Button
              key={key}
              data-testid={'channel-filter-' + key}
              aria-pressed={filter === key}
              size="xs"
              variant="ghost"
              className="gap-2 px-2 aria-pressed:bg-foreground aria-pressed:text-background"
              onClick={() => setFilter(key)}
            >
              {title}
              <span className="tabular-nums opacity-80">{count}</span>
            </Button>
          ))}
        </div>
      </div>
      {filteredChannels.length ? (
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
          {filteredChannels.map((channel) => (
            <ChannelListRow
              key={channel.id}
              channel={channel}
              emailMissing={
                channel.type === NotificationProviderType.email &&
                !emailConfigured
              }
              lockedReason={
                channel.type === NotificationProviderType.command
                  ? commandLockReason
                  : undefined
              }
              onSave={onSave}
              onTest={onTest}
              onEdit={() => edit(channel)}
              onDelete={() => {
                setError(null);
                setDeleting(channel);
              }}
            />
          ))}
        </ul>
      ) : (
        <div className="rounded-lg border border-dashed border-border-strong px-6 py-10 text-center">
          <Bell className="mx-auto mb-3 size-7 text-muted-foreground" />
          <p className="text-sm font-medium">
            <I18nText
              text={
                channels.length
                  ? 'No matching channels'
                  : 'No channels configured.'
              }
            />
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            <I18nText
              text={
                channels.length
                  ? 'Try a different name or provider.'
                  : 'Add a channel to create your first notification destination.'
              }
            />
          </p>
          {channels.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => {
                setFilter('all');
                setSearch('');
              }}
            >
              {ts('Clear all filters')}
            </Button>
          )}
        </div>
      )}
      <Dialog
        open={editor !== null}
        onOpenChange={(open) => {
          if (!open && !saving) {
            setEditor(null);
          }
        }}
      >
        <DialogContent
          className="flex max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl flex-col gap-0 overflow-hidden p-0"
          onInteractOutside={(event) => event.preventDefault()}
        >
          <DialogHeader className="border-b border-border px-6 py-5 pr-12">
            <DialogTitle>
              <I18nText text={editor?.id ? 'Edit channel' : 'Add channel'} />
            </DialogTitle>
            <DialogDescription>
              <I18nText
                text={'Save a destination, then use it in notification rules.'}
              />
            </DialogDescription>
          </DialogHeader>
          {editor && (
            <form
              className="flex min-h-0 flex-col"
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              {/* Chromium never scrolls a fieldset shrunk by a flex parent. */}
              <div className="min-h-0 overflow-y-auto p-6">
                <fieldset disabled={saving} className="space-y-5">
                  {error && (
                    <p role="alert" className="text-sm text-destructive">
                      {error}
                    </p>
                  )}
                  <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
                    <div className="space-y-2">
                      <Label htmlFor={`${fieldId}-name`}>
                        <I18nText text={'Channel name'} />
                      </Label>
                      <Input
                        id={`${fieldId}-name`}
                        required
                        value={editor.name}
                        onChange={(event) =>
                          setEditor({ ...editor, name: event.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`${fieldId}-provider`}>
                        <I18nText text={'Provider'} />
                      </Label>
                      <Select
                        value={editor.type}
                        disabled={saving}
                        onValueChange={(value) =>
                          setEditor({
                            ...replaceDeliveryProvider(
                              editor,
                              value as NotificationProviderType
                            ),
                            id: editor.id,
                          })
                        }
                      >
                        <SelectTrigger id={`${fieldId}-provider`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {providerOptions.map((provider) => (
                            <SelectItem
                              key={provider.value}
                              value={provider.value}
                            >
                              <I18nText text={provider.label} />
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <ProviderFields
                    draft={editor}
                    onChange={(next) => setEditor({ ...next, id: editor.id })}
                  />
                  <label className="flex min-h-9 items-center gap-3 text-sm">
                    <Switch
                      checked={editor.enabled}
                      disabled={saving}
                      onCheckedChange={(enabled) =>
                        setEditor({ ...editor, enabled })
                      }
                    />
                    <I18nText text={'Enabled'} />
                  </label>
                </fieldset>
              </div>
              <DialogFooter className="gap-2 border-t border-border px-6 py-4">
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => setEditor(null)}
                >
                  <I18nText text={'Cancel'} />
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={saving || editorIncomplete}
                >
                  {saving && <Loader2 className="size-4 animate-spin" />}
                  <I18nText
                    text={editor.id ? 'Save changes' : 'Create channel'}
                  />
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        title={ts('Delete channel')}
        buttonText={ts('Delete')}
        visible={deleting !== null}
        dismissModal={() => {
          if (!saving) {
            setDeleting(null);
          }
        }}
        onSubmit={remove}
        submitDisabled={saving}
      >
        <p className="break-words text-sm">
          {ts('Delete {channel}?', {
            channel: deleting ? deliveryLabel(deleting) : '',
          })}
        </p>
        {error && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {error}
          </p>
        )}
      </ConfirmDialog>
    </section>
  );
}

type DAGSubscriptionsSectionProps = {
  approvalSteps?: string[];
  unsaved?: boolean;
  draft: DraftSettings;
  channels: DraftChannel[];
  testingTargetId: string | null;
  manageChannelsHref?: string;
  onAdd: () => void;
  onUpdate: (
    index: number,
    updater: (subscription: DraftSubscription) => DraftSubscription
  ) => void;
  onDelete: (index: number) => void;
  onTest: (targetId?: string, events?: NotificationEventType[]) => void;
};

export function DAGSubscriptionsSection({
  approvalSteps,
  unsaved,
  draft,
  channels,
  testingTargetId,
  manageChannelsHref,
  onAdd,
  onUpdate,
  onDelete,
  onTest,
}: DAGSubscriptionsSectionProps) {
  const [expandedEventRows, setExpandedEventRows] = useState<Set<string>>(
    () => new Set()
  );
  const commandLockReason = useCommandChannelLockReason();
  const channelsById = useMemo(() => {
    const map = new Map<string, DraftChannel>();
    channels.forEach((channel) => {
      if (channel.id) {
        map.set(channel.id, channel);
      }
    });
    return map;
  }, [channels]);
  const toggleEventRow = (key: string) => {
    setExpandedEventRows((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  return (
    <>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium text-foreground">
          <I18nText text={'Send to'} />
        </h3>
        <div className="flex items-center gap-2">
          {manageChannelsHref && (
            <Button asChild variant="ghost" size="sm">
              <Link to={manageChannelsHref}>
                <Settings className="h-4 w-4" />
                <I18nText text={'Manage channels'} />
              </Link>
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={onAdd}
            disabled={channels.filter((channel) => channel.id).length === 0}
          >
            <Plus className="h-4 w-4" />
            <I18nText text={'Add channel'} />
          </Button>
        </div>
      </div>

      {draft.subscriptions.length === 0 ? (
        <Card>
          <CardContent className="space-y-2 py-8 text-sm text-muted-foreground">
            <div>
              <I18nText text={'No workflow override channels selected.'} />
            </div>
            <div>
              <I18nText
                text={
                  'Inherited rules are not used while this workflow override exists. Add a channel or reset to inherit.'
                }
              />
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {draft.subscriptions.map((subscription, index) => {
            const channel = channelsById.get(subscription.channelId);
            const approval = isApprovalChannel(channel);
            const Icon = providerIcon(channel?.type);
            const lockReason =
              channel?.type === NotificationProviderType.command
                ? commandLockReason
                : undefined;
            const usedChannelIds = new Set(
              draft.subscriptions
                .filter((_, subIndex) => subIndex !== index)
                .map((item) => item.channelId)
            );
            const rowKey =
              subscription.id ||
              subscription.channelId ||
              `subscription-${index}`;
            const eventsExpanded = expandedEventRows.has(rowKey);
            const hasCustomEvents = subscription.events.length > 0;
            return (
              <Card
                key={subscription.id || `${subscription.channelId}-${index}`}
              >
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="truncate text-sm font-medium">
                        {channel?.name || subscription.channelId}
                      </span>
                      <Badge
                        variant={
                          subscription.enabled && channel?.enabled
                            ? 'success'
                            : 'default'
                        }
                      >
                        {subscription.enabled && channel?.enabled ? (
                          <I18nText text={'Enabled'} />
                        ) : (
                          <I18nText text={'Disabled'} />
                        )}
                      </Badge>
                      {!subscription.id && (
                        <Badge variant="warning">
                          <I18nText text={'Unsaved'} />
                        </Badge>
                      )}
                      {!channel && (
                        <Badge variant="error">
                          <I18nText text={'Missing'} />
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={subscription.enabled}
                        onCheckedChange={(enabled) =>
                          onUpdate(index, (current) => ({
                            ...current,
                            enabled,
                          }))
                        }
                        aria-label={`Toggle ${channel?.name || subscription.channelId}`}
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          subscription.id &&
                          onTest(subscription.id, subscription.events)
                        }
                        disabled={
                          !subscription.id ||
                          (isFeishu(channel) &&
                            (unsaved || !channel?.enabled)) ||
                          testingTargetId !== null ||
                          lockReason !== undefined
                        }
                      >
                        {testingTargetId === subscription.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <FlaskConical className="h-4 w-4" />
                        )}
                        <I18nText text={'Send test'} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onDelete(index)}
                        aria-label={`Delete ${channel?.name || subscription.channelId}`}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </div>

                  {lockReason && (
                    <p className="text-sm text-warning">
                      <I18nText text={lockReason} />
                    </p>
                  )}
                  <div className="grid gap-3 @xl:grid-cols-[minmax(220px,320px)_minmax(0,1fr)]">
                    <Select
                      value={subscription.channelId}
                      onValueChange={(channelId) =>
                        onUpdate(index, (current) => ({
                          ...current,
                          channelId,
                          approvalStep: undefined,
                          events: isApprovalChannel(channelsById.get(channelId))
                            ? [NotificationEventType.dag_run_waiting]
                            : approval
                              ? []
                              : current.events,
                        }))
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {channels
                          .filter((item) => item.id)
                          .map((item) => (
                            <SelectItem
                              key={item.id}
                              value={item.id || ''}
                              disabled={
                                !!item.id && usedChannelIds.has(item.id)
                              }
                            >
                              {item.name || (
                                <I18nText text={providerLabel(item.type)} />
                              )}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>

                    {approval ? (
                      <label className="space-y-2 text-sm">
                        <span className="font-medium">
                          <I18nText text={'Approval step'} />
                        </span>
                        {approvalSteps ? (
                          <select
                            className="h-9 w-full rounded-md border border-input bg-background px-3"
                            value={subscription.approvalStep || ''}
                            required
                            onChange={(e) =>
                              onUpdate(index, (current) => ({
                                ...current,
                                approvalStep: e.target.value,
                                events: [NotificationEventType.dag_run_waiting],
                              }))
                            }
                          >
                            <option value="">
                              <I18nText text={'Select a waiting step'} />
                            </option>
                            {approvalSteps.map((step) => (
                              <option key={step} value={step}>
                                {step}
                              </option>
                            ))}
                            {subscription.approvalStep &&
                              !approvalSteps.includes(
                                subscription.approvalStep
                              ) && (
                                <option
                                  disabled
                                  value={subscription.approvalStep}
                                >
                                  {subscription.approvalStep}
                                </option>
                              )}
                          </select>
                        ) : (
                          <Input
                            required
                            value={subscription.approvalStep ?? ''}
                            onChange={(e) =>
                              onUpdate(index, (current) => ({
                                ...current,
                                approvalStep: e.target.value,
                                events: [NotificationEventType.dag_run_waiting],
                              }))
                            }
                          />
                        )}
                      </label>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
                        <span className="text-muted-foreground">
                          <I18nText text={'Events:'} />{' '}
                          <EventSummary
                            events={subscription.events}
                            fallback={
                              subscription.events.length === 0
                                ? 'Same as workflow events'
                                : 'Custom events'
                            }
                          />
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          {hasCustomEvents && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                onUpdate(index, (current) => ({
                                  ...current,
                                  events: [],
                                }))
                              }
                            >
                              <I18nText text={'Use workflow events'} />
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => toggleEventRow(rowKey)}
                          >
                            {eventsExpanded ? (
                              <I18nText text={'Hide events'} />
                            ) : (
                              <I18nText text={'Customize events'} />
                            )}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                  {isFeishu(channel) && (
                    <p className="text-xs text-muted-foreground">
                      <I18nText
                        text={
                          !channel?.enabled
                            ? 'This channel is disabled. Enable it in Channels.'
                            : approval
                              ? approvalSteps?.length === 0
                                ? 'No eligible approval steps found.'
                                : !draft.events.includes(
                                      NotificationEventType.dag_run_waiting
                                    )
                                  ? 'Enable Waiting in workflow events before saving an approval route.'
                                  : 'Only Waiting events for an allowlisted step can request approval.'
                              : 'Read-only notifications. Choose an app approval card to enable decisions.'
                        }
                      />
                    </p>
                  )}
                  {!approval && eventsExpanded && (
                    <EventFilterEditor
                      events={subscription.events}
                      onChange={(events) =>
                        onUpdate(index, (current) => ({
                          ...current,
                          events,
                        }))
                      }
                    />
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}

type DAGLocalTargetsSectionProps = {
  unsaved: boolean;
  draft: DraftSettings;
  testingTargetId: string | null;
  onAdd: () => void;
  onUpdate: (
    index: number,
    updater: (target: DraftTarget) => DraftTarget
  ) => void;
  onDelete: (index: number) => void;
  onTest: (targetId?: string, events?: NotificationEventType[]) => void;
};

export function DAGLocalTargetsSection({
  unsaved,
  draft,
  testingTargetId,
  onAdd,
  onUpdate,
  onDelete,
  onTest,
}: DAGLocalTargetsSectionProps) {
  if (draft.targets.length === 0) {
    return (
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onAdd}>
          <Link2 className="h-4 w-4" />
          <I18nText text={'Add custom destination'} />
        </Button>
      </div>
    );
  }

  return (
    <>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium text-foreground">
          <I18nText text={'Custom Destinations'} />
        </h3>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={onAdd}>
            <Plus className="h-4 w-4" />
            <I18nText text={'Add custom'} />
          </Button>
        </div>
      </div>
      <div className="space-y-3">
        {draft.targets.map((target, index) => {
          const Icon = providerIcon(target.type);
          return (
            <Card key={target.id || index}>
              <CardHeader className="grid-cols-[1fr_auto]">
                <div className="flex min-w-0 items-center gap-2">
                  <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <CardTitle className="truncate text-sm">
                    {deliveryLabel(target)}
                  </CardTitle>
                  <Badge variant={target.enabled ? 'success' : 'default'}>
                    {target.enabled ? (
                      <I18nText text={'Enabled'} />
                    ) : (
                      <I18nText text={'Disabled'} />
                    )}
                  </Badge>
                  {!target.id && (
                    <Badge variant="warning">
                      <I18nText text={'Unsaved'} />
                    </Badge>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    checked={target.enabled}
                    onCheckedChange={(enabled) =>
                      onUpdate(index, (current) => ({
                        ...current,
                        enabled,
                      }))
                    }
                    aria-label={`Toggle ${deliveryLabel(target)}`}
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      target.id && onTest(target.id, target.events)
                    }
                    disabled={unsaved || !target.id || testingTargetId !== null}
                  >
                    {testingTargetId === target.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <FlaskConical className="h-4 w-4" />
                    )}
                    <I18nText text={'Send test'} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onDelete(index)}
                    aria-label={`Delete ${deliveryLabel(target)}`}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 @xl:grid-cols-[minmax(0,1fr)_180px]">
                  <I18nProps>
                    <Input
                      value={target.name}
                      placeholder="Target name"
                      onChange={(event) =>
                        onUpdate(index, (current) => ({
                          ...current,
                          name: event.target.value,
                        }))
                      }
                    />
                  </I18nProps>
                  <Select
                    value={target.type}
                    onValueChange={(value) =>
                      onUpdate(index, (current) => {
                        const nextType = value as NotificationProviderType;
                        const next = replaceDeliveryProvider(current, nextType);
                        return {
                          ...next,
                          id: current.id,
                          events: current.events,
                        };
                      })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PROVIDER_OPTIONS.map((provider) => (
                        <SelectItem key={provider.value} value={provider.value}>
                          {provider.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <EventFilterEditor
                  events={target.events}
                  onChange={(events) =>
                    onUpdate(index, (current) => ({
                      ...current,
                      events,
                    }))
                  }
                />

                <ProviderFields
                  draft={target}
                  onChange={(next) =>
                    onUpdate(index, (current) => ({
                      ...next,
                      id: current.id,
                      events: current.events,
                    }))
                  }
                />
              </CardContent>
            </Card>
          );
        })}
      </div>
    </>
  );
}
