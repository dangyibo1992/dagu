// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  components,
  CreateSecretRequestProviderType,
  SecretProviderType,
  SecretStatus,
} from '@/api/v1/schema';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import ConfirmModal from '@/components/ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useCanManageSecrets } from '@/contexts/AuthContext';
import { useProjectLabel } from '@/contexts/ProjectContext';
import { useClient, useQuery } from '@/hooks/api';
import { whenEnabled } from '@/hooks/queryUtils';
import { ToggleButton, ToggleGroup } from '@/components/ui/toggle-group';
import { useI18n } from '@/i18n/I18nProvider';
import {
  WorkspaceKind,
  workspaceNameForSelection,
  sanitizeWorkspaceSelection,
} from '@/lib/workspace';
import {
  KeyRound,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { I18nText } from '@/i18n/I18nText';
import { I18nProps } from '@/i18n/I18nProps';
import { I18nTemplate } from '@/i18n/I18nTemplate';
import { InlineLoadError } from '@/components/PageStates';
import { SecretValueInput } from './SecretValueInput';

type SecretResponse = components['schemas']['SecretResponse'];
type CreateSecretRequest = components['schemas']['CreateSecretRequest'];
type UpdateSecretRequest = components['schemas']['UpdateSecretRequest'];

type SecretFormState = {
  ref: string;
  description: string;
  providerConnectionId: string;
  providerRef: string;
  value: string;
};

const PROVIDER_LABELS: Record<SecretProviderType, string> = {
  [SecretProviderType.dagu_managed]: 'Dagu Managed',
  [SecretProviderType.vault]: 'Vault',
  [SecretProviderType.kubernetes]: 'Kubernetes',
  [SecretProviderType.gcp]: 'Google Secret Manager',
  [SecretProviderType.aws]: 'AWS Secrets Manager',
  [SecretProviderType.azure]: 'Azure Key Vault',
  [SecretProviderType.alibaba]: 'Alibaba Cloud KMS',
};

const SECRET_GLOBAL_SCOPE = 'global';

function initialFormState(): SecretFormState {
  return {
    ref: '',
    description: '',
    providerConnectionId: '',
    providerRef: '',
    value: '',
  };
}

function secretScopeForSelection(
  selection: React.ContextType<typeof AppBarContext>['workspaceSelection']
): string {
  const sanitized = sanitizeWorkspaceSelection(selection);
  if (sanitized.kind === WorkspaceKind.workspace) {
    return workspaceNameForSelection(sanitized);
  }
  return SECRET_GLOBAL_SCOPE;
}

function formStateFromSecret(secret: SecretResponse): SecretFormState {
  return {
    ref: secret.ref,
    description: secret.description || '',
    providerConnectionId: secret.providerConnectionId || '',
    providerRef: secret.providerRef || '',
    value: '',
  };
}

function optionalString(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function isProfileBackingSecret(secret: SecretResponse): boolean {
  return (
    secret.ref.startsWith('runtime-profiles/') ||
    secret.ref.startsWith('runtime-profile-defaults/')
  );
}

export function SecretRefsSection(): React.ReactNode {
  const { ts, locale } = useI18n();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'all' | SecretStatus>('all');
  const timestamp = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    [locale]
  );

  function secretTime(value?: string) {
    if (!value) return ts('Never');
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? (
      '—'
    ) : (
      <time dateTime={value}>{timestamp.format(date)}</time>
    );
  }

  // While projects are on, the selected project's secrets stand in for
  // Global ones.
  const projectLabel = useProjectLabel();
  const client = useClient();
  const appBarContext = useContext(AppBarContext);
  const remoteNode = appBarContext.selectedRemoteNode || 'local';
  const workspaceSelectionScope = useMemo(
    () => secretScopeForSelection(appBarContext.workspaceSelection),
    [appBarContext.workspaceSelection]
  );
  const [selectedScope, setSelectedScope] = useState(workspaceSelectionScope);
  const canManageSecrets = useCanManageSecrets(selectedScope);
  const workspaceQuery = useMemo(
    () => ({ workspace: selectedScope }),
    [selectedScope]
  );

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingSecret, setEditingSecret] = useState<SecretResponse | null>(
    null
  );
  const [rotatingSecret, setRotatingSecret] = useState<SecretResponse | null>(
    null
  );
  const [deletingSecret, setDeletingSecret] = useState<SecretResponse | null>(
    null
  );
  const [actionSecretId, setActionSecretId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedScope(workspaceSelectionScope);
  }, [workspaceSelectionScope]);

  useEffect(() => {
    setQuery('');
    setStatus('all');
    setEditingSecret(null);
    setIsFormOpen(false);
    setDeletingSecret(null);
    setRotatingSecret(null);
    setError(null);
    setSuccess(null);
  }, [remoteNode, projectLabel, selectedScope, canManageSecrets]);

  const {
    data,
    error: loadError,
    mutate,
    isLoading,
  } = useQuery(
    '/secrets',
    whenEnabled(canManageSecrets, {
      params: {
        query: {
          remoteNode,
          ...workspaceQuery,
          limit: 500,
        },
      },
    })
  );

  const secrets = (data?.secrets || []).filter(
    (secret) => !isProfileBackingSecret(secret)
  );

  function providerLabel(provider: SecretProviderType) {
    return provider === SecretProviderType.dagu_managed
      ? ts('Dagu Managed')
      : PROVIDER_LABELS[provider];
  }

  // Keep search local and limited to the same metadata displayed in the list.
  const term = query.trim().toLowerCase();
  const matches = secrets.filter(
    (secret) =>
      secret.ref.toLowerCase().includes(term) ||
      providerLabel(secret.providerType)?.toLowerCase().includes(term)
  );
  const filtered =
    status === 'all'
      ? matches
      : matches.filter((secret) => secret.status === status);
  const counts = [
    ['all', 'All', matches.length],
    [
      SecretStatus.active,
      'Enabled',
      matches.filter((secret) => secret.status === SecretStatus.active).length,
    ],
    [
      SecretStatus.disabled,
      'Disabled',
      matches.filter((secret) => secret.status === SecretStatus.disabled)
        .length,
    ],
  ] as const;

  const reload = useCallback(() => {
    void mutate();
  }, [mutate]);

  async function toggleStatus(secret: SecretResponse): Promise<void> {
    setError(null);
    setSuccess(null);
    setActionSecretId(secret.id);
    try {
      if (secret.status === SecretStatus.active) {
        const { error: apiError } = await client.POST(
          '/secrets/{secretId}/disable',
          {
            params: { path: { secretId: secret.id }, query: { remoteNode } },
          }
        );
        if (apiError) {
          setError(ts('Failed to disable secret'));
          return;
        }
        setSuccess(ts('{name} disabled', { name: secret.ref }));
      } else {
        const { error: apiError } = await client.POST(
          '/secrets/{secretId}/enable',
          {
            params: { path: { secretId: secret.id }, query: { remoteNode } },
          }
        );
        if (apiError) {
          setError(ts('Failed to enable secret'));
          return;
        }
        setSuccess(ts('{name} enabled', { name: secret.ref }));
      }
      reload();
    } catch {
      setError(ts('Failed to update secret'));
    } finally {
      setActionSecretId(null);
    }
  }

  async function deleteSecret(): Promise<void> {
    if (!deletingSecret) return;
    setError(null);
    setSuccess(null);
    setActionSecretId(deletingSecret.id);
    try {
      const { error: apiError } = await client.DELETE('/secrets/{secretId}', {
        params: {
          path: { secretId: deletingSecret.id },
          query: { remoteNode },
        },
      });
      if (apiError) {
        setError(ts('Failed to delete secret'));
        return;
      }
      setSuccess(ts('{name} deleted', { name: deletingSecret.ref }));
      reload();
    } catch {
      setError(ts('Failed to delete secret'));
    } finally {
      setDeletingSecret(null);
      setActionSecretId(null);
    }
  }

  return (
    <section
      id="secret-refs"
      aria-labelledby="secret-refs-heading"
      className="flex h-full min-h-0 flex-col gap-3 overflow-auto"
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="secret-refs-heading" className="text-base font-semibold">
              <I18nText text={'Secret refs'} />
            </h2>
            {canManageSecrets && data && (
              <Badge className="font-normal tabular-nums">
                {ts('{count} loaded', {
                  count: secrets.length.toLocaleString(locale),
                })}
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            <I18nTemplate
              text="Individual secrets that workflows reference with {reference}."
              values={{
                reference: <code className="text-xs">secrets[].ref</code>,
              }}
            />
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full">
          <Select value={selectedScope} onValueChange={setSelectedScope}>
            <I18nProps>
              <SelectTrigger
                className="h-9 w-44 min-w-24 max-w-full max-sm:flex-1"
                aria-label="Secret scope"
              >
                <SelectValue />
              </SelectTrigger>
            </I18nProps>
            <SelectContent>
              <SelectItem value={SECRET_GLOBAL_SCOPE}>
                {projectLabel ? (
                  <I18nText
                    text={'{project} project'}
                    values={{ project: projectLabel }}
                  />
                ) : (
                  <I18nText text={'Global'} />
                )}
              </SelectItem>
              {(appBarContext.workspaces ?? []).map((workspace) => (
                <SelectItem key={workspace.id} value={workspace.name}>
                  {workspace.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="sm"
            variant="primary"
            className="h-9"
            disabled={!canManageSecrets}
            onClick={() => {
              setEditingSecret(null);
              setIsFormOpen(true);
            }}
          >
            <Plus className="mr-1.5 h-4 w-4" />
            <I18nText text={'Add secret ref'} />
          </Button>
        </div>
      </div>

      {canManageSecrets && secrets.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 basis-56 sm:max-w-sm">
            <Search
              aria-hidden
              className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              className="h-9 px-9"
              aria-label={ts('Search by ref or provider')}
              placeholder={ts('Search by ref or provider')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && !event.nativeEvent.isComposing)
                  setQuery('');
              }}
            />
            {query && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={ts('Clear search (Esc)')}
                className="absolute top-1 right-1"
                onClick={() => setQuery('')}
              >
                <X aria-hidden />
              </Button>
            )}
          </div>
          <ToggleGroup
            aria-label={ts('Status')}
            className="flex-wrap max-sm:grow"
          >
            {counts.map(([value, label, count]) => (
              <ToggleButton
                key={value}
                value={value}
                groupValue={status}
                onClick={() => setStatus(value)}
                className="grow gap-1.5 px-2 tabular-nums sm:px-3"
              >
                {ts(label)}{' '}
                <span className="text-muted-foreground">
                  {count.toLocaleString(locale)}
                </span>
              </ToggleButton>
            ))}
          </ToggleGroup>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="shrink-0 rounded-md bg-destructive/10 p-3 text-sm text-destructive"
        >
          {error}
        </div>
      )}
      {success && (
        <div
          role="status"
          className="shrink-0 rounded-md border bg-card p-3 text-sm"
        >
          {success}
        </div>
      )}

      <div>
        <Table className="table-fixed text-xs max-lg:block [&_td]:text-xs">
          <TableHeader className="max-lg:sr-only">
            <TableRow>
              <TableHead>{ts('Ref')}</TableHead>
              <TableHead className="w-[16%]">{ts('Provider')}</TableHead>
              <TableHead className="w-28">{ts('Status')}</TableHead>
              <TableHead className="w-20">{ts('Version')}</TableHead>
              <TableHead className="w-[18%]">{ts('Rotated')}</TableHead>
              <TableHead className="w-[18%]">{ts('Last resolved')}</TableHead>
              <TableHead className="w-14">
                <span className="sr-only">{ts('Actions')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="max-lg:block">
            {!canManageSecrets ||
            isLoading ||
            (loadError && !data) ||
            !filtered.length ? (
              <TableRow className="max-lg:block">
                <TableCell
                  colSpan={7}
                  className="py-8 text-center text-muted-foreground max-lg:block"
                >
                  {!canManageSecrets ? (
                    ts(
                      'You do not have permission to access this secret scope.'
                    )
                  ) : isLoading ? (
                    ts('Loading secret refs...')
                  ) : loadError && !data ? (
                    <InlineLoadError
                      error={{ message: ts('Failed to load secret refs') }}
                      onRetry={() => void mutate()}
                    />
                  ) : !secrets.length ? (
                    ts('No secret refs found.')
                  ) : (
                    <div className="flex flex-col items-center gap-2">
                      {ts('No matching secret refs.')}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setStatus('all');
                          setQuery('');
                        }}
                      >
                        {ts('Clear all filters')}
                      </Button>
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((secret) => (
                <TableRow
                  key={secret.id}
                  className="max-lg:grid max-lg:grid-cols-[minmax(0,1fr)_auto_auto] max-lg:items-center max-lg:py-1"
                >
                  <TableCell className="max-lg:col-span-2 max-lg:pb-0">
                    <div className="flex min-w-0 items-center gap-2">
                      <KeyRound
                        aria-hidden
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
                      <code className="font-medium [overflow-wrap:anywhere]">
                        {secret.ref}
                      </code>
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground [overflow-wrap:anywhere]">
                    {providerLabel(secret.providerType)}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        secret.status === SecretStatus.active
                          ? 'outline'
                          : 'default'
                      }
                    >
                      {ts(
                        secret.status === SecretStatus.active
                          ? 'Enabled'
                          : 'Disabled'
                      )}
                    </Badge>
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {secret.currentVersion > 0 ? (
                      <code className="rounded bg-muted px-1.5 py-0.5">
                        v{secret.currentVersion}
                      </code>
                    ) : (
                      ts('None')
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground tabular-nums max-lg:col-span-3 max-lg:flex max-lg:flex-wrap max-lg:justify-between max-lg:gap-x-2 max-lg:py-1">
                    <span aria-hidden className="lg:hidden">
                      {ts('Rotated')}
                    </span>
                    {secretTime(secret.lastRotatedAt)}
                  </TableCell>
                  <TableCell className="text-muted-foreground tabular-nums max-lg:col-span-3 max-lg:flex max-lg:flex-wrap max-lg:justify-between max-lg:gap-x-2 max-lg:pt-1">
                    <span aria-hidden className="lg:hidden">
                      {ts('Last resolved')}
                    </span>
                    {secretTime(secret.lastResolvedAt)}
                  </TableCell>
                  <TableCell className="text-right max-lg:col-start-3 max-lg:row-start-1 max-lg:pb-0">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={ts('Actions for {name}', {
                            name: secret.ref,
                          })}
                          disabled={actionSecretId === secret.id}
                        >
                          {actionSecretId === secret.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <MoreHorizontal className="h-4 w-4" />
                          )}
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onClick={() => {
                            setEditingSecret(secret);
                            setIsFormOpen(true);
                          }}
                        >
                          <Pencil className="mr-2 h-4 w-4" />
                          <I18nText text={'Edit'} />
                        </DropdownMenuItem>
                        {secret.providerType ===
                          SecretProviderType.dagu_managed && (
                          <DropdownMenuItem
                            onClick={() => setRotatingSecret(secret)}
                          >
                            <RefreshCw className="mr-2 h-4 w-4" />
                            <I18nText text={'Rotate'} />
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem onClick={() => toggleStatus(secret)}>
                          <Power className="mr-2 h-4 w-4" />
                          {secret.status === SecretStatus.active ? (
                            <I18nText text={'Disable'} />
                          ) : (
                            <I18nText text={'Enable'} />
                          )}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-destructive"
                          onClick={() => setDeletingSecret(secret)}
                        >
                          <Trash2 className="mr-2 h-4 w-4" />
                          <I18nText text={'Delete'} />
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <SecretFormDialog
        open={isFormOpen}
        secret={editingSecret}
        selectedScope={selectedScope}
        remoteNode={remoteNode}
        onClose={() => {
          setIsFormOpen(false);
          setEditingSecret(null);
        }}
        onSaved={(message) => {
          setSuccess(message);
          setError(null);
          setIsFormOpen(false);
          setEditingSecret(null);
          reload();
        }}
      />

      <RotateSecretDialog
        secret={rotatingSecret}
        remoteNode={remoteNode}
        onClose={() => setRotatingSecret(null)}
        onSaved={(message) => {
          setSuccess(message);
          setError(null);
          setRotatingSecret(null);
          reload();
        }}
      />

      <I18nProps>
        <ConfirmModal
          title="Delete secret ref"
          buttonText="Delete"
          visible={!!deletingSecret}
          initialFocus="cancel"
          submitOnEnter={false}
          submitDisabled={actionSecretId !== null}
          cancelDisabled={actionSecretId !== null}
          dismissModal={() => {
            if (!actionSecretId) setDeletingSecret(null);
          }}
          onSubmit={deleteSecret}
        >
          <span className="text-sm text-muted-foreground">
            {deletingSecret ? (
              <I18nText
                text="Delete {name}?"
                values={{ name: deletingSecret.ref }}
              />
            ) : (
              ''
            )}
          </span>
        </ConfirmModal>
      </I18nProps>
    </section>
  );
}

function SecretContext({
  scope,
  provider,
  version,
}: {
  scope: string;
  provider: SecretProviderType;
  version?: number;
}): React.ReactElement {
  const { ts } = useI18n();
  const project = useProjectLabel();
  const scopeLabel =
    scope === SECRET_GLOBAL_SCOPE
      ? project
        ? ts('{project} project', { project })
        : ts('Global')
      : scope;
  return (
    <dl className="flex flex-wrap gap-x-5 gap-y-2 rounded-lg border bg-muted/40 px-3 py-2.5 text-sm [overflow-wrap:anywhere]">
      <div className="min-w-0 flex-1 basis-28">
        <dt className="text-xs text-muted-foreground">{ts('Provider')}</dt>
        <dd className="mt-0.5 font-medium">{ts(PROVIDER_LABELS[provider])}</dd>
      </div>
      <div className="min-w-0 flex-1 basis-28">
        <dt className="text-xs text-muted-foreground">{ts('Scope')}</dt>
        <dd className="mt-0.5 font-medium">{scopeLabel}</dd>
      </div>
      {version !== undefined && version > 0 && (
        <div>
          <dt className="text-xs text-muted-foreground">{ts('Version')}</dt>
          <dd className="mt-0.5 font-mono">v{version}</dd>
        </div>
      )}
    </dl>
  );
}

function SecretFormDialog({
  open,
  secret,
  selectedScope,
  remoteNode,
  onClose,
  onSaved,
}: {
  open: boolean;
  secret: SecretResponse | null;
  selectedScope: string;
  remoteNode: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}): React.ReactElement {
  const client = useClient();
  const projectLabel = useProjectLabel();
  const { ts } = useI18n();
  const isEditing = !!secret;
  const [form, setForm] = useState<SecretFormState>(() => initialFormState());
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      setForm(initialFormState());
      setError(null);
      return;
    }
    setForm(secret ? formStateFromSecret(secret) : initialFormState());
    setError(null);
  }, [open, secret]);

  const provider = secret?.providerType ?? SecretProviderType.dagu_managed;
  const isDaguManaged = provider === SecretProviderType.dagu_managed;

  async function handleSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (isSaving) return;
    setError(null);

    // Keep the client hint aligned with secret.ValidateRef.
    if (
      !isEditing &&
      !/^[a-z0-9][a-z0-9-]*(\/[a-z0-9][a-z0-9-]*)*$/.test(form.ref.trim())
    ) {
      setError(
        ts(
          'Use lowercase letters, numbers and hyphens. Separate names with a slash and start each with a letter or number.'
        )
      );
      return;
    }
    if (!isEditing && isDaguManaged && form.value === '') {
      setError(ts('Value is required'));
      return;
    }
    if (!isDaguManaged && form.providerRef.trim() === '') {
      setError(ts('Provider ref is required'));
      return;
    }

    setIsSaving(true);
    try {
      if (isEditing && secret) {
        const body: UpdateSecretRequest = {
          description: form.description,
        };
        if (!isDaguManaged) {
          body.providerConnectionId = form.providerConnectionId;
          body.providerRef = form.providerRef;
        }
        const { error: apiError } = await client.PATCH('/secrets/{secretId}', {
          params: { path: { secretId: secret.id }, query: { remoteNode } },
          body,
        });
        if (apiError) {
          setError(ts('Failed to save secret'));
          return;
        }
        onSaved(ts('{ref} updated', { ref: secret.ref }));
      } else {
        const body: CreateSecretRequest = {
          workspace: selectedScope,
          ref: form.ref.trim(),
          description: optionalString(form.description),
          providerType: CreateSecretRequestProviderType.dagu_managed,
          value: form.value,
        };
        const { error: apiError, response } = await client.POST('/secrets', {
          params: { query: { remoteNode } },
          body,
        });
        if (apiError) {
          setError(
            response?.status === 409
              ? ts('This ref already exists in the selected scope.')
              : ts('Failed to create secret')
          );
          return;
        }
        onSaved(ts('{ref} created', { ref: body.ref }));
      }
      setForm(initialFormState());
    } catch {
      // A transport error may contain the submitted plaintext.
      setError(
        isEditing ? ts('Failed to save secret') : ts('Failed to create secret')
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => !isOpen && !isSaving && onClose()}
    >
      <DialogContent
        hideCloseButton={isSaving}
        className="max-h-[92dvh] w-[calc(100%-1.5rem)] grid-cols-1 overflow-y-auto rounded-xl p-5 sm:max-w-lg"
      >
        <DialogHeader className="pr-6 text-left [overflow-wrap:anywhere]">
          <DialogTitle>
            {isEditing ? (
              <I18nText text={'Edit secret ref'} />
            ) : (
              <I18nText text={'Add secret ref'} />
            )}
          </DialogTitle>
          {projectLabel ? (
            <DialogDescription>
              <I18nText
                text="The secret ref belongs to project {project}."
                values={{ project: projectLabel }}
              />
            </DialogDescription>
          ) : (
            <DialogDescription>
              {isEditing && isDaguManaged
                ? ts('To change the value, rotate the secret.')
                : ts('Use this ref in secrets[].ref in your workflow.')}
            </DialogDescription>
          )}
        </DialogHeader>
        <SecretContext
          scope={secret?.workspace ?? selectedScope}
          provider={provider}
          version={secret?.currentVersion}
        />
        <form onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="secret-ref">
              <I18nText text={'Ref'} />
            </Label>
            <I18nProps>
              <Input
                id="secret-ref"
                value={form.ref}
                readOnly={isEditing}
                autoCapitalize="none"
                spellCheck={false}
                aria-required="true"
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    ref: event.target.value,
                  }))
                }
                placeholder="prod/db-password"
                autoComplete="off"
                className="h-9 font-mono read-only:bg-muted/40"
              />
            </I18nProps>
          </div>

          {isDaguManaged && !isEditing ? (
            <div className="space-y-1.5">
              <Label htmlFor="secret-value">
                <I18nText text={'Value'} />
              </Label>
              <SecretValueInput
                key={String(open)}
                id="secret-value"
                value={form.value}
                onChange={(value) =>
                  setForm((current) => ({ ...current, value }))
                }
              />
            </div>
          ) : null}

          {!isDaguManaged ? (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="secret-provider-connection">
                  <I18nText text={'Connection'} />
                </Label>
                <Input
                  id="secret-provider-connection"
                  value={form.providerConnectionId}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      providerConnectionId: event.target.value,
                    }))
                  }
                  autoComplete="off"
                  className="h-9"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="secret-provider-ref">
                  <I18nText text={'Provider Ref'} />
                </Label>
                <Input
                  id="secret-provider-ref"
                  value={form.providerRef}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      providerRef: event.target.value,
                    }))
                  }
                  autoComplete="off"
                  className="h-9"
                />
              </div>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="secret-description">
              <I18nText text={'Optional description'} />
            </Label>
            <Textarea
              id="secret-description"
              value={form.description}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  description: event.target.value,
                }))
              }
              className="min-h-16 overflow-y-auto"
            />
          </div>

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter className="border-t pt-4">
            <Button
              type="button"
              variant="ghost"
              disabled={isSaving}
              onClick={onClose}
            >
              <I18nText text={'Cancel'} />
            </Button>
            <Button type="submit" variant="primary" disabled={isSaving}>
              {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              <I18nText text={'Save'} />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RotateSecretDialog({
  secret,
  remoteNode,
  onClose,
  onSaved,
}: {
  secret: SecretResponse | null;
  remoteNode: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}): React.ReactElement {
  const client = useClient();
  const { ts } = useI18n();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setValue('');
    setError(null);
  }, [secret]);

  async function handleSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!secret || isSaving) return;
    if (value === '') {
      setError(ts('Value is required'));
      return;
    }

    setIsSaving(true);
    setError(null);
    try {
      const { error: apiError } = await client.POST(
        '/secrets/{secretId}/versions',
        {
          params: { path: { secretId: secret.id }, query: { remoteNode } },
          body: { value },
        }
      );
      if (apiError) {
        setError(ts('Failed to rotate secret'));
        return;
      }
      setValue('');
      onSaved(ts('{ref} rotated', { ref: secret.ref }));
    } catch {
      setError(ts('Failed to rotate secret'));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog
      open={!!secret}
      onOpenChange={(isOpen) => !isOpen && !isSaving && onClose()}
    >
      <DialogContent
        hideCloseButton={isSaving}
        className="max-h-[92dvh] w-[calc(100%-1.5rem)] grid-cols-1 overflow-y-auto rounded-xl p-5 sm:max-w-lg"
      >
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>
            <I18nText text={'Rotate Secret'} />
          </DialogTitle>
          <DialogDescription className="[overflow-wrap:anywhere]">
            <span className="mb-1 block font-mono text-foreground">
              {secret?.ref}
            </span>
            {ts('Saving creates a new version. Workflows keep the same ref.')}
          </DialogDescription>
        </DialogHeader>
        {secret && (
          <SecretContext
            scope={secret.workspace}
            provider={secret.providerType}
            version={secret.currentVersion}
          />
        )}
        <form onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="rotate-secret-value">
              <I18nText text={'Value'} />
            </Label>
            <SecretValueInput
              key={secret?.id ?? ''}
              id="rotate-secret-value"
              value={value}
              onChange={setValue}
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter className="border-t pt-4">
            <Button
              type="button"
              variant="ghost"
              disabled={isSaving}
              onClick={onClose}
            >
              <I18nText text={'Cancel'} />
            </Button>
            <Button type="submit" variant="primary" disabled={isSaving}>
              {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              <I18nText text={'Rotate'} />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
