import { useProjects } from '@/contexts/ProjectContext';
import { useI18n } from '@/i18n/I18nProvider';
import {
  Check,
  Cloud,
  Pencil,
  Search,
  KeyRound,
  FlaskConical,
  RefreshCw,
  ChevronRight,
  LockKeyhole,
  Save,
  Trash2,
  Undo2,
  ShieldCheck,
  Vault,
  GitBranch,
  Webhook,
  MessageSquare,
  UserCog,
  History,
} from 'lucide-react';
import { CloudToolsRoles } from './CloudToolsRoles';
import { Roles, definitions, validateRoles } from './Roles';
import { RoleGrants, readGrants, validateGrants } from './RoleGrants';
import { OidcPreview } from './OidcPreview';
import * as React from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FieldSelect } from '@/components/ui/field-select';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { getAuthHeaders } from '@/lib/authHeaders';

type OperationKind =
  | 'oidc'
  | 'cloudtools'
  | 'cloudtools_oidc'
  | 'vault_approle'
  | 'custom'
  | 'git'
  | 'roles'
  | 'webhook'
  | 'feishu';

type SettingsItem = {
  kind: string;
  enabled: boolean;
  fields: Record<string, string>;
  configured: string[];
};

type SettingsUser = {
  oidc?: boolean;
  id: string;
  username: string;
  role: string;
  disabled: boolean;
};

type AuditEntry = {
  changes?: string;
  at: string;
  actor: string;
  action: string;
  kind: string;
};

type SettingsData = {
  revision: number;
  items: SettingsItem[];
  users: SettingsUser[];
  audit: AuditEntry[];
};

type FieldDefinition = {
  key: string;
  label: string;
  placeholder?: string;
  help?: string;
  type?: 'text' | 'url';
};

type ProviderDefinition = {
  kind: OperationKind;
  name: string;
  description?: string;
  fields: FieldDefinition[];
  secrets: FieldDefinition[];
  testLabel?: string;
  testHelp?: string;
};

type Draft = {
  enabled: boolean;
  fields: Record<string, string>;
  secrets: Record<string, string>;
};

type AccountRow = { subject: string; userId: string };
type FeishuRouteRow = {
  dag: string;
  step: string;
  project?: string;
  projectId?: string;
  chatId?: string;
};
type ApprovalProject = { id: string; name: string; displayName?: string };
type FeishuBindingRow = { openId: string; userId: string };
type FeishuConnection = { state: string; detail?: string };
type FeishuStatusPayload = {
  platform?: string;
  enabled: boolean;
  configured: boolean;
  bindings: number;
  routes: number;
  connection: FeishuConnection;
  appID?: string;
  tenantKey?: string;
  chatID?: string;
};
type Tab = OperationKind | 'audit';
type Section = Exclude<Tab, 'cloudtools_oidc'>;
const CLOUD_VERSIONS = [
  { id: 'cloudtools', label: 'V1' },
  { id: 'cloudtools_oidc', label: 'V2' },
] as const;
type CloudVersion = (typeof CLOUD_VERSIONS)[number]['id'];
type Action = 'save' | 'test' | 'delete';

const PROVIDERS: [ProviderDefinition, ...ProviderDefinition[]] = [
  {
    kind: 'oidc',
    name: 'Single sign-on (OIDC)',
    fields: [
      { key: 'issuer', label: 'Issuer URL', type: 'url' },
      { key: 'client_id', label: 'Client ID' },
      { key: 'redirect_uri', label: 'Redirect URI', type: 'url' },
    ],
    secrets: [{ key: 'client_secret', label: 'Client secret' }],
    testLabel: 'Test discovery',
  },
  {
    kind: 'cloudtools',
    name: 'CloudTools V1',
    fields: [
      { key: 'url', label: 'Service URL', type: 'url' },
      {
        key: 'account',
        label: 'Test account',
      },
    ],
    secrets: [{ key: 'token', label: 'Token' }],
    testLabel: 'Test connection',
  },
  {
    kind: 'cloudtools_oidc',
    name: 'CloudTools V2',
    fields: [
      {
        key: 'url',
        label: 'Service URL',
        type: 'url',
        placeholder: 'https://cloud.example.org',
      },
    ],
    secrets: [],
  },
  {
    kind: 'vault_approle',
    name: 'Vault AppRole',
    fields: [
      { key: 'url', label: 'Vault URL', type: 'url' },
      { key: 'path', label: 'Test secret path' },
      { key: 'field', label: 'Test secret field' },
    ],
    secrets: [
      { key: 'role_id', label: 'Role ID' },
      { key: 'secret_id', label: 'Secret ID' },
    ],
    testLabel: 'Test connection',
  },
  {
    kind: 'custom',
    name: 'Custom secret',
    description:
      'One shared value. For versioned secrets, use Profiles & Secrets.',
    fields: [{ key: 'name', label: 'Name' }],
    secrets: [{ key: 'value', label: 'Secret value' }],
    testLabel: 'Test provider',
  },
  {
    kind: 'git',
    name: 'Git revision pin',
    fields: [
      {
        key: 'repo',
        label: 'Repository',
      },
      {
        key: 'sha',
        label: 'Commit SHA',
        placeholder: '40 hexadecimal characters',
      },
    ],
    secrets: [],
    testLabel: 'Validate local pin',
    testHelp:
      'A scheduled command publishes the pinned commit. Saving does not publish.',
  },
  {
    kind: 'webhook',
    name: 'Notification webhook',
    fields: [],
    secrets: [
      {
        key: 'url',
        label: 'Webhook URL',
        placeholder: 'https://example.test/hooks/dagu',
      },
    ],
    testLabel: 'Send test notification',
    testHelp: 'Testing sends a real notification.',
  },
  {
    kind: 'feishu',
    name: 'Feishu approvals',
    fields: [
      {
        key: 'app_id',
        label: 'App ID',
      },
      {
        key: 'tenant_key',
        placeholder: 'Detect automatically',
        label: 'Tenant key',
      },
      {
        key: 'chat_id',
        label: 'Default approval chat ID (optional)',
        help: 'Only the default project can use this fallback chat. Explicit notification subscriptions take priority.',
      },
    ],
    secrets: [
      {
        key: 'app_secret',
        label: 'App secret',
        help: 'The tenant is detected when you test or save.',
      },
    ],
    testLabel: 'Test connection',
  },
  {
    kind: 'roles',
    name: 'Role management',
    fields: [],
    secrets: [],
    testLabel: 'Validate roles',
    testHelp:
      'Changes require SSO users to sign in again. Remove assignments before deleting a role.',
  },
];

const TABS: { id: Section; label: string }[] = [
  ...PROVIDERS.flatMap(({ kind, name }) =>
    kind === 'cloudtools_oidc'
      ? []
      : [{ id: kind, label: kind === 'cloudtools' ? 'CloudTools' : name }]
  ),
  { id: 'audit', label: 'Audit' },
];

const tabIcons = {
  oidc: ShieldCheck,
  cloudtools: Cloud,
  vault_approle: Vault,
  custom: KeyRound,
  git: GitBranch,
  webhook: Webhook,
  feishu: MessageSquare,
  roles: UserCog,
  audit: History,
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    isObject(value) &&
    Object.values(value).every((entry) => typeof entry === 'string')
  );
}

function isSettingsItem(value: unknown): value is SettingsItem {
  return (
    isObject(value) &&
    typeof value.kind === 'string' &&
    typeof value.enabled === 'boolean' &&
    isStringRecord(value.fields) &&
    Array.isArray(value.configured) &&
    value.configured.every((key) => typeof key === 'string')
  );
}

function isSettingsUser(value: unknown): value is SettingsUser {
  return (
    isObject(value) &&
    typeof value.id === 'string' &&
    typeof value.username === 'string' &&
    typeof value.role === 'string' &&
    typeof value.disabled === 'boolean'
  );
}

function isAuditEntry(value: unknown): value is AuditEntry {
  return (
    isObject(value) &&
    typeof value.at === 'string' &&
    typeof value.actor === 'string' &&
    typeof value.action === 'string' &&
    typeof value.kind === 'string'
  );
}

function readSettings(payload: unknown): SettingsData {
  if (
    !isObject(payload) ||
    typeof payload.revision !== 'number' ||
    !Number.isFinite(payload.revision) ||
    !Array.isArray(payload.items) ||
    !payload.items.every(isSettingsItem) ||
    !Array.isArray(payload.users) ||
    !payload.users.every(isSettingsUser) ||
    !Array.isArray(payload.audit) ||
    !payload.audit.every(isAuditEntry)
  ) {
    throw new Error('The server returned invalid operations settings.');
  }
  return payload as unknown as SettingsData;
}

function makeDrafts(
  basePath: string,
  items: SettingsItem[] = []
): Record<OperationKind, Draft> {
  const drafts = {} as Record<OperationKind, Draft>;
  for (const provider of PROVIDERS) {
    const item = items.find((candidate) => candidate.kind === provider.kind);
    const fields = { ...(item?.fields ?? {}) };
    for (const field of provider.fields) {
      if (typeof fields[field.key] !== 'string') fields[field.key] = '';
    }
    if (provider.kind === 'oidc') {
      if (typeof fields.accounts !== 'string') fields.accounts = '';
      if (!fields.redirect_uri) {
        fields.redirect_uri = `${window.location.origin}${basePath}/personal-oidc/callback`;
      }
    }
    if (provider.kind === 'feishu') {
      if (typeof fields.allowlist !== 'string') fields.allowlist = '';
      if (typeof fields.bindings !== 'string') fields.bindings = '';
    }
    const secrets: Record<string, string> = {};
    for (const secret of provider.secrets) secrets[secret.key] = '';
    drafts[provider.kind] = {
      enabled: provider.kind === 'roles' || (item?.enabled ?? false),
      fields,
      secrets,
    };
  }
  return drafts;
}

// An app ID edit must never carry the previous app's tenant into discovery.
function tenantForApp(
  appId: string,
  platform: string | undefined,
  saved?: SettingsItem
) {
  if (
    !saved ||
    appId.trim() !== saved.fields.app_id ||
    (platform || 'feishu') !== (saved.fields.platform || 'feishu')
  )
    return '';
  return saved.fields.tenant_key ?? '';
}

function isChanged(draft: Draft, original: Draft) {
  return (
    draft.enabled !== original.enabled ||
    Object.keys({ ...original.fields, ...draft.fields }).some(
      (key) => draft.fields[key] !== original.fields[key]
    ) ||
    Object.values(draft.secrets).some(Boolean)
  );
}

function parseAccounts(value: string): AccountRow[] {
  if (!value.trim()) return [];
  const parsed: unknown = JSON.parse(value);
  // Draft rows may be incomplete or share a subject while the user edits them.
  if (
    Array.isArray(parsed) &&
    parsed.every(
      (row) =>
        isStringRecord(row) &&
        typeof row.subject === 'string' &&
        typeof row.userId === 'string'
    )
  )
    return parsed;
  if (!isStringRecord(parsed)) {
    throw new Error(
      'Accounts must be a JSON object of subject/user ID strings.'
    );
  }
  return Object.entries(parsed).map(([subject, userId]) => ({
    subject,
    userId,
  }));
}

function serializeAccounts(rows: AccountRow[]): string {
  if (rows.length === 0) return '';
  return JSON.stringify(
    Object.fromEntries(rows.map((row) => [row.subject, row.userId]))
  );
}

function parseFeishuRoutes(value: string): FeishuRouteRow[] {
  if (!value.trim()) return [];
  const parsed: unknown = JSON.parse(value);
  if (
    Array.isArray(parsed) &&
    parsed.every(
      (row) =>
        isObject(row) &&
        typeof row.dag === 'string' &&
        typeof row.step === 'string' &&
        ['project', 'projectId', 'chatId'].every(
          (key) => row[key] === undefined || typeof row[key] === 'string'
        )
    )
  ) {
    return parsed.map(({ dag, step, project, projectId, chatId }) => ({
      dag,
      step,
      project,
      projectId,
      chatId,
    }));
  }
  throw new Error('invalid allowlist');
}

function serializeFeishuRoutes(rows: FeishuRouteRow[]): string {
  return rows.length === 0 ? '' : JSON.stringify(rows);
}

function matchesProject(row: FeishuRouteRow, projects: ApprovalProject[]) {
  if (!row.project && !row.projectId) return true;
  return projects.some(
    (project) => project.id === row.projectId && project.name === row.project
  );
}

function useApprovalProjects(basePath: string, active: boolean) {
  const { enabled } = useProjects();
  const [projects, setProjects] = React.useState<ApprovalProject[]>([]);
  const [status, setStatus] = React.useState<'loading' | 'error' | 'ready'>(
    'loading'
  );
  const [refresh, setRefresh] = React.useState(0);
  React.useEffect(() => {
    if (!enabled || !active) {
      setProjects([]);
      setStatus('loading');
      return;
    }
    const controller = new AbortController();
    setStatus('loading');
    setProjects([]);
    void (async () => {
      try {
        const response = await fetch(
          basePath + '/ops-settings/feishu/projects',
          {
            method: 'GET',
            headers: getAuthHeaders(),
            signal: controller.signal,
          }
        );
        if (!response.ok) throw new Error();
        const data: unknown = await response.json();
        if (
          !isObject(data) ||
          !Array.isArray(data.projects) ||
          !data.projects.every(
            (p) =>
              isObject(p) &&
              typeof p.id === 'string' &&
              !!p.id &&
              typeof p.name === 'string' &&
              !!p.name &&
              p.name !== 'default' &&
              (p.displayName === undefined || typeof p.displayName === 'string')
          )
        )
          throw new Error();
        if (controller.signal.aborted) return;
        setProjects(data.projects);
        setStatus('ready');
      } catch {
        if (!controller.signal.aborted) setStatus('error');
      }
    })();
    return () => controller.abort();
  }, [active, basePath, enabled, refresh]);
  return {
    projects: enabled ? projects : [],
    enabled,
    status: enabled ? status : ('ready' as const),
    reload: () => setRefresh((x) => x + 1),
  };
}

function parseFeishuBindings(value: string): FeishuBindingRow[] {
  if (!value.trim()) return [];
  const parsed: unknown = JSON.parse(value);
  // Draft rows may be incomplete or share an open ID while the user edits
  // them, so the editor round-trips an array form.
  if (
    Array.isArray(parsed) &&
    parsed.every(
      (row) =>
        isObject(row) &&
        typeof row.openId === 'string' &&
        typeof row.userId === 'string'
    )
  ) {
    return parsed.map((row) => ({ openId: row.openId, userId: row.userId }));
  }
  if (!isStringRecord(parsed)) throw new Error('invalid bindings');
  return Object.entries(parsed).map(([openId, userId]) => ({
    openId,
    userId,
  }));
}

function serializeFeishuBindings(rows: FeishuBindingRow[]): string {
  return rows.length === 0 ? '' : JSON.stringify(rows);
}

// The server stores the bindings as one JSON object, so duplicate keys can
// never represent two bindings; the request converts rows back to that form.
function feishuBindingMap(rows: FeishuBindingRow[]): string {
  if (rows.length === 0) return '';
  return JSON.stringify(
    Object.fromEntries(rows.map((row) => [row.openId, row.userId]))
  );
}

// Send only the policy fields. Never include draft credentials in a preview.
function previewPolicy(fields: Draft['fields']) {
  try {
    if (validateGrants(fields.grants ?? '')) return null;
    const rows = parseAccounts(fields.accounts ?? '');
    const accounts = Object.fromEntries(rows.map((r) => [r.subject, r.userId]));
    if (
      Object.keys(accounts).length !== rows.length ||
      rows.some((r) => !r.subject.trim() || !r.userId)
    )
      return null;
    return {
      issuer: fields.issuer?.trim() ?? '',
      accounts,
      grants: readGrants(fields.grants ?? ''),
    };
  } catch {
    return null;
  }
}

function validateDraft(
  provider: ProviderDefinition,
  draft: Draft,
  users: SettingsUser[],
  configuredSecrets: string[],
  ts: ReturnType<typeof useI18n>['ts'],
  directory: ReturnType<typeof useApprovalProjects>,
  savedAllowlist: string
): string | null {
  if (provider.kind === 'roles') return validateRoles(draft.fields.definitions);
  if (provider.kind === 'oidc') {
    const grantError = validateGrants(draft.fields.grants ?? '');
    if (grantError) return grantError;
    let rows: AccountRow[];
    try {
      rows = parseAccounts(draft.fields.accounts ?? '');
    } catch {
      return 'Accounts must be a JSON object mapping OIDC subjects to user IDs.';
    }
    if (rows.some((row) => !row.subject.trim())) {
      return 'Enter an OIDC subject for every account mapping.';
    }
    if (rows.some((row) => !row.userId)) {
      return 'Select a Dagu user for every account mapping.';
    }
    if (new Set(rows.map((row) => row.subject)).size !== rows.length) {
      return 'Each OIDC subject can appear only once.';
    }
    if (
      draft.enabled &&
      rows.some((row) => !users.some((user) => user.id === row.userId))
    ) {
      return 'OIDC account mappings must reference existing Dagu users.';
    }
  }
  if (
    provider.kind === 'git' &&
    draft.fields.sha &&
    !/^[0-9a-fA-F]{40}$/.test(draft.fields.sha)
  ) {
    return 'Commit SHA must contain exactly 40 hexadecimal characters.';
  }
  if (provider.kind === 'webhook' && draft.secrets.url) {
    try {
      if (new URL(draft.secrets.url).protocol !== 'https:') {
        return 'Webhook URL must use HTTPS.';
      }
    } catch {
      return 'Webhook URL must be a valid HTTPS URL.';
    }
  }
  if (provider.kind === 'feishu') {
    for (const [key, label] of [
      ['app_id', 'App ID'],
      ['tenant_key', 'tenant key'],
      ['chat_id', 'chat ID'],
    ] as const) {
      const value = draft.fields[key]?.trim() ?? '';
      if (!value && key !== 'app_id') continue;
      if (!value) return ts('Enter the Feishu {label}.', { label: ts(label) });
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(value)) {
        return ts(
          'The Feishu {label} may only use letters, digits, underscores, and hyphens.',
          { label: ts(label) }
        );
      }
    }
    if (
      !draft.secrets.app_secret?.trim() &&
      !configuredSecrets.includes('app_secret')
    ) {
      return 'Enter the Feishu app secret.';
    }
    let routes: FeishuRouteRow[];
    try {
      routes = parseFeishuRoutes(draft.fields.allowlist ?? '');
    } catch {
      return 'Allowed steps must be a JSON array of workflow and step pairs.';
    }
    const unverified = routes.filter(
      (row) => !matchesProject(row, directory.projects)
    );
    if (unverified.length) {
      // Preserve retired routes verbatim across unrelated changes. A new
      // or edited route always needs the active project's exact ID.
      let saved: FeishuRouteRow[] = [];
      try {
        saved = parseFeishuRoutes(savedAllowlist);
      } catch {
        /* No trusted rows. */
      }
      const unchanged = new Set(saved.map((row) => JSON.stringify(row)));
      if (
        directory.status !== 'ready' ||
        unverified.some((row) => !unchanged.has(JSON.stringify(row)))
      )
        return 'Check the project for each approval route before continuing.';
    }
    if (
      routes.some(
        (row) => row.chatId && !/^oc_[A-Za-z0-9_-]{1,125}$/.test(row.chatId)
      )
    )
      return 'Chat IDs must start with oc_ and contain 1–125 letters, digits, underscores or hyphens after it.';
    if (routes.some((row) => !row.dag.trim() || !row.step.trim())) {
      return 'Enter a workflow and a step for every allowed pair.';
    }
    if (routes.some((row) => row.dag.length > 256 || row.step.length > 256)) {
      return 'Workflow and step names must be 256 characters or fewer.';
    }
    if (
      new Set(
        routes.map((row) =>
          JSON.stringify([row.projectId || '', row.dag.trim(), row.step.trim()])
        )
      ).size !== routes.length
    ) {
      return routes.some((row) => row.projectId)
        ? 'choose one approval destination per project, workflow and step'
        : 'Each workflow and step pair can appear only once.';
    }
    let bindings: FeishuBindingRow[];
    try {
      bindings = parseFeishuBindings(draft.fields.bindings ?? '');
    } catch {
      return 'Bindings must be a JSON object mapping Feishu open IDs to Dagu user IDs.';
    }
    if (bindings.some((row) => !/^[A-Za-z0-9_-]{1,128}$/.test(row.openId))) {
      return 'Bind each Feishu open ID using letters, digits, underscores, and hyphens.';
    }
    if (
      bindings.some((row) => !row.userId || row.userId.trim() !== row.userId)
    ) {
      return 'Select a Dagu user for every Feishu binding.';
    }
    if (new Set(bindings.map((row) => row.openId)).size !== bindings.length) {
      return 'Each Feishu open ID can be bound only once.';
    }
    if (new Set(bindings.map((row) => row.userId)).size !== bindings.length) {
      return 'Bind each Dagu user to one Feishu identity only.';
    }
    if (
      bindings.some(
        (row) => !users.some((user) => user.id === row.userId && !user.disabled)
      )
    ) {
      return 'Feishu bindings must reference active Dagu users.';
    }
  }
  return null;
}

function requestItem(provider: ProviderDefinition, draft: Draft) {
  const secrets: Record<string, string> = {};
  for (const secret of provider.secrets) {
    const value = draft.secrets[secret.key] ?? '';
    if (value !== '') secrets[secret.key] = value;
  }
  const fields = { ...draft.fields };
  if (provider.kind === 'oidc') {
    fields.accounts = serializeAccounts(parseAccounts(fields.accounts ?? ''));
  }
  if (provider.kind === 'feishu') {
    fields.allowlist = serializeFeishuRoutes(
      parseFeishuRoutes(fields.allowlist ?? '')
    );
    fields.bindings = feishuBindingMap(
      parseFeishuBindings(fields.bindings ?? '')
    );
  }
  return {
    kind: provider.kind,
    enabled: draft.enabled,
    fields,
    secrets,
  };
}

async function readJSON(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = 'RequestError';
  }
}

function responseError(payload: unknown, fallback: string): string {
  return isObject(payload) &&
    typeof payload.error === 'string' &&
    payload.error.trim()
    ? payload.error
    : fallback;
}

function caughtError(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function UserPicker({
  label,
  value,
  users,
  disabled,
  onValueChange,
}: {
  label: string;
  value: string;
  users: SettingsUser[];
  disabled: boolean;
  onValueChange: (userId: string) => void;
}) {
  const { ts } = useI18n();
  const unavailable = value && !users.some((user) => user.id === value);
  return (
    <FieldSelect
      aria-label={label}
      value={value}
      disabled={disabled}
      onValueChange={onValueChange}
      className="h-8 w-full min-w-0 px-2 text-sm"
      options={[
        { value: '', label: ts('Select a user') },
        ...(unavailable
          ? [
              {
                value,
                label: `${value} (${ts('Unavailable')})`,
                disabled: true,
              },
            ]
          : []),
        ...users.map(({ id, username, disabled }) => ({
          value: id,
          label: `${username} (${id})${disabled ? ' — ' + ts('Disabled') : ''}`,
          disabled,
        })),
      ]}
    />
  );
}

function AccountMappings({
  value,
  users,
  disabled,
  onChange,
}: {
  value: string;
  users: SettingsUser[];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const { ts } = useI18n();
  let rows: AccountRow[] = [];
  let invalid = false;
  try {
    rows = parseAccounts(value);
  } catch {
    invalid = true;
  }

  if (invalid) {
    return (
      <div className="space-y-1.5 md:col-span-2">
        <label htmlFor="oidc-accounts-json" className="text-xs font-medium">
          {ts('Accounts JSON')}
        </label>
        <Input
          id="oidc-accounts-json"
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid="true"
          aria-describedby="oidc-accounts-error"
          className="h-8 px-2 font-mono text-xs"
        />
        <p
          id="oidc-accounts-error"
          role="alert"
          className="text-xs text-destructive"
        >
          {ts(
            'Accounts must be a JSON object mapping subject strings to user ID strings.'
          )}
        </p>
      </div>
    );
  }

  const update = (next: AccountRow[]) => onChange(JSON.stringify(next));
  return (
    <div className="space-y-2 md:col-span-2">
      <div>
        <h4 className="text-xs font-medium">
          {ts('Account mappings (optional)')}
        </h4>
        <p className="text-xs text-muted-foreground">
          {ts(
            'Only for linking an existing local account. When RBAC rules are set, the assigned role must match the local role.'
          )}
        </p>
      </div>
      {rows.map((row, index) => (
        <div
          key={index}
          className="grid gap-2 rounded-md border border-border bg-muted/20 p-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
        >
          <Input
            aria-label={ts('OIDC subject {index}', { index: index + 1 })}
            value={row.subject}
            disabled={disabled}
            onChange={(event) => {
              const next = [...rows];
              next[index] = { ...row, subject: event.target.value };
              update(next);
            }}
            placeholder={ts('OIDC subject (sub)')}
            autoComplete="off"
            className="h-8 px-2"
          />
          <UserPicker
            label={ts('Dagu user {index}', { index: index + 1 })}
            value={row.userId}
            users={users}
            disabled={disabled}
            onValueChange={(userId) => {
              const next = [...rows];
              next[index] = { ...row, userId };
              update(next);
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() =>
              update(rows.filter((_, rowIndex) => rowIndex !== index))
            }
            aria-label={ts('Remove mapping {index}', { index: index + 1 })}
          >
            {ts('Remove')}
          </Button>
        </div>
      ))}
      {rows.length === 0 && (
        <p className="text-xs text-muted-foreground">
          {ts('No account mappings.')}
        </p>
      )}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled}
        onClick={() => update([...rows, { subject: '', userId: '' }])}
      >
        {ts('Add mapping')}
      </Button>
    </div>
  );
}

function FeishuRoutes({
  directory,
  value,
  disabled,
  onChange,
}: {
  directory: ReturnType<typeof useApprovalProjects>;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const { ts } = useI18n();
  let rows: FeishuRouteRow[] = [];
  let invalid = false;
  try {
    rows = parseFeishuRoutes(value);
  } catch {
    invalid = true;
  }

  if (invalid) {
    return (
      <div className="space-y-1.5 md:col-span-2">
        <label htmlFor="feishu-allowlist-json" className="text-xs font-medium">
          {ts('Allowed steps JSON')}
        </label>
        <Input
          id="feishu-allowlist-json"
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid="true"
          aria-describedby="feishu-allowlist-error"
          className="h-8 px-2 font-mono text-xs"
        />
        <p
          id="feishu-allowlist-error"
          role="alert"
          className="text-xs text-destructive"
        >
          {ts('Allowed steps must be a JSON array of workflow and step pairs.')}
        </p>
      </div>
    );
  }

  const update = (next: FeishuRouteRow[]) =>
    onChange(serializeFeishuRoutes(next));
  const replace = (index: number, next: FeishuRouteRow) =>
    update(rows.map((row, i) => (i === index ? next : row)));
  return (
    <div className="min-w-0 space-y-2 sm:col-span-2">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="flex-1 text-xs font-medium">
          {ts('Allowed steps (optional)')}
        </h4>
        {directory.enabled && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={disabled || directory.status === 'loading'}
            onClick={directory.reload}
          >
            {ts(
              directory.status === 'loading' ? 'Loading…' : 'Refresh projects'
            )}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {ts(
          'Only listed steps can receive approval cards. For non-default projects, leave the chat ID blank to use project subscriptions only.'
        )}
      </p>
      {directory.status === 'error' && (
        <p className="text-xs text-destructive" role="alert">
          {ts(
            'Cannot load approval projects. Refresh the list to verify the saved IDs.'
          )}
        </p>
      )}
      {rows.map((row, index) => {
        const valid = matchesProject(row, directory.projects);
        const number = { index: index + 1 };
        return (
          <div
            key={index}
            className="grid min-w-0 gap-2 rounded-md border bg-muted/20 p-2 sm:grid-cols-2"
          >
            <label className="grid min-w-0 gap-1 text-xs">
              {ts('Approval project')}
              <FieldSelect
                aria-label={ts('Allowed project {index}', number)}
                value={valid ? (row.projectId ?? '') : ':unverified:'}
                aria-invalid={!valid && directory.status !== 'loading'}
                disabled={disabled || directory.status !== 'ready'}
                className="h-8 w-full min-w-0 px-2 text-xs"
                onValueChange={(id) => {
                  const target = directory.projects.find((p) => p.id === id);
                  if (id && !target) return;
                  // Never move an existing chat destination across project boundaries.
                  replace(index, {
                    dag: row.dag,
                    step: row.step,
                    project: target?.name,
                    projectId: target?.id,
                  });
                }}
                options={[
                  ...(valid
                    ? []
                    : [
                        {
                          value: ':unverified:',
                          label: `${row.project || '—'} · ${row.projectId || '—'}`,
                          disabled: true,
                        },
                      ]),
                  { value: '', label: ts('Default project') },
                  ...directory.projects.map((p) => ({
                    value: p.id,
                    label: [
                      p.displayName !== p.name && p.displayName,
                      p.name,
                      p.id,
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  })),
                ]}
              />
            </label>
            <label className="grid min-w-0 gap-1 text-xs">
              {ts('Route chat ID (optional)')}
              <Input
                aria-label={ts('Approval chat ID {index}', number)}
                value={row.chatId ?? ''}
                disabled={disabled}
                onChange={(event) =>
                  replace(index, {
                    ...row,
                    chatId: event.target.value || undefined,
                  })
                }
                placeholder="oc_…"
                autoComplete="off"
                spellCheck={false}
                className="h-8 px-2 font-mono text-xs"
              />
            </label>
            {!valid && directory.status === 'ready' && (
              <p
                role="alert"
                className="text-xs text-destructive sm:col-span-2"
              >
                {ts(
                  'This project ID is no longer available. Select a project again or remove the route. Changing projects clears the chat ID.'
                )}
              </p>
            )}
            <Input
              aria-label={ts('Allowed workflow {index}', number)}
              value={row.dag}
              disabled={disabled}
              onChange={(event) =>
                replace(index, { ...row, dag: event.target.value })
              }
              placeholder={ts('Workflow name')}
              autoComplete="off"
              className="h-8 px-2 text-xs"
            />
            <Input
              aria-label={ts('Allowed step {index}', number)}
              value={row.step}
              disabled={disabled}
              onChange={(event) =>
                replace(index, { ...row, step: event.target.value })
              }
              placeholder={ts('Step name')}
              autoComplete="off"
              className="h-8 px-2 text-xs"
            />
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="justify-self-end sm:col-span-2"
              disabled={disabled}
              onClick={() =>
                update(rows.filter((_, rowIndex) => rowIndex !== index))
              }
              aria-label={ts('Remove allowed step {index}', number)}
            >
              {ts('Remove')}
            </Button>
          </div>
        );
      })}
      {rows.length === 0 && (
        <p className="text-xs text-muted-foreground">
          {ts('No allowed steps.')}
        </p>
      )}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled}
        onClick={() => update([...rows, { dag: '', step: '' }])}
      >
        {ts('Add allowed step')}
      </Button>
    </div>
  );
}

function FeishuBindings({
  value,
  users,
  disabled,
  onChange,
}: {
  value: string;
  users: SettingsUser[];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const { ts } = useI18n();
  let rows: FeishuBindingRow[] = [];
  let invalid = false;
  try {
    rows = parseFeishuBindings(value);
  } catch {
    invalid = true;
  }

  if (invalid) {
    return (
      <div className="space-y-1.5 md:col-span-2">
        <label htmlFor="feishu-bindings-json" className="text-xs font-medium">
          {ts('Bindings JSON')}
        </label>
        <Input
          id="feishu-bindings-json"
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid="true"
          aria-describedby="feishu-bindings-error"
          className="h-8 px-2 font-mono text-xs"
        />
        <p
          id="feishu-bindings-error"
          role="alert"
          className="text-xs text-destructive"
        >
          {ts(
            'Bindings must be a JSON object mapping Feishu open IDs to Dagu user IDs.'
          )}
        </p>
      </div>
    );
  }

  const update = (next: FeishuBindingRow[]) =>
    onChange(serializeFeishuBindings(next));
  return (
    <div className="space-y-2 md:col-span-2">
      <div>
        <h4 className="text-xs font-medium">
          {ts('Approver bindings (optional)')}
        </h4>
        <p className="text-xs text-muted-foreground">
          {ts(
            'Bind a Feishu open ID to an immutable Dagu user ID. Identity is never inferred from a name, an e-mail address, or chat membership.'
          )}
        </p>
      </div>
      {rows.map((row, index) => (
        <div
          key={index}
          className="grid gap-2 rounded-md border border-border bg-muted/20 p-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
        >
          <Input
            aria-label={ts('Feishu open ID {index}', { index: index + 1 })}
            value={row.openId}
            disabled={disabled}
            onChange={(event) => {
              const next = [...rows];
              next[index] = { ...row, openId: event.target.value };
              update(next);
            }}
            placeholder={ts('Feishu open_id')}
            autoComplete="off"
            className="h-8 px-2"
          />
          <UserPicker
            label={ts('Bound Dagu user {index}', { index: index + 1 })}
            value={row.userId}
            users={users}
            disabled={disabled}
            onValueChange={(userId) => {
              const next = [...rows];
              next[index] = { ...row, userId };
              update(next);
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() =>
              update(rows.filter((_, rowIndex) => rowIndex !== index))
            }
            aria-label={ts('Remove binding {index}', { index: index + 1 })}
          >
            {ts('Remove')}
          </Button>
        </div>
      ))}
      {rows.length === 0 && (
        <p className="text-xs text-muted-foreground">
          {ts('No approver bindings.')}
        </p>
      )}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled}
        onClick={() => update([...rows, { openId: '', userId: '' }])}
      >
        {ts('Add binding')}
      </Button>
    </div>
  );
}

function FeishuConnectionPanel({
  status,
  error,
  disabled,
  onReload,
}: {
  status: FeishuStatusPayload | null;
  error: string | null;
  disabled: boolean;
  onReload: () => void;
}): React.ReactElement {
  const { ts } = useI18n();
  const state = status?.connection.state ?? '';
  const otherStates = new Map([
    ['stopped', 'Stopped'],
    ['off', 'Off'],
    ['connecting', 'Connecting…'],
    ['reconnecting', 'Reconnecting…'],
  ]);
  const badge = state
    ? state === 'connected'
      ? { label: ts('Connected'), variant: 'success' as const }
      : state === 'unavailable'
        ? { label: ts('Unavailable'), variant: 'warning' as const }
        : state === 'disabled'
          ? { label: ts('Disabled'), variant: 'default' as const }
          : {
              label: ts(otherStates.get(state) ?? state),
              variant: 'outline' as const,
            }
    : null;
  return (
    <div
      className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
      aria-live="polite"
    >
      {badge && <Badge variant={badge.variant}>{badge.label}</Badge>}
      {status?.platform === 'lark' && <span>Lark</span>}
      {error && (
        <span role="alert" className="text-destructive">
          {error}
        </span>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        title={ts('Refresh status')}
        aria-label={ts('Refresh status')}
        disabled={disabled}
        onClick={onReload}
      >
        <RefreshCw aria-hidden className="size-3.5" />
      </Button>
    </div>
  );
}

function FieldEditor({
  id,
  definition,
  value,
  disabled,
  onChange,
}: {
  id: string;
  definition: FieldDefinition;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const { ts } = useI18n();
  const helpId = `${id}-help`;
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="text-xs font-medium text-foreground">
        {ts(definition.label)}
      </label>
      <Input
        id={id}
        type={definition.type ?? 'text'}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        placeholder={definition.placeholder && ts(definition.placeholder)}
        aria-describedby={definition.help ? helpId : undefined}
        autoComplete="off"
        spellCheck={false}
        className="h-8 bg-background px-2.5 text-xs"
      />
      {definition.help && (
        <p id={helpId} className="text-xs text-muted-foreground">
          {ts(definition.help)}
        </p>
      )}
    </div>
  );
}

function SnapshotFilter({
  label,
  query,
  setQuery,
  count,
  total,
}: {
  label: string;
  query: string;
  setQuery: (query: string) => void;
  count: number;
  total: number;
}) {
  const { ts } = useI18n();
  return (
    <div className="flex min-w-0 items-center gap-2">
      <div className="relative min-w-0 flex-1">
        <Search
          aria-hidden
          className="pointer-events-none absolute left-2.5 top-2 size-4 text-muted-foreground"
        />
        <Input
          type="search"
          className="h-8 pl-8 text-xs"
          placeholder={label}
          aria-label={label}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <span
        role="status"
        className="text-xs text-muted-foreground tabular-nums"
      >
        {count ? count + ' / ' + total : ts('No matches')}
      </span>
    </div>
  );
}

function AuditView({ audit }: { audit: AuditEntry[] }) {
  const { ts, t } = useI18n();
  const [query, setQuery] = React.useState('');
  const term = query.trim().toLowerCase();
  const visible = audit.filter((entry) =>
    [entry.actor, entry.action, entry.kind, entry.at].some((v) =>
      v.toLowerCase().includes(term)
    )
  );
  if (audit.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">{ts('No audit entries.')}</p>
    );
  }
  return (
    <>
      <SnapshotFilter
        label={ts('Filter by actor, action or setting')}
        query={query}
        setQuery={setQuery}
        count={visible.length}
        total={audit.length}
      />
      <Table className="text-xs [overflow-wrap:anywhere] max-sm:[&_tbody_tr]:grid max-sm:[&_tbody_tr]:grid-cols-2 max-sm:[&_td]:py-1">
        <TableHeader className="max-sm:sr-only">
          <TableRow>
            <TableHead>{ts('Time')}</TableHead>
            <TableHead>{ts('Actor')}</TableHead>
            <TableHead>{ts('Action')}</TableHead>
            <TableHead>{ts('Kind')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {visible.map((entry, index) => (
            <TableRow key={`${entry.at}-${entry.actor}-${index}`}>
              <TableCell>
                <time dateTime={entry.at}>{entry.at}</time>
              </TableCell>
              <TableCell>{entry.actor}</TableCell>
              <TableCell>{entry.action}</TableCell>
              <TableCell>
                {entry.kind || '—'}
                {entry.changes && (
                  <details>
                    <summary className="cursor-pointer text-primary">
                      {t('calendar.diff')}
                    </summary>
                    <pre className="max-h-64 max-w-md overflow-auto whitespace-pre-wrap text-xs">
                      {entry.changes}
                    </pre>
                  </details>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}

/** Administrative forms for the server-managed operations settings snapshot. */
export default function OperationsSettings({
  basePath,
  initialTab = 'oidc',
  onDirtyChange,
}: {
  basePath: string;
  initialTab?: Tab;
  onDirtyChange?: (dirty: boolean) => void;
}): React.ReactElement {
  const { ts } = useI18n();
  const instanceId = React.useId();
  const [data, setData] = React.useState<SettingsData | null>(null);
  const [drafts, setDrafts] = React.useState<Record<OperationKind, Draft>>(() =>
    makeDrafts(basePath)
  );
  const [section, setSection] = React.useState<Section>(
    initialTab === 'cloudtools_oidc' ? 'cloudtools' : initialTab
  );
  const [version, setVersion] = React.useState<CloudVersion | null>(
    initialTab === 'cloudtools_oidc' || initialTab === 'cloudtools'
      ? initialTab
      : null
  );
  const selected =
    section === 'cloudtools' ? (version ?? 'cloudtools_oidc') : section;
  const [busy, setBusy] = React.useState<Action | 'load' | null>('load');
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [announcement, setAnnouncement] = React.useState('');
  const feedbackAnchor = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (error || notice)
      feedbackAnchor.current?.scrollIntoView?.({ block: 'nearest' });
  }, [error, notice]);
  const [stale, setStale] = React.useState(false);
  const [loadFailed, setLoadFailed] = React.useState(false);
  const [advanced, setAdvanced] = React.useState(false);
  const [feishuStatus, setFeishuStatus] =
    React.useState<FeishuStatusPayload | null>(null);
  const [feishuStatusError, setFeishuStatusError] = React.useState<
    string | null
  >(null);
  const [feishuStatusBusy, setFeishuStatusBusy] = React.useState(false);

  const acceptSettings = React.useCallback(
    (payload: unknown, applied?: OperationKind) => {
      const next = readSettings(payload);
      setData(next);
      // Keep the current version across saves and visits to other sections.
      setVersion(
        (current) =>
          current ??
          (next.items.some((item) => item.kind === 'cloudtools') &&
          !next.items.some((item) => item.kind === 'cloudtools_oidc')
            ? 'cloudtools'
            : 'cloudtools_oidc')
      );
      // A write updates exactly one provider. Rebuild its write-only inputs
      // and retain unrelated drafts in memory until an explicit reload.
      const fresh = makeDrafts(basePath, next.items);
      setDrafts((current) =>
        applied ? { ...current, [applied]: fresh[applied] } : fresh
      );
      setStale(false);
      setLoadFailed(false);
    },
    [basePath]
  );

  const loadSettings = React.useCallback(async () => {
    setBusy('load');
    setError(null);
    setNotice(null);
    setStale(false);
    setLoadFailed(false);
    try {
      const response = await fetch(`${basePath}/ops-settings`, {
        method: 'GET',
        headers: getAuthHeaders(),
      });
      const payload = await readJSON(response);
      if (!response.ok) {
        throw new RequestError(
          responseError(payload, 'Could not load operations settings.'),
          response.status
        );
      }
      acceptSettings(payload);
    } catch (cause) {
      setLoadFailed(true);
      setError(caughtError(cause, 'Could not load operations settings.'));
    } finally {
      setBusy(null);
    }
  }, [acceptSettings, basePath]);

  React.useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const loadFeishuStatus = React.useCallback(async () => {
    setFeishuStatusBusy(true);
    setFeishuStatusError(null);
    try {
      const response = await fetch(`${basePath}/ops-settings/feishu/status`, {
        method: 'GET',
        headers: getAuthHeaders(),
      });
      const payload = await readJSON(response);
      if (!response.ok) {
        throw new RequestError(
          responseError(
            payload,
            'Could not load the Feishu connection status.'
          ),
          response.status
        );
      }
      if (
        !isObject(payload) ||
        typeof payload.enabled !== 'boolean' ||
        typeof payload.configured !== 'boolean' ||
        typeof payload.bindings !== 'number' ||
        typeof payload.routes !== 'number' ||
        !isObject(payload.connection) ||
        typeof payload.connection.state !== 'string'
      ) {
        throw new Error('The server returned an invalid Feishu status.');
      }
      setFeishuStatus(payload as unknown as FeishuStatusPayload);
    } catch (cause) {
      setFeishuStatus(null);
      setFeishuStatusError(
        caughtError(cause, 'Could not load the Feishu connection status.')
      );
    } finally {
      setFeishuStatusBusy(false);
    }
  }, [basePath]);

  // The status is fetched once when the tab is opened and again whenever a
  // fresh settings snapshot arrives; the panel never polls on its own.
  React.useEffect(() => {
    if (selected !== 'feishu' || !data) return;
    void loadFeishuStatus();
  }, [selected, data, loadFeishuStatus]);

  const directory = useApprovalProjects(
    basePath,
    selected === 'feishu' && !!data
  );
  const provider =
    PROVIDERS.find((candidate) => candidate.kind === selected) ?? PROVIDERS[0];
  const kind = provider.kind;
  const draft = drafts[kind];
  const savedItem = data?.items.find((item) => item.kind === kind);
  const original = React.useMemo(
    () => makeDrafts(basePath, data?.items),
    [basePath, data]
  );
  const dirty = new Set<Tab>(
    PROVIDERS.filter(({ kind }) => isChanged(drafts[kind], original[kind])).map(
      ({ kind }) => kind
    )
  );
  const hasDrafts = dirty.size > 0;
  React.useEffect(() => {
    onDirtyChange?.(hasDrafts);
    return () => onDirtyChange?.(false);
  }, [hasDrafts, onDirtyChange]);
  const changed = dirty.has(kind);
  // The server binds stored credentials to their original destination.
  const destinationChanged =
    savedItem &&
    ['url', 'name', 'issuer', 'client_id'].some(
      (key) =>
        (draft.fields[key]?.trim() ?? '') !== (savedItem.fields[key] ?? '')
    );
  const appChanged =
    kind === 'feishu' &&
    savedItem &&
    ((draft.fields.platform || 'feishu') !==
      (savedItem.fields.platform || 'feishu') ||
      ['app_id', 'tenant_key'].some(
        (key) => draft.fields[key]?.trim() !== savedItem.fields[key]
      ));
  const custom = definitions(
    data?.items.find((item) => item.kind === 'roles')?.fields.definitions
  );
  const assigned = new Set<string>(
    (
      JSON.parse(
        data?.items.find((item) => item.kind === 'oidc')?.fields.grants || '[]'
      ) as { role: string }[]
    ).map((g) => g.role)
  );
  const disabled = busy !== null || data === null || stale || loadFailed;

  const editDraft = (update: (current: Draft) => Draft) => {
    setDrafts((current) => ({
      ...current,
      [kind]: update(current[kind]),
    }));
    setError(null);
    setNotice(null);
  };

  // Keep echoed credentials out of feedback, including error responses.
  function feedback(message: string, fallback: string) {
    if (
      Object.values(draft.secrets).some(
        (value) => value && message.includes(value)
      )
    )
      return ts(fallback);
    const field = [...provider.fields, ...provider.secrets].find(
      ({ key }) =>
        message === 'missing field: ' + key ||
        message === 'missing secret: ' + key
    );
    return field
      ? ts('Enter a value for {field}.', { field: ts(field.label) })
      : ts(message);
  }
  const runAction = async (action: Action) => {
    if (!data || disabled) return;
    if (action !== 'delete') {
      const validationError = validateDraft(
        provider,
        draft,
        data.users,
        appChanged ? [] : (savedItem?.configured ?? []),
        ts,
        directory,
        savedItem?.fields.allowlist ?? ''
      );
      if (validationError) {
        if (kind === 'feishu') setAdvanced(true);
        setError(validationError);
        setNotice(null);
        return;
      }
    }

    setAnnouncement('');
    setBusy(action);
    setError(null);
    setNotice(null);
    try {
      const isTest = action === 'test';
      const body =
        action === 'delete'
          ? { revision: data.revision, kind }
          : { revision: data.revision, item: requestItem(provider, draft) };
      const response = await fetch(
        `${basePath}/ops-settings${isTest ? '/test' : ''}`,
        {
          method:
            action === 'save' ? 'PUT' : action === 'delete' ? 'DELETE' : 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify(body),
        }
      );
      const payload = await readJSON(response);
      if (!response.ok) {
        if (
          kind === 'feishu' &&
          responseError(payload, '').includes('Advanced settings')
        )
          setAdvanced(true);
        throw new RequestError(
          responseError(
            payload,
            action === 'save'
              ? 'Could not save operations settings.'
              : action === 'delete'
                ? 'Could not delete this configuration.'
                : 'The test failed.'
          ),
          response.status
        );
      }
      if (isTest) {
        setNotice(
          isObject(payload) && typeof payload.message === 'string'
            ? feedback(payload.message, 'Test completed.')
            : ts('Test completed.')
        );
        if (kind === 'feishu') void loadFeishuStatus();
      } else {
        acceptSettings(payload, kind);
        if (action === 'save') {
          setAnnouncement(
            ts('{provider} saved.', { provider: ts(provider.name) })
          );
        } else {
          setNotice(
            ts('{provider} configuration deleted.', {
              provider: ts(provider.name),
            })
          );
        }
      }
    } catch (cause) {
      if (cause instanceof RequestError && cause.status === 409) setStale(true);
      setError(
        feedback(
          caughtError(cause, 'The operation failed.'),
          'The operation failed.'
        )
      );
    } finally {
      setBusy(null);
    }
  };

  const selectTab = (tab: Section) => {
    setSection(tab);
    if (!loadFailed && !stale) setError(null);
    setNotice(null);
  };

  const selectVersion = (id: CloudVersion) => {
    setVersion(id);
    selectTab('cloudtools');
  };

  function handleTabKey<T extends string>(
    event: React.KeyboardEvent,
    index: number,
    tabs: readonly { id: T }[],
    prefix: 'version' | 'tab',
    select: (id: T) => void
  ) {
    let next: number;
    if (
      event.key === 'ArrowRight' ||
      (prefix === 'tab' && event.key === 'ArrowDown')
    )
      next = (index + 1) % tabs.length;
    else if (
      event.key === 'ArrowLeft' ||
      (prefix === 'tab' && event.key === 'ArrowUp')
    )
      next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    const target = tabs[next];
    if (!target) return;
    select(target.id);
    document.getElementById(`${instanceId}-${prefix}-${target.id}`)?.focus();
  }

  return (
    <section
      className="mx-auto w-full max-w-6xl space-y-3"
      aria-labelledby={`${instanceId}-title`}
    >
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={`${instanceId}-title`} className="text-base font-semibold">
            {ts('Operations')}
          </h2>
          {data && (
            <>
              <Badge variant="outline">
                {ts('Revision {revision}', { revision: data.revision })}
              </Badge>
              {dirty.size > 0 && (
                <span
                  data-testid="ops-dirty-count"
                  className="inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-1 text-xs font-medium"
                >
                  <Pencil className="size-3" aria-hidden />
                  {ts('Unsaved changes')} · {dirty.size}
                </span>
              )}
            </>
          )}
        </div>
      </header>

      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>
      <div ref={feedbackAnchor} className="space-y-2 empty:hidden">
        {error && (
          <Alert variant="destructive" className="p-3">
            <AlertTitle>
              {ts(
                stale ? 'Settings changed on the server' : 'Operation failed'
              )}
            </AlertTitle>
            <AlertDescription className="flex flex-wrap items-center gap-2 text-xs">
              <span className="min-w-0 flex-1 break-words">{ts(error)}</span>
              {loadFailed && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => void loadSettings()}
                >
                  {ts('Reload')}
                </Button>
              )}
            </AlertDescription>
          </Alert>
        )}

        {stale && (
          <Alert variant="warning" className="p-3">
            <AlertDescription className="flex flex-wrap items-center gap-2 text-xs">
              <span className="min-w-0 flex-1">
                {ts(
                  'Your revision is stale and the change was not applied. Reload the latest settings; this discards unsaved form drafts, including entered secrets.'
                )}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={busy !== null}
                onClick={() => void loadSettings()}
              >
                {ts('Reload settings')}
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {(busy || notice) && (
          <p
            role="status"
            className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm [overflow-wrap:anywhere]"
            aria-live="polite"
          >
            {notice && <Check aria-hidden className="size-4 shrink-0" />}
            {busy === 'load'
              ? ts('Loading settings…')
              : busy === 'save'
                ? ts('Saving settings…')
                : busy === 'test'
                  ? ts('Running test…')
                  : busy === 'delete'
                    ? ts('Deleting configuration…')
                    : notice}
          </p>
        )}
      </div>
      <div className="grid min-w-0 items-start gap-3 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <div
          role="tablist"
          aria-label={ts('Operations settings')}
          className="grid min-w-0 grid-cols-2 gap-0.5 rounded-lg border bg-card p-1 sm:grid-cols-3 lg:grid-cols-1"
        >
          {TABS.map((tab, index) => {
            const Icon = tabIcons[tab.id];
            const pending =
              dirty.has(tab.id) ||
              (tab.id === 'cloudtools' && dirty.has('cloudtools_oidc'));
            const status = pending ? ts('Unsaved changes') : undefined;
            return (
              <button
                key={tab.id}
                id={`${instanceId}-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={section === tab.id}
                aria-description={status}
                title={status}
                aria-controls={`${instanceId}-panel-${tab.id}`}
                tabIndex={section === tab.id ? 0 : -1}
                disabled={busy !== null}
                onClick={() => selectTab(tab.id)}
                onKeyDown={(event) =>
                  handleTabKey(event, index, TABS, 'tab', selectTab)
                }
                className="flex min-h-9 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs font-medium text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-selected:bg-muted aria-selected:text-foreground aria-selected:font-semibold lg:px-2.5 lg:text-[13px]"
              >
                <Icon aria-hidden className="size-4 shrink-0" />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {ts(tab.label)}
                </span>
                {status && (
                  <Pencil aria-hidden className="ml-auto size-3.5 shrink-0" />
                )}
              </button>
            );
          })}
        </div>

        {section !== 'audit' && (
          <div
            key={section}
            id={`${instanceId}-panel-${section}`}
            role="tabpanel"
            aria-labelledby={`${instanceId}-tab-${section}`}
            className="min-w-0 rounded-lg border bg-card p-3 sm:p-4"
          >
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void runAction('save');
              }}
              noValidate
              autoComplete="off"
              className="space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3">
                <div className="min-w-0 flex-1 basis-60 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold">
                      {section === 'cloudtools'
                        ? 'CloudTools'
                        : ts(provider.name)}
                    </h3>
                    {kind === 'feishu' && (
                      <FeishuConnectionPanel
                        status={feishuStatus}
                        error={feishuStatusError}
                        disabled={busy !== null || feishuStatusBusy}
                        onReload={() => void loadFeishuStatus()}
                      />
                    )}

                    {section === 'cloudtools' && (
                      <div
                        role="tablist"
                        aria-label="CloudTools"
                        className="inline-flex rounded-md bg-muted p-0.5"
                      >
                        {CLOUD_VERSIONS.map(({ id, label }, index) => (
                          <button
                            key={id}
                            type="button"
                            role="tab"
                            id={`${instanceId}-version-${id}`}
                            aria-selected={selected === id}
                            aria-controls={`${instanceId}-version-panel`}
                            aria-description={
                              dirty.has(id) ? ts('Unsaved changes') : undefined
                            }
                            tabIndex={selected === id ? 0 : -1}
                            disabled={busy !== null}
                            className="inline-flex h-7 items-center gap-1.5 rounded px-3 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 aria-selected:bg-card aria-selected:text-foreground aria-selected:shadow-sm"
                            onClick={() => selectVersion(id)}
                            onKeyDown={(event) =>
                              handleTabKey(
                                event,
                                index,
                                CLOUD_VERSIONS,
                                'version',
                                selectVersion
                              )
                            }
                          >
                            {label}
                            {dirty.has(id) && (
                              <Pencil aria-hidden className="size-3" />
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {provider.description && (
                    <p className="text-xs text-muted-foreground">
                      {ts(provider.description)}
                    </p>
                  )}
                </div>
                {kind !== 'roles' && (
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor={`${instanceId}-${kind}-enabled`}
                      className="text-xs font-medium"
                    >
                      {ts('Enable')}
                    </label>
                    <Switch
                      id={`${instanceId}-${kind}-enabled`}
                      checked={draft.enabled}
                      disabled={disabled}
                      onCheckedChange={(enabled) =>
                        editDraft((current) => ({ ...current, enabled }))
                      }
                    />
                  </div>
                )}
              </div>

              <div
                key={kind}
                className="space-y-3"
                {...(section === 'cloudtools' && {
                  role: 'tabpanel',
                  id: `${instanceId}-version-panel`,
                  'aria-labelledby': `${instanceId}-version-${kind}`,
                })}
              >
                <fieldset
                  disabled={disabled}
                  className={
                    kind === 'cloudtools_oidc' || kind === 'feishu'
                      ? 'grid min-w-0 gap-3'
                      : 'grid min-w-0 gap-3 sm:grid-cols-2'
                  }
                >
                  {kind === 'roles' && (
                    <Roles
                      used={assigned}
                      value={draft.fields.definitions}
                      onChange={(definitions) =>
                        editDraft((current) => ({
                          ...current,
                          fields: { definitions },
                        }))
                      }
                    />
                  )}
                  {provider.fields
                    .filter((f) => kind !== 'feishu' || f.key === 'app_id')
                    .map((field) => (
                      <FieldEditor
                        key={field.key}
                        id={`${instanceId}-${kind}-${field.key}`}
                        definition={field}
                        value={draft.fields[field.key] ?? ''}
                        disabled={disabled}
                        onChange={(value) =>
                          editDraft((current) => ({
                            ...current,
                            fields: {
                              ...current.fields,
                              [field.key]: value,
                              ...(kind === 'feishu'
                                ? {
                                    tenant_key: tenantForApp(
                                      value,
                                      current.fields.platform,
                                      savedItem
                                    ),
                                  }
                                : {}),
                            },
                          }))
                        }
                      />
                    ))}
                </fieldset>
                {kind === 'cloudtools_oidc' && data && (
                  <CloudToolsRoles
                    basePath={basePath}
                    revision={data.revision}
                    url={draft.fields.url ?? ''}
                    enabled={draft.enabled}
                    autoLoad={
                      !!savedItem?.enabled &&
                      savedItem.fields.url === draft.fields.url
                    }
                    disabled={disabled}
                    onStale={() => setStale(true)}
                  />
                )}
                {provider.secrets.length > 0 && (
                  <fieldset
                    disabled={disabled}
                    className="grid min-w-0 gap-3 sm:grid-cols-2"
                  >
                    <legend className="sr-only">{ts('Credentials')}</legend>
                    {provider.secrets.map((secret) => {
                      const configured =
                        !appChanged &&
                        (savedItem?.configured.includes(secret.key) ?? false);
                      const help =
                        configured && destinationChanged
                          ? 'The destination changed. Enter the credentials again.'
                          : configured
                            ? 'A value is stored. Leave blank to retain it, or enter a replacement.'
                            : (secret.help ??
                              'Secret values are write-only and are never returned.');
                      return (
                        <div
                          key={secret.key}
                          className={
                            provider.secrets.length === 1
                              ? 'min-w-0 space-y-1.5 sm:col-span-2'
                              : 'min-w-0 space-y-1.5'
                          }
                        >
                          <label
                            htmlFor={`${instanceId}-${kind}-${secret.key}`}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground"
                          >
                            <LockKeyhole aria-hidden className="size-3.5" />
                            {ts(secret.label)}
                          </label>
                          <Input
                            id={`${instanceId}-${kind}-${secret.key}`}
                            type="password"
                            value={draft.secrets[secret.key] ?? ''}
                            disabled={disabled}
                            onChange={(event) =>
                              editDraft((current) => ({
                                ...current,
                                secrets: {
                                  ...current.secrets,
                                  [secret.key]: event.target.value,
                                },
                              }))
                            }
                            placeholder={secret.placeholder}
                            autoComplete="new-password"
                            spellCheck={false}
                            aria-describedby={`${instanceId}-${kind}-${secret.key}-help`}
                            className="h-8 bg-background px-2.5 text-xs"
                          />
                          <p
                            id={`${instanceId}-${kind}-${secret.key}-help`}
                            className="text-xs text-muted-foreground"
                          >
                            {ts(help)}
                          </p>
                        </div>
                      );
                    })}
                  </fieldset>
                )}

                {kind === 'oidc' && (
                  <fieldset className="min-w-0 space-y-3" disabled={disabled}>
                    <RoleGrants
                      custom={custom}
                      value={draft.fields.grants ?? ''}
                      disabled={disabled}
                      onChange={(grants) =>
                        editDraft((current) => ({
                          ...current,
                          fields: { ...current.fields, grants },
                        }))
                      }
                    />
                    <AccountMappings
                      value={draft.fields.accounts ?? ''}
                      users={data?.users.filter((user) => !user.oidc) ?? []}
                      disabled={disabled}
                      onChange={(accounts) =>
                        editDraft((current) => ({
                          ...current,
                          fields: { ...current.fields, accounts },
                        }))
                      }
                    />
                  </fieldset>
                )}

                {kind === 'feishu' && (
                  <>
                    <details
                      open={advanced}
                      onToggle={(e) => setAdvanced(e.currentTarget.open)}
                    >
                      <summary className="cursor-pointer text-xs font-medium">
                        {ts('Advanced settings')}
                      </summary>
                      <fieldset
                        className="grid min-w-0 gap-3 pt-3 sm:grid-cols-2"
                        disabled={disabled}
                      >
                        <label className="block space-y-1.5 text-xs font-medium">
                          <span>{ts('Platform')}</span>
                          <FieldSelect
                            className="h-8 w-full px-2.5 text-xs"
                            aria-label={ts('Platform')}
                            disabled={disabled}
                            value={draft.fields.platform || 'feishu'}
                            onValueChange={(platform) => {
                              editDraft((current) => ({
                                ...current,
                                fields: {
                                  ...current.fields,
                                  platform,
                                  tenant_key: tenantForApp(
                                    current.fields.app_id ?? '',
                                    platform,
                                    savedItem
                                  ),
                                },
                                secrets: {
                                  ...current.secrets,
                                  app_secret: '',
                                },
                              }));
                            }}
                            options={[
                              { value: 'feishu', label: 'Feishu' },
                              { value: 'lark', label: 'Lark' },
                            ]}
                          />
                        </label>
                        {provider.fields
                          .filter((f) => f.key !== 'app_id')
                          .map((field) => (
                            <FieldEditor
                              key={field.key}
                              id={`${instanceId}-${kind}-${field.key}`}
                              definition={field}
                              value={draft.fields[field.key] ?? ''}
                              disabled={disabled}
                              onChange={(value) =>
                                editDraft((current) => ({
                                  ...current,
                                  fields: {
                                    ...current.fields,
                                    [field.key]: value,
                                  },
                                }))
                              }
                            />
                          ))}

                        <FeishuRoutes
                          directory={directory}
                          value={draft.fields.allowlist ?? ''}
                          disabled={disabled}
                          onChange={(allowlist) =>
                            editDraft((current) => ({
                              ...current,
                              fields: { ...current.fields, allowlist },
                            }))
                          }
                        />
                        <FeishuBindings
                          value={draft.fields.bindings ?? ''}
                          users={data?.users ?? []}
                          disabled={disabled}
                          onChange={(bindings) =>
                            editDraft((current) => ({
                              ...current,
                              fields: { ...current.fields, bindings },
                            }))
                          }
                        />
                      </fieldset>
                      {feishuStatus?.connection.detail && (
                        <p className="mt-2 text-xs text-muted-foreground">
                          {ts(feishuStatus.connection.detail)}
                        </p>
                      )}
                      <p className="mt-2 text-xs text-muted-foreground">
                        {ts(
                          'Use only one active connection per app to avoid missed approvals.'
                        )}
                      </p>
                    </details>
                    <div className="divide-y border-t text-xs">
                      {[
                        [
                          '/notification-channels',
                          ts('Notification Channels'),
                          ts('Choose a group or recipient'),
                        ],
                        [
                          '/users',
                          ts('Users'),
                          ts('{count} linked accounts', {
                            count: feishuStatus?.bindings ?? '—',
                          }),
                        ],
                        [
                          '/dags',
                          ts('Workflow approvals'),
                          ts('{count} allowed steps', {
                            count: feishuStatus?.routes ?? '—',
                          }),
                        ],
                      ].map(([path, label, detail]) => (
                        <a
                          key={path}
                          href={basePath.replace(/\/$/, '') + path}
                          className="flex flex-wrap items-center gap-2 py-2.5 hover:underline"
                        >
                          <span className="font-medium">{label}</span>
                          <span className="ml-auto text-muted-foreground">
                            {detail}
                          </span>
                          <ChevronRight
                            aria-hidden
                            className="size-3.5 text-muted-foreground"
                          />
                        </a>
                      ))}
                    </div>
                  </>
                )}
                {kind === 'oidc' && savedItem?.enabled && (
                  <a
                    href={`${basePath}/personal-oidc/start`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex font-medium text-primary underline underline-offset-4"
                  >
                    {ts('Open OIDC login')}
                  </a>
                )}

                {provider.testHelp && (
                  <p className="text-xs text-muted-foreground">
                    {ts(provider.testHelp)}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={disabled}
                  >
                    <Save aria-hidden />
                    {ts('Save')}
                  </Button>
                  {provider.testLabel && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={disabled}
                      onClick={() => void runAction('test')}
                    >
                      <FlaskConical aria-hidden />
                      {ts(provider.testLabel)}
                    </Button>
                  )}
                  {changed && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={disabled}
                      onClick={() => editDraft(() => original[kind])}
                    >
                      <Undo2 aria-hidden />
                      {ts('Discard changes')}
                    </Button>
                  )}
                  {kind !== 'roles' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="sm:ml-auto text-muted-foreground hover:text-destructive"
                      disabled={disabled || !savedItem}
                      onClick={() => {
                        if (
                          window.confirm(
                            ts(
                              'Delete the configuration and stored credentials for {provider}? Server defaults will apply again.',
                              { provider: ts(provider.name) }
                            )
                          )
                        )
                          void runAction('delete');
                      }}
                    >
                      <Trash2 aria-hidden />
                      {ts('Delete configuration')}
                    </Button>
                  )}
                </div>
              </div>
            </form>
            {kind === 'oidc' && data && (
              <OidcPreview
                basePath={basePath}
                revision={data.revision}
                policy={previewPolicy(draft.fields)}
                savedEnabled={savedItem?.enabled}
                custom={custom}
                disabled={disabled}
                onStale={() => setStale(true)}
              />
            )}
          </div>
        )}

        {selected === 'audit' && (
          <div
            id={`${instanceId}-panel-audit`}
            role="tabpanel"
            aria-labelledby={`${instanceId}-tab-audit`}
            className="min-w-0 space-y-3 rounded-lg border bg-card p-3 sm:p-4"
          >
            <div>
              <h3 className="text-sm font-semibold">{ts('Audit')}</h3>
              <p className="text-xs text-muted-foreground">
                {ts('Recent operations settings changes.')}
              </p>
            </div>
            <AuditView audit={data?.audit ?? []} />
          </div>
        )}
      </div>
    </section>
  );
}
