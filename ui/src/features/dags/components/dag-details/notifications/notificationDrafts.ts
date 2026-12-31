import {
  Bell,
  Mail,
  MessageSquare,
  MessagesSquare,
  Send,
  Terminal,
  Webhook,
} from 'lucide-react';

import {
  components,
  NotificationEventType,
  NotificationProviderType,
  NotificationTargetProviderType,
} from '../../../../../api/v1/schema';
import { getSessionHeaders } from '@/lib/authHeaders';

export type NotificationSettings =
  components['schemas']['DAGNotificationSettings'];
export type NotificationTarget = components['schemas']['NotificationTarget'];
export type NotificationTargetInput =
  components['schemas']['NotificationTargetInput'];
export type NotificationChannel = components['schemas']['NotificationChannel'];
export type NotificationChannelInput =
  components['schemas']['NotificationChannelInput'];
export type NotificationSubscription =
  components['schemas']['NotificationSubscription'];
export type NotificationSubscriptionInput =
  components['schemas']['NotificationSubscriptionInput'];
export type TestResult = components['schemas']['TestDAGNotificationResult'];

export type DeliveryDraft = {
  name: string;
  type: NotificationProviderType;
  enabled: boolean;
  email: {
    from: string;
    to: string;
    cc: string;
    bcc: string;
    subjectPrefix: string;
    subjectTemplate: string;
    bodyTemplate: string;
    attachLogs: boolean;
  };
  webhook: {
    url: string;
    headers: string;
    hmacSecret: string;
    messageTemplate: string;
    bodyTemplate: string;
    urlPreview?: string;
    urlConfigured?: boolean;
    headerPreviews?: Record<string, string>;
    hmacSecretConfigured?: boolean;
    clearHeaders: boolean;
    clearHmacSecret: boolean;
    allowInsecureHttp: boolean;
    allowPrivateNetwork: boolean;
  };
  feishu: components['schemas']['NotificationFeishuTarget'] & {
    webhookUrl: string;
    signingSecret: string;
    clearSigningSecret: boolean;
  };
  slack: {
    webhookUrl: string;
    messageTemplate: string;
    webhookUrlPreview?: string;
    webhookUrlConfigured?: boolean;
  };
  telegram: {
    botToken: string;
    botTokenPreview?: string;
    botTokenConfigured?: boolean;
    chatId: string;
    topicId: string;
    messageTemplate: string;
  };
  teams: {
    webhookUrl: string;
    messageTemplate: string;
    webhookUrlPreview?: string;
    webhookUrlConfigured?: boolean;
  };
  command: {
    command: string;
  };
};

export type DraftTarget = DeliveryDraft & {
  id?: string;
  events: NotificationEventType[];
};

export type DraftChannel = DeliveryDraft & {
  id?: string;
};

export type DraftSubscription = {
  approvalStep?: string;
  id?: string;
  channelId: string;
  enabled: boolean;
  events: NotificationEventType[];
};

export type DraftSettings = {
  enabled: boolean;
  events: NotificationEventType[];
  targets: DraftTarget[];
  subscriptions: DraftSubscription[];
};

export const EVENT_OPTIONS = [
  { value: NotificationEventType.dag_run_failed, label: 'Failed' },
  { value: NotificationEventType.dag_run_aborted, label: 'Aborted' },
  { value: NotificationEventType.dag_run_rejected, label: 'Rejected' },
  { value: NotificationEventType.dag_run_waiting, label: 'Waiting' },
  {
    value: NotificationEventType.dag_run_partially_succeeded,
    label: 'Partially succeeded',
  },
  { value: NotificationEventType.dag_run_succeeded, label: 'Succeeded' },
];

export const PROVIDER_OPTIONS = [
  { value: NotificationProviderType.email, label: 'Email', icon: Mail },
  {
    value: NotificationProviderType.webhook,
    label: 'Generic Webhook',
    icon: Webhook,
  },
  {
    value: NotificationProviderType.slack,
    label: 'Slack',
    icon: MessageSquare,
  },
  { value: NotificationProviderType.telegram, label: 'Telegram', icon: Send },
  {
    value: NotificationProviderType.teams,
    label: 'Microsoft Teams',
    icon: MessagesSquare,
  },
];

export const CHANNEL_PROVIDER_OPTIONS = [
  ...PROVIDER_OPTIONS,
  {
    value: NotificationProviderType.feishu,
    label: 'Feishu',
    icon: MessagesSquare,
  },
  { value: NotificationProviderType.lark, label: 'Lark', icon: MessagesSquare },
  {
    value: NotificationProviderType.command,
    label: 'Local command',
    icon: Terminal,
  },
];

export const DEFAULT_NOTIFICATION_EVENTS = [
  NotificationEventType.dag_run_failed,
  NotificationEventType.dag_run_aborted,
  NotificationEventType.dag_run_rejected,
  NotificationEventType.dag_run_waiting,
];

export const DEFAULT_SUBJECT_TEMPLATE = '{{dag.name}} {{run.status}}';
export const DEFAULT_MESSAGE_TEMPLATE =
  'DAG {{dag.name}} {{run.status}}: {{run.error}}\n{{run.link}}';
export const DEFAULT_EMAIL_BODY_TEMPLATE =
  'DAG: {{dag.name}}\nRun ID: {{run.id}}\nStatus: {{run.status}}\nError: {{run.error}}\n{{run.link}}';
export const WEBHOOK_BODY_TEMPLATE_PLACEHOLDER =
  'Custom JSON body (optional)\n{\n  "text": "{{message}}"\n}';
export const DEFAULT_COMMAND_PLACEHOLDER =
  'notify-send "Dagu Pipeline Alert" "DAG $DAG_NAME has finished with status: $STATUS"';

export function defaultDraft(): DraftSettings {
  return {
    enabled: true,
    events: [...DEFAULT_NOTIFICATION_EVENTS],
    targets: [],
    subscriptions: [],
  };
}

export function defaultDeliveryName(type: NotificationProviderType): string {
  if (type === NotificationProviderType.webhook) {
    return 'Webhook';
  }
  return providerLabel(type);
}

export function isDefaultDeliveryName(
  name: string,
  type: NotificationProviderType
): boolean {
  const trimmed = name.trim();
  return (
    trimmed === '' ||
    trimmed === defaultDeliveryName(type) ||
    trimmed === providerLabel(type)
  );
}

export function blankDelivery(type: NotificationProviderType): DeliveryDraft {
  return {
    name: defaultDeliveryName(type),
    type,
    enabled: true,
    email: {
      from: '',
      to: '',
      cc: '',
      bcc: '',
      subjectPrefix: '',
      subjectTemplate: DEFAULT_SUBJECT_TEMPLATE,
      bodyTemplate: DEFAULT_EMAIL_BODY_TEMPLATE,
      attachLogs: false,
    },
    webhook: {
      url: '',
      headers: '',
      hmacSecret: '',
      messageTemplate: DEFAULT_MESSAGE_TEMPLATE,
      bodyTemplate: '',
      clearHeaders: false,
      clearHmacSecret: false,
      allowInsecureHttp: false,
      allowPrivateNetwork: false,
    },
    feishu: {
      mode: 'app',
      format: 'text',
      recipientType: 'chat_id',
      webhookUrl: '',
      signingSecret: '',
      clearSigningSecret: false,
    },
    slack: {
      webhookUrl: '',
      messageTemplate: DEFAULT_MESSAGE_TEMPLATE,
    },
    telegram: {
      botToken: '',
      chatId: '',
      topicId: '',
      messageTemplate: DEFAULT_MESSAGE_TEMPLATE,
    },
    teams: {
      webhookUrl: '',
      messageTemplate: DEFAULT_MESSAGE_TEMPLATE,
    },
    command: {
      command: '',
    },
  };
}

export function replaceDeliveryProvider(
  current: DeliveryDraft,
  type: NotificationProviderType
): DeliveryDraft {
  const next = blankDelivery(type);
  return {
    ...next,
    name: isDefaultDeliveryName(current.name, current.type)
      ? next.name
      : current.name,
    enabled: current.enabled,
  };
}

export function blankTarget(type: NotificationProviderType): DraftTarget {
  return {
    ...blankDelivery(type),
    events: [],
  };
}

export function blankChannel(type: NotificationProviderType): DraftChannel {
  return blankDelivery(type);
}

export function isSlackIncomingWebhookURL(value: string): boolean {
  try {
    const parsed = new URL(value.trim());
    const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
    return (
      (hostname === 'hooks.slack.com' || hostname === 'hooks.slack-gov.com') &&
      parsed.pathname.startsWith('/services/')
    );
  } catch {
    return false;
  }
}

function joinAddresses(values?: string[]): string {
  return values?.join(', ') || '';
}

function splitList(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function optionalTemplate(value: string): string | undefined {
  return value.trim() ? value : undefined;
}

function parseHeaders(value: string): Record<string, string> | undefined {
  const headers: Record<string, string> = {};
  value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line) => {
      const separator = line.includes(':') ? ':' : '=';
      const [rawKey, ...rest] = line.split(separator);
      const key = (rawKey || '').trim();
      const headerValue = rest.join(separator).trim();
      if (key && headerValue) {
        headers[key] = headerValue;
      }
    });
  return Object.keys(headers).length > 0 ? headers : undefined;
}

function applyEmailDraft(
  draft: DeliveryDraft,
  email?: components['schemas']['NotificationEmailTarget']
) {
  if (!email) return;
  draft.email = {
    from: email.from || '',
    to: joinAddresses(email.to),
    cc: joinAddresses(email.cc),
    bcc: joinAddresses(email.bcc),
    subjectPrefix: email.subjectPrefix || '',
    subjectTemplate: email.subjectTemplate || DEFAULT_SUBJECT_TEMPLATE,
    bodyTemplate: email.bodyTemplate || DEFAULT_EMAIL_BODY_TEMPLATE,
    attachLogs: !!email.attachLogs,
  };
}

function applyWebhookDraft(
  draft: DeliveryDraft,
  webhook?: components['schemas']['NotificationWebhookTarget']
) {
  if (!webhook) return;
  draft.webhook.urlPreview = webhook.urlPreview;
  draft.webhook.urlConfigured = webhook.urlConfigured;
  draft.webhook.headerPreviews = webhook.headers;
  draft.webhook.hmacSecretConfigured = webhook.hmacSecretConfigured;
  draft.webhook.messageTemplate =
    webhook.messageTemplate || DEFAULT_MESSAGE_TEMPLATE;
  draft.webhook.bodyTemplate = webhook.bodyTemplate || '';
  draft.webhook.allowInsecureHttp = !!webhook.allowInsecureHttp;
  draft.webhook.allowPrivateNetwork = !!webhook.allowPrivateNetwork;
}

function applySlackDraft(
  draft: DeliveryDraft,
  slack?: components['schemas']['NotificationSlackTarget']
) {
  if (!slack) return;
  draft.slack.webhookUrlPreview = slack.webhookUrlPreview;
  draft.slack.webhookUrlConfigured = slack.webhookUrlConfigured;
  draft.slack.messageTemplate =
    slack.messageTemplate || DEFAULT_MESSAGE_TEMPLATE;
}

function applyTelegramDraft(
  draft: DeliveryDraft,
  telegram?: components['schemas']['NotificationTelegramTarget']
) {
  if (!telegram) return;
  draft.telegram.botTokenPreview = telegram.botTokenPreview;
  draft.telegram.botTokenConfigured = telegram.botTokenConfigured;
  draft.telegram.chatId = telegram.chatId || '';
  draft.telegram.topicId = telegram.topicId || '';
  draft.telegram.messageTemplate =
    telegram.messageTemplate || DEFAULT_MESSAGE_TEMPLATE;
}

function applyTeamsDraft(
  draft: DeliveryDraft,
  teams?: components['schemas']['NotificationTeamsTarget']
) {
  if (!teams) return;
  draft.teams.webhookUrlPreview = teams.webhookUrlPreview;
  draft.teams.webhookUrlConfigured = teams.webhookUrlConfigured;
  draft.teams.messageTemplate =
    teams.messageTemplate || DEFAULT_MESSAGE_TEMPLATE;
}

function applyCommandDraft(
  draft: DeliveryDraft,
  command?: components['schemas']['NotificationCommandTarget']
) {
  if (!command) return;
  draft.command = { command: command.command || '' };
}

function draftTargetFromAPI(target: NotificationTarget): DraftTarget {
  const draft = blankTarget(target.type as unknown as NotificationProviderType);
  draft.id = target.id;
  draft.name = target.name || '';
  draft.enabled = target.enabled;
  draft.events = target.events || [];
  applyEmailDraft(draft, target.email);
  applyWebhookDraft(draft, target.webhook);
  applySlackDraft(draft, target.slack);
  applyTelegramDraft(draft, target.telegram);
  applyTeamsDraft(draft, target.teams);
  return draft;
}

export function draftChannelFromAPI(
  channel: NotificationChannel
): DraftChannel {
  const draft = blankChannel(channel.type);
  draft.id = channel.id;
  draft.name = channel.name;
  draft.enabled = channel.enabled;
  applyEmailDraft(draft, channel.email);
  applyWebhookDraft(draft, channel.webhook);
  applySlackDraft(draft, channel.slack);
  applyTelegramDraft(draft, channel.telegram);
  applyTeamsDraft(draft, channel.teams);
  applyCommandDraft(draft, channel.command);
  if (channel.feishu) {
    draft.feishu = {
      ...channel.feishu,
      webhookUrl: '',
      signingSecret: '',
      clearSigningSecret: false,
    };
  }
  return draft;
}

function draftSubscriptionFromAPI(
  subscription: NotificationSubscription
): DraftSubscription {
  return {
    ...(subscription.approvalStep?.trim()
      ? { approvalStep: subscription.approvalStep.trim() }
      : {}),
    id: subscription.id,
    channelId: subscription.channelId,
    enabled: subscription.enabled,
    events: subscription.events || [],
  };
}

export function draftFromAPI(settings: NotificationSettings): DraftSettings {
  return {
    enabled: settings.enabled,
    events: settings.events,
    targets: settings.targets.map(draftTargetFromAPI),
    subscriptions: settings.subscriptions.map(draftSubscriptionFromAPI),
  };
}

function deliveryInput(target: DeliveryDraft) {
  const input = {
    name: target.name.trim(),
    type: target.type,
    enabled: target.enabled,
  };
  if (isFeishu(target)) {
    const f = target.feishu;
    const fields =
      f.mode === 'app'
        ? {
            appId: f.appId?.trim(),
            tenantKey: f.tenantKey?.trim(),
            recipientType: f.recipientType,
            recipientId: f.recipientId?.trim(),
          }
        : {
            webhookUrl: f.webhookUrl.trim() || undefined,
            signingSecret: f.signingSecret || undefined,
            clearSigningSecret: f.clearSigningSecret || undefined,
          };
    return {
      ...input,
      feishu: {
        mode: f.mode,
        format: f.format,
        template:
          f.format === 'approval'
            ? undefined
            : optionalTemplate(f.template || ''),
        ...fields,
      },
    };
  }
  if (target.type === NotificationProviderType.email) {
    return {
      ...input,
      email: {
        from: target.email.from.trim() || undefined,
        to: splitList(target.email.to),
        cc: splitList(target.email.cc),
        bcc: splitList(target.email.bcc),
        subjectPrefix: target.email.subjectPrefix.trim() || undefined,
        subjectTemplate: optionalTemplate(target.email.subjectTemplate),
        bodyTemplate: optionalTemplate(target.email.bodyTemplate),
        attachLogs: target.email.attachLogs,
      },
    };
  }
  if (target.type === NotificationProviderType.webhook) {
    return {
      ...input,
      webhook: {
        url: target.webhook.url.trim() || undefined,
        headers: target.webhook.clearHeaders
          ? {}
          : parseHeaders(target.webhook.headers),
        hmacSecret: target.webhook.hmacSecret.trim() || undefined,
        messageTemplate: optionalTemplate(target.webhook.messageTemplate),
        bodyTemplate: optionalTemplate(target.webhook.bodyTemplate),
        clearHeaders: target.webhook.clearHeaders || undefined,
        clearHmacSecret: target.webhook.clearHmacSecret || undefined,
        allowInsecureHttp: target.webhook.allowInsecureHttp || undefined,
        allowPrivateNetwork: target.webhook.allowPrivateNetwork || undefined,
      },
    };
  }
  if (target.type === NotificationProviderType.slack) {
    return {
      ...input,
      slack: {
        webhookUrl: target.slack.webhookUrl.trim() || undefined,
        messageTemplate: optionalTemplate(target.slack.messageTemplate),
      },
    };
  }
  if (target.type === NotificationProviderType.teams) {
    return {
      ...input,
      teams: {
        webhookUrl: target.teams.webhookUrl.trim() || undefined,
        messageTemplate: optionalTemplate(target.teams.messageTemplate),
      },
    };
  }
  if (target.type === NotificationProviderType.command) {
    return {
      ...input,
      command: {
        command: target.command.command.trim(),
      },
    };
  }
  return {
    ...input,
    telegram: {
      botToken: target.telegram.botToken.trim() || undefined,
      chatId: target.telegram.chatId.trim() || undefined,
      topicId: target.telegram.topicId.trim() || undefined,
      messageTemplate: optionalTemplate(target.telegram.messageTemplate),
    },
  };
}

export function channelInput(channel: DraftChannel): NotificationChannelInput {
  return deliveryInput(channel) as NotificationChannelInput;
}

export function targetInput(target: DraftTarget): NotificationTargetInput {
  return {
    id: target.id,
    ...deliveryInput(target),
    type: target.type as unknown as NotificationTargetProviderType,
    events: target.events.length > 0 ? target.events : undefined,
  } as unknown as NotificationTargetInput;
}

export function subscriptionInput(
  subscription: DraftSubscription
): NotificationSubscriptionInput {
  return {
    ...(subscription.approvalStep?.trim()
      ? { approvalStep: subscription.approvalStep.trim() }
      : {}),
    id: subscription.id,
    channelId: subscription.channelId,
    enabled: subscription.enabled,
    events: subscription.events.length > 0 ? subscription.events : undefined,
  };
}

export function authHeaders(): HeadersInit {
  return {
    'Content-Type': 'application/json',
    ...getSessionHeaders(),
  };
}

export async function readError(
  response: Response,
  fallback: string
): Promise<string> {
  try {
    const data = await response.json();
    return data.message || fallback;
  } catch {
    return fallback;
  }
}

export function providerIcon(type?: NotificationProviderType) {
  return (
    CHANNEL_PROVIDER_OPTIONS.find((provider) => provider.value === type)
      ?.icon || Bell
  );
}

export function providerLabel(type?: NotificationProviderType): string {
  return (
    CHANNEL_PROVIDER_OPTIONS.find((provider) => provider.value === type)
      ?.label || 'Channel'
  );
}

export function testEventForTarget(
  draft: DraftSettings,
  events?: NotificationEventType[]
): NotificationEventType {
  return events?.[0] || draft.events[0] || NotificationEventType.dag_run_failed;
}

export function deliveryLabel(target: DeliveryDraft): string {
  return target.name.trim() || providerLabel(target.type);
}

export function isFeishu(channel?: DeliveryDraft): boolean {
  return (
    channel?.type === NotificationProviderType.feishu ||
    channel?.type === NotificationProviderType.lark
  );
}

export function isApprovalChannel(channel?: DeliveryDraft): boolean {
  return isFeishu(channel) && channel?.feishu.format === 'approval';
}

export function botPrefix(type: NotificationProviderType): string {
  return type === NotificationProviderType.lark
    ? 'https://open.larksuite.com/open-apis/bot/v2/hook/'
    : 'https://open.feishu.cn/open-apis/bot/v2/hook/';
}

export const previewTokens: Record<string, string> = {
  workflow: 'Sample workflow',
  run: 'demo-001',
  event: 'dag.run.failed',
  time: '2026-01-01 12:00 UTC',
  url: 'https://dagu.example/runs/demo-001',
};

export function previewTemplate(text: string): string {
  return text.replace(
    /\{(workflow|run|event|time|url)\}/g,
    (_, key: string) => previewTokens[key]!
  );
}

export function feishuError(
  channel?: DeliveryDraft | null
): string | undefined {
  if (!channel || !isFeishu(channel)) return;
  const f = channel.feishu;
  const validID = (value?: string) =>
    /^[A-Za-z0-9_-]{1,128}$/.test(value?.trim() || '');
  if (f.mode === 'app') {
    if (f.recipientType === 'email') {
      const email = f.recipientId?.trim() || '';
      if (
        f.format === 'approval' ||
        email.length > 254 ||
        !/^[^@\s<>]+@[^@\s<>]+$/.test(email)
      )
        return 'Enter a valid work email for read-only notifications.';
    } else {
      const prefix = f.recipientType === 'chat_id' ? 'oc_' : 'ou_';
      if (
        !validID(f.recipientId) ||
        !f.recipientId?.trim().startsWith(prefix) ||
        f.recipientId.trim().length <= 3
      )
        return prefix === 'oc_'
          ? 'Enter a group chat ID starting with oc_.'
          : 'Enter a personal Open ID starting with ou_.';
    }
  } else {
    if (f.format === 'approval')
      return 'Custom bots cannot receive approval actions.';
    const url = f.webhookUrl.trim();
    const prefix = botPrefix(channel.type);
    if (
      (url || !f.webhookConfigured) &&
      (!url.startsWith(prefix) ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(url.slice(prefix.length)))
    )
      return 'Enter an official bot URL for this platform.';
    if (
      new TextEncoder().encode(f.signingSecret).length > 512 ||
      /[\r\n]/.test(f.signingSecret)
    )
      return 'Invalid signing secret.';
  }
  if (
    f.format !== 'approval' &&
    (/[{}]/.test(previewTemplate(f.template || '')) ||
      new TextEncoder().encode(f.template || '').length > 4096)
  )
    return 'Use only the listed variables and up to 4096 bytes.';
}

export function feishuDestination(channel: DraftChannel): string {
  const provider = providerLabel(channel.type);
  const id =
    channel.feishu.mode === 'app' ? channel.feishu.recipientId : undefined;
  return [provider, channel.name, id].filter(Boolean).join(' · ');
}
