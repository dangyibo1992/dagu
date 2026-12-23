import { Roles, definitions } from './Roles';
import { RoleGrants, validateGrants } from './RoleGrants';
import * as React from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
  | 'huaweicloud'
  | 'vault_approle'
  | 'custom'
  | 'git'
  | 'roles'
  | 'webhook';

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
  description: string;
  fields: FieldDefinition[];
  secrets: FieldDefinition[];
  testLabel: string;
  testHelp: string;
};

type Draft = {
  enabled: boolean;
  fields: Record<string, string>;
  secrets: Record<string, string>;
};

type AccountRow = { subject: string; userId: string };
type Tab = OperationKind | 'users' | 'audit';
type Action = 'save' | 'test' | 'delete';

const PROVIDERS: [ProviderDefinition, ...ProviderDefinition[]] = [
  {
    kind: 'oidc',
    name: 'OIDC',
    description: 'Configure OpenID Connect sign-in and role assignments.',
    fields: [
      { key: 'issuer', label: 'Issuer URL', type: 'url' },
      { key: 'client_id', label: 'Client ID' },
      { key: 'redirect_uri', label: 'Redirect URI', type: 'url' },
      {
        key: 'allowedGroups',
        label: 'Allowed groups',
        placeholder: 'engineering, operators',
        help: 'Optional extra restriction for all sign-ins, including user rules. Leave blank to rely on RBAC alone.',
      },
    ],
    secrets: [{ key: 'client_secret', label: 'Client secret' }],
    testLabel: 'Test discovery',
    testHelp: 'Testing checks OIDC discovery. It does not save this form.',
  },
  {
    kind: 'huaweicloud',
    name: 'Huawei Cloud',
    description:
      'Store one long-term AK/SK pair for the named Huawei Cloud account. Jobs using this provider receive the credentials at runtime.',
    fields: [
      {
        key: 'name',
        label: 'Account name',
        help: 'Use the exact Huawei Cloud account name referenced by your DAG, not the IAM username.',
      },
    ],
    secrets: [
      { key: 'ak', label: 'Access Key ID (AK)' },
      { key: 'sk', label: 'Secret Access Key (SK)' },
    ],
    testLabel: 'Test connection',
    testHelp:
      'Checks the account name with Huawei Cloud IAM in China. This does not save changes or check billing permissions. Replace both keys together.',
  },
  {
    kind: 'cloudtools',
    name: 'Cloud tools',
    description: 'Connect to the cloud tools service with a test account.',
    fields: [
      { key: 'url', label: 'Service URL', type: 'url' },
      {
        key: 'account',
        label: 'Account',
        help: 'The account name used when testing the connection.',
      },
    ],
    secrets: [{ key: 'token', label: 'Token' }],
    testLabel: 'Test connection',
    testHelp: 'Testing uses the account above. It does not save this form.',
  },
  {
    kind: 'vault_approle',
    name: 'Vault AppRole',
    description: 'Resolve a secret field through Vault AppRole authentication.',
    fields: [
      { key: 'url', label: 'Vault URL', type: 'url' },
      { key: 'path', label: 'Secret path' },
      { key: 'field', label: 'Secret field' },
    ],
    secrets: [
      { key: 'role_id', label: 'Role ID' },
      { key: 'secret_id', label: 'Secret ID' },
    ],
    testLabel: 'Test connection',
    testHelp: 'Testing does not save this form.',
  },
  {
    kind: 'custom',
    name: 'Custom secret',
    description: 'Expose one named value as a custom secret provider.',
    fields: [{ key: 'name', label: 'Name' }],
    secrets: [{ key: 'value', label: 'Secret value' }],
    testLabel: 'Test provider',
    testHelp: 'Testing does not save this form.',
  },
  {
    kind: 'git',
    name: 'Git',
    description: 'Pin a local repository name to an exact commit.',
    fields: [
      {
        key: 'repo',
        label: 'Repository',
        help: 'The local repository name, not a remote URL.',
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
      'Testing validates the local pin. Publishing is performed by an external scheduled command; neither testing nor saving publishes.',
  },
  {
    kind: 'webhook',
    name: 'Webhook',
    description: 'Store an HTTPS endpoint for operational notifications.',
    fields: [],
    secrets: [
      {
        key: 'url',
        label: 'Webhook URL',
        placeholder: 'https://example.test/hooks/dagu',
        help: 'The notification endpoint must use HTTPS.',
      },
    ],
    testLabel: 'Send test notification',
    testHelp:
      'Testing explicitly sends a notification to this endpoint. It does not save this form.',
  },
  {
    kind: 'roles',
    name: 'Role management',
    description:
      'Create named roles for OIDC groups and users. Assign saved roles on the OIDC tab.',
    fields: [],
    secrets: [],
    testLabel: 'Validate roles',
    testHelp:
      'Changes require SSO users to sign in again. Remove assignments before deleting a role.',
  },
];

const TABS: { id: Tab; label: string }[] = [
  ...PROVIDERS.map((provider) => ({ id: provider.kind, label: provider.name })),
  { id: 'users', label: 'Users & roles' },
  { id: 'audit', label: 'Audit' },
];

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

function validateDraft(
  provider: ProviderDefinition,
  draft: Draft,
  users: SettingsUser[]
): string | null {
  if (provider.kind === 'huaweicloud') {
    if (!draft.fields.name?.trim())
      return 'Enter the Huawei Cloud account name.';
    if (Boolean(draft.secrets.ak) !== Boolean(draft.secrets.sk))
      return 'Enter both AK and SK together.';
  }
  if (provider.kind === 'roles') {
    if (!draft.fields.definitions) return 'Create a role first.';
    if (
      definitions(draft.fields.definitions).some(
        (row) => !row.name.trim() || !row.permissions.length
      )
    )
      return 'Enter a name and select permissions for each role.';
  }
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
          Accounts JSON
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
          Accounts must be a JSON object mapping subject strings to user ID
          strings.
        </p>
      </div>
    );
  }

  const update = (next: AccountRow[]) => onChange(JSON.stringify(next));
  return (
    <div className="space-y-2 md:col-span-2">
      <div>
        <h4 className="text-xs font-medium">Account mappings (optional)</h4>
        <p className="text-xs text-muted-foreground">
          Only for linking an existing local account. When RBAC rules are set,
          the assigned role must match the local role.
        </p>
      </div>
      {rows.map((row, index) => (
        <div
          key={index}
          className="grid gap-2 rounded-md border border-border bg-muted/20 p-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
        >
          <Input
            aria-label={`OIDC subject ${index + 1}`}
            value={row.subject}
            disabled={disabled}
            onChange={(event) => {
              const next = [...rows];
              next[index] = { ...row, subject: event.target.value };
              update(next);
            }}
            placeholder="OIDC subject (sub)"
            autoComplete="off"
            className="h-8 px-2"
          />
          <select
            aria-label={`Dagu user ${index + 1}`}
            value={row.userId}
            disabled={disabled}
            onChange={(event) => {
              const next = [...rows];
              next[index] = { ...row, userId: event.target.value };
              update(next);
            }}
            className="h-8 min-w-0 rounded-md border border-input bg-background px-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
          >
            <option value="">Select a user</option>
            {row.userId && !users.some((user) => user.id === row.userId) && (
              <option value={row.userId}>{row.userId} (unavailable)</option>
            )}
            {users.map((user) => (
              <option key={user.id} value={user.id} disabled={user.disabled}>
                {user.username} ({user.id}){user.disabled ? ' — disabled' : ''}
              </option>
            ))}
          </select>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() =>
              update(rows.filter((_, rowIndex) => rowIndex !== index))
            }
            aria-label={`Remove mapping ${index + 1}`}
          >
            Remove
          </Button>
        </div>
      ))}
      {rows.length === 0 && (
        <p className="text-xs text-muted-foreground">No account mappings.</p>
      )}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled}
        onClick={() => update([...rows, { subject: '', userId: '' }])}
      >
        Add mapping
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
  const helpId = `${id}-help`;
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="text-xs font-medium text-foreground">
        {definition.label}
      </label>
      <Input
        id={id}
        type={definition.type ?? 'text'}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        placeholder={definition.placeholder}
        aria-describedby={definition.help ? helpId : undefined}
        autoComplete="off"
        spellCheck={false}
        className="h-8 px-2"
      />
      {definition.help && (
        <p id={helpId} className="text-xs text-muted-foreground">
          {definition.help}
        </p>
      )}
    </div>
  );
}

function UsersView({ users }: { users: SettingsUser[] }) {
  if (users.length === 0) {
    return <p className="text-sm text-muted-foreground">No users returned.</p>;
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Username</TableHead>
          <TableHead>User ID</TableHead>
          <TableHead>Role</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {users.map((user) => (
          <TableRow key={user.id}>
            <TableCell className="font-medium">{user.username}</TableCell>
            <TableCell className="font-mono">{user.id}</TableCell>
            <TableCell>{user.role}</TableCell>
            <TableCell>
              <Badge variant={user.disabled ? 'default' : 'success'}>
                {user.disabled ? 'Disabled' : 'Active'}
              </Badge>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function AuditView({ audit }: { audit: AuditEntry[] }) {
  if (audit.length === 0) {
    return <p className="text-sm text-muted-foreground">No audit entries.</p>;
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Time</TableHead>
          <TableHead>Actor</TableHead>
          <TableHead>Action</TableHead>
          <TableHead>Kind</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {audit.map((entry, index) => (
          <TableRow key={`${entry.at}-${entry.actor}-${index}`}>
            <TableCell>
              <time dateTime={entry.at}>{entry.at}</time>
            </TableCell>
            <TableCell>{entry.actor}</TableCell>
            <TableCell>{entry.action}</TableCell>
            <TableCell>{entry.kind || '—'}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Administrative forms for the server-managed operations settings snapshot. */
export default function OperationsSettings({
  basePath,
  initialTab = 'oidc',
}: {
  basePath: string;
  initialTab?: Tab;
}): React.ReactElement {
  const instanceId = React.useId();
  const [data, setData] = React.useState<SettingsData | null>(null);
  const [drafts, setDrafts] = React.useState<Record<OperationKind, Draft>>(() =>
    makeDrafts(basePath)
  );
  const [selected, setSelected] = React.useState<Tab>(initialTab);
  const [busy, setBusy] = React.useState<Action | 'load' | null>('load');
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [stale, setStale] = React.useState(false);
  const [loadFailed, setLoadFailed] = React.useState(false);

  const acceptSettings = React.useCallback(
    (payload: unknown) => {
      const next = readSettings(payload);
      setData(next);
      // Secret drafts are deliberately rebuilt from the write-only response.
      setDrafts(makeDrafts(basePath, next.items));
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

  const provider =
    PROVIDERS.find((candidate) => candidate.kind === selected) ?? PROVIDERS[0];
  const kind = provider.kind;
  const draft = drafts[kind];
  const savedItem = data?.items.find((item) => item.kind === kind);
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
  const disabled = busy !== null || data === null;

  const editDraft = (update: (current: Draft) => Draft) => {
    setDrafts((current) => ({
      ...current,
      [kind]: update(current[kind]),
    }));
    setError(null);
    setNotice(null);
  };

  const runAction = async (action: Action) => {
    if (!data || busy) return;
    if (action !== 'delete') {
      const validationError = validateDraft(provider, draft, data.users);
      if (validationError) {
        setError(validationError);
        setNotice(null);
        return;
      }
    }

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
            ? payload.message
            : 'Test completed.'
        );
      } else {
        acceptSettings(payload);
        setNotice(
          action === 'save'
            ? `${provider.name} saved.`
            : `${provider.name} configuration deleted.`
        );
      }
    } catch (cause) {
      if (cause instanceof RequestError && cause.status === 409) setStale(true);
      setError(caughtError(cause, 'The operation failed.'));
    } finally {
      setBusy(null);
    }
  };

  const selectTab = (tab: Tab) => {
    setSelected(tab);
    setError(null);
    setNotice(null);
  };

  const handleTabKey = (event: React.KeyboardEvent, index: number) => {
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % TABS.length;
    else if (event.key === 'ArrowLeft')
      next = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = TABS.length - 1;
    else return;
    event.preventDefault();
    const target = TABS[next];
    if (!target) return;
    selectTab(target.id);
    document.getElementById(`${instanceId}-tab-${target.id}`)?.focus();
  };

  return (
    <section
      className="mx-auto w-full max-w-6xl space-y-3"
      aria-labelledby={`${instanceId}-title`}
    >
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={`${instanceId}-title`} className="text-lg font-semibold">
            Operations
          </h2>
          <Badge variant="outline">Revision {data?.revision ?? 0}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          Manage authentication, secret providers, and operational integrations.
        </p>
      </header>

      {error && (
        <Alert variant="destructive" className="p-3">
          <AlertTitle>
            {stale ? 'Settings changed on the server' : 'Operation failed'}
          </AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-2 text-xs">
            <span className="min-w-0 flex-1 break-words">{error}</span>
            {loadFailed && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy !== null}
                onClick={() => void loadSettings()}
              >
                Reload
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      {stale && (
        <Alert variant="warning" className="p-3">
          <AlertDescription className="flex flex-wrap items-center gap-2 text-xs">
            <span className="min-w-0 flex-1">
              Your revision is stale and the change was not applied. Reload the
              latest settings; this discards unsaved form drafts, including
              entered secrets.
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={busy !== null}
              onClick={() => void loadSettings()}
            >
              Reload settings
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {(busy || notice) && (
        <p
          role="status"
          className="text-xs text-muted-foreground"
          aria-live="polite"
        >
          {busy === 'load'
            ? 'Loading settings…'
            : busy === 'save'
              ? 'Saving settings…'
              : busy === 'test'
                ? 'Running test…'
                : busy === 'delete'
                  ? 'Deleting configuration…'
                  : notice}
        </p>
      )}

      <div
        role="tablist"
        aria-label="Operations settings"
        className="flex gap-1 overflow-x-auto rounded-lg border border-border bg-muted/30 p-1"
      >
        {TABS.map((tab, index) => (
          <button
            key={tab.id}
            id={`${instanceId}-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={selected === tab.id}
            aria-controls={`${instanceId}-panel-${tab.id}`}
            tabIndex={selected === tab.id ? 0 : -1}
            disabled={busy !== null}
            onClick={() => selectTab(tab.id)}
            onKeyDown={(event) => handleTabKey(event, index)}
            className="min-h-8 shrink-0 rounded-md px-3 text-xs font-medium text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-selected:bg-background aria-selected:text-foreground aria-selected:shadow-sm"
          >
            {tab.label}
          </button>
        ))}
      </div>

      {PROVIDERS.map((itemProvider) => {
        if (itemProvider.kind !== selected) return null;
        const isCurrent = itemProvider.kind === kind;
        return (
          <div
            key={itemProvider.kind}
            id={`${instanceId}-panel-${itemProvider.kind}`}
            role="tabpanel"
            aria-labelledby={`${instanceId}-tab-${itemProvider.kind}`}
            className="rounded-lg border border-border bg-card p-3 shadow-sm sm:p-4"
          >
            {isCurrent && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void runAction('save');
                }}
                noValidate
                autoComplete="off"
                className="space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold">{provider.name}</h3>
                      {kind !== 'roles' && (
                        <Badge
                          variant={savedItem?.enabled ? 'success' : 'default'}
                        >
                          {savedItem?.enabled ? 'Enabled' : 'Not enabled'}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {provider.description}
                    </p>
                  </div>
                  {kind !== 'roles' && (
                    <div className="flex items-center gap-2">
                      <label
                        htmlFor={`${instanceId}-${kind}-enabled`}
                        className="text-xs font-medium"
                      >
                        Enabled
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

                <fieldset
                  disabled={disabled}
                  className="grid min-w-0 gap-3 md:grid-cols-2"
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
                  {provider.fields.map((field) => (
                    <FieldEditor
                      key={field.key}
                      id={`${instanceId}-${kind}-${field.key}`}
                      definition={field}
                      value={draft.fields[field.key] ?? ''}
                      disabled={disabled}
                      onChange={(value) =>
                        editDraft((current) => ({
                          ...current,
                          fields: { ...current.fields, [field.key]: value },
                        }))
                      }
                    />
                  ))}

                  {kind === 'oidc' && (
                    <>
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
                    </>
                  )}

                  {provider.secrets.map((secret) => {
                    const configured =
                      savedItem?.configured.includes(secret.key) ?? false;
                    const help = configured
                      ? 'A value is stored. Leave blank to retain it, or enter a replacement.'
                      : (secret.help ??
                        'Secret values are write-only and are never returned.');
                    return (
                      <div key={secret.key} className="min-w-0 space-y-1.5">
                        <label
                          htmlFor={`${instanceId}-${kind}-${secret.key}`}
                          className="text-xs font-medium text-foreground"
                        >
                          {secret.label}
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
                          className="h-8 px-2"
                        />
                        <p
                          id={`${instanceId}-${kind}-${secret.key}-help`}
                          className="text-xs text-muted-foreground"
                        >
                          {help}
                        </p>
                      </div>
                    );
                  })}
                </fieldset>

                {kind === 'oidc' && (
                  <div className="space-y-2 rounded-md border border-info/20 bg-info/5 p-3 text-xs text-muted-foreground">
                    <p>
                      Allowed groups restrict who can sign in; they do not grant
                      Dagu roles. Without a role rule, only explicit local
                      bindings can sign in.
                    </p>
                    {savedItem?.enabled && (
                      <a
                        href={`${basePath}/personal-oidc/start`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex font-medium text-primary underline underline-offset-4"
                      >
                        Open OIDC login
                      </a>
                    )}
                  </div>
                )}

                <p className="text-xs text-muted-foreground">
                  {provider.testHelp}
                </p>
                <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  <Button type="submit" size="sm" disabled={disabled}>
                    Save
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={disabled}
                    onClick={() => void runAction('test')}
                  >
                    {provider.testLabel}
                  </Button>
                  {kind !== 'roles' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={disabled || !savedItem}
                      onClick={() => {
                        if (
                          window.confirm(
                            'Delete this configuration and its stored credentials? Any server defaults will apply again.'
                          )
                        )
                          void runAction('delete');
                      }}
                    >
                      Delete configuration
                    </Button>
                  )}
                </div>
              </form>
            )}
          </div>
        );
      })}

      {selected === 'users' && (
        <div
          id={`${instanceId}-panel-users`}
          role="tabpanel"
          aria-labelledby={`${instanceId}-tab-users`}
          className="space-y-3 rounded-lg border border-border bg-card p-3 shadow-sm sm:p-4"
        >
          <div>
            <h3 className="text-sm font-semibold">Users & roles</h3>
            <p className="text-xs text-muted-foreground">
              Local and SSO users with their effective permission levels.
            </p>
          </div>
          <UsersView users={data?.users ?? []} />
        </div>
      )}

      {selected === 'audit' && (
        <div
          id={`${instanceId}-panel-audit`}
          role="tabpanel"
          aria-labelledby={`${instanceId}-tab-audit`}
          className="space-y-3 rounded-lg border border-border bg-card p-3 shadow-sm sm:p-4"
        >
          <div>
            <h3 className="text-sm font-semibold">Audit</h3>
            <p className="text-xs text-muted-foreground">
              Recent operations settings changes.
            </p>
          </div>
          <AuditView audit={data?.audit ?? []} />
        </div>
      )}
    </section>
  );
}
