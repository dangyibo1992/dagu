// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { useState, useEffect, useContext } from 'react';
import { useConfig } from '@/contexts/ConfigContext';
import { getSessionHeaders } from '@/lib/authHeaders';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useAuth, useIsAdmin } from '@/contexts/AuthContext';
import { useProjects } from '@/contexts/ProjectContext';
import {
  APIKeyAllowedSurfaces,
  APIKeyAttributionClass,
  components,
  CreateServiceAccountKeyRequestAllowedSurfaces,
} from '@/api/v1/schema';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ToggleButton, ToggleGroup } from '@/components/ui/toggle-group';
import { useClient } from '@/hooks/api';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  AccessFields,
  accessDraftOf,
  accessError,
  accessPayload,
  CreatedKeyDialog,
  DEFAULT_SURFACES,
  SurfaceFields,
  surfaceLabel,
  type AccessDraft,
} from './keyForm';
import { AccountDialog } from '../service-accounts/dialogs';
import {
  AccessSummary,
  orFailure,
  refusalMessage,
  type ServiceAccount,
} from '../service-accounts/shared';
import { I18nText } from '@/i18n/I18nText';
import { I18nProps } from '@/i18n/I18nProps';
import { useI18n } from '@/i18n/I18nProvider';

type APIKey = components['schemas']['APIKey'];

/** Who a new key belongs to: a user, or a service account. */
type Owner = 'user' | 'service_account';

interface APIKeyFormModalProps {
  open: boolean;
  apiKey?: APIKey;
  onClose: () => void;
  onSuccess: () => void;
}

/**
 * Creates a key for a user or for a service account, or edits a user's key.
 * A service account's key takes the account's access, so it has no access
 * fields here. A key never changes whom it belongs to.
 */
export function APIKeyFormModal({
  open,
  apiKey,
  onClose,
  onSuccess,
}: APIKeyFormModalProps) {
  const config = useConfig();
  const client = useClient();
  const { t, ts } = useI18n();
  const appBarContext = useContext(AppBarContext);
  const projects = useProjects();
  const isAdmin = useIsAdmin();
  const { user } = useAuth();
  const remoteNode = appBarContext.selectedRemoteNode || 'local';
  const isEditing = !!apiKey;
  const [lifetime, setLifetime] = useState('0');
  const [ownerKind, setOwnerKind] = useState<Owner>('user');
  const [accountId, setAccountId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [access, setAccess] = useState<AccessDraft>(() =>
    accessDraftOf(undefined, isAdmin)
  );
  const [allowedSurfaces, setAllowedSurfaces] =
    useState<APIKeyAllowedSurfaces[]>(DEFAULT_SURFACES);
  const [ownerUserId, setOwnerUserId] = useState('');
  // A manager owns the keys they create, as the server requires.
  const owner = isAdmin ? ownerUserId.trim() : (user?.id ?? '');
  const ownerName =
    apiKey?.ownerUsername || (isAdmin ? undefined : user?.username);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdKey, setCreatedKey] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(apiKey?.name ?? '');
      setDescription(apiKey?.description || '');
      setAccess(accessDraftOf(apiKey, isAdmin));
      setAllowedSurfaces(
        apiKey?.allowedSurfaces?.length
          ? apiKey.allowedSurfaces
          : DEFAULT_SURFACES
      );
      // An admin owns a new key unless they name another user. A remote
      // node has its own users, so there the admin names one.
      setOwnerUserId(
        apiKey
          ? apiKey.ownerUserId || ''
          : remoteNode === 'local'
            ? (user?.id ?? '')
            : ''
      );
      setOwnerKind('user');
      setLifetime('0');
      setAccountId('');
      setError(null);
      setCreatedKey(null);
    }
  }, [open, apiKey, isAdmin, user?.id, remoteNode]);

  const createAccountKey = async (expiresAt?: string) => {
    if (accountId === '') {
      setError('Select a service account');
      return;
    }
    const result = await orFailure(
      client.POST('/service-accounts/{serviceAccountId}/keys', {
        params: {
          path: { serviceAccountId: accountId },
          query: { remoteNode },
        },
        body: {
          name,
          description: description || undefined,
          ...(expiresAt ? { expiresAt } : {}),
          // Each request names its own surface enum; the values are the same.
          allowedSurfaces:
            allowedSurfaces as string[] as CreateServiceAccountKeyRequestAllowedSurfaces[],
        },
      })
    );
    if (result.data?.key) {
      setCreatedKey(result.data.key);
    } else if (result.data) {
      setError(
        'No key was returned. Check the list before creating another key.'
      );
    } else {
      setError(
        [404, 409].includes(result.response.status)
          ? refusalMessage(result, 'key')
          : 'Could not create the API key. Check the owner and access.'
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading || !name.trim()) return;
    setIsLoading(true);
    setError(null);

    // Editing must preserve an existing expiry, including an expired key.
    const expiresAt =
      !isEditing && lifetime !== '0'
        ? new Date(Date.now() + Number(lifetime) * 86_400_000).toISOString()
        : undefined;
    if (!isEditing && ownerKind === 'service_account') {
      if (allowedSurfaces.length === 0) {
        setError('Select at least one accepted surface');
      } else {
        await createAccountKey(expiresAt);
      }
      setIsLoading(false);
      return;
    }

    const invalid = accessError(
      access,
      projects.enabled,
      t('common.needRole'),
      apiKey
    );
    if (invalid) {
      setError(invalid);
      setIsLoading(false);
      return;
    }
    if (allowedSurfaces.length === 0) {
      setError('Select at least one accepted surface');
      setIsLoading(false);
      return;
    }
    if (owner === '') {
      setError('Owner user ID is required for user-owned keys');
      setIsLoading(false);
      return;
    }

    try {
      const url = isEditing
        ? `${config.apiURL}/api-keys/${encodeURIComponent(apiKey.id)}?remoteNode=${encodeURIComponent(remoteNode)}`
        : `${config.apiURL}/api-keys?remoteNode=${encodeURIComponent(remoteNode)}`;

      const response = await fetch(url, {
        method: isEditing ? 'PATCH' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getSessionHeaders(),
        },
        body: JSON.stringify({
          name,
          description: description || undefined,
          ...accessPayload(access, projects.enabled, apiKey),
          expiresAt,
          allowedSurfaces,
          // Only a new key names its class; the server refuses a change.
          attributionClass: isEditing
            ? undefined
            : APIKeyAttributionClass.user_owned,
          ownerUserId: owner,
        }),
      });

      if (!response.ok) {
        setError(
          isEditing
            ? 'Could not update the API key. Check the owner and access.'
            : 'Could not create the API key. Check the owner and access.'
        );
        return;
      }

      if (!isEditing) {
        const data = await response.json();
        if (typeof data.key === 'string' && data.key) setCreatedKey(data.key);
        else
          setError(
            'No key was returned. Check the list before creating another key.'
          );
      } else {
        onSuccess();
        onClose();
      }
    } catch {
      setError(
        isEditing
          ? 'Could not update the API key. Check the owner and access.'
          : 'No key was returned. Check the list before creating another key.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleDone = () => {
    setCreatedKey(null);
    onSuccess();
    onClose();
  };

  if (createdKey && open) {
    return (
      <CreatedKeyDialog
        secret={createdKey}
        surfaces={allowedSurfaces}
        onDone={handleDone}
      />
    );
  }

  return (
    // A pending request keeps the dialog open: its answer may hold the only
    // copy of a new key's secret.
    <Dialog
      open={open}
      onOpenChange={() => {
        if (!isLoading) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-xl p-4 sm:max-w-lg sm:p-6">
        <DialogHeader>
          <DialogTitle>
            {isEditing ? (
              <I18nText text={'Edit API Key'} />
            ) : (
              <I18nText text={'Create API Key'} />
            )}
          </DialogTitle>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <code className="break-all rounded border bg-muted/50 px-1.5 py-0.5">
              {remoteNode}
            </code>
            {apiKey && <code>{apiKey.keyPrefix}…</code>}
            <span>
              {allowedSurfaces
                .map((surface) => surfaceLabel(surface))
                .join(' · ') || ts('Select at least one accepted surface')}
            </span>
          </div>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="min-w-0">
          <fieldset className="min-w-0" disabled={isLoading}>
            <div className="space-y-3 pb-4">
              {error && (
                <div
                  role="alert"
                  className="p-3 text-sm text-destructive bg-destructive/10 rounded-md"
                >
                  {ts(error)}
                </div>
              )}

              {!isEditing && (
                <div className="space-y-2">
                  <Label>
                    <I18nText text={'Owner'} />
                  </Label>
                  <div>
                    <ToggleGroup
                      aria-label={ts('Owner')}
                      className="max-w-full flex-wrap p-0.5"
                    >
                      <ToggleButton
                        value="user"
                        groupValue={ownerKind}
                        onClick={() => setOwnerKind('user')}
                      >
                        <I18nText text={'User owned'} />
                      </ToggleButton>
                      <ToggleButton
                        value="service_account"
                        groupValue={ownerKind}
                        onClick={() => setOwnerKind('service_account')}
                      >
                        <I18nText text={'Service account'} />
                      </ToggleButton>
                    </ToggleGroup>
                  </div>
                </div>
              )}

              {!isEditing && ownerKind === 'service_account' && (
                <ServiceAccountPicker
                  value={accountId}
                  onChange={setAccountId}
                />
              )}

              <div className="space-y-2">
                <Label htmlFor="name">
                  <I18nText text={'Name'} />
                </Label>
                <I18nProps>
                  <Input
                    id="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="My API Key"
                    required
                  />
                </I18nProps>
              </div>

              <div className="space-y-2">
                <Label htmlFor="description">
                  <I18nText text={'Description (optional)'} />
                </Label>
                <I18nProps>
                  <Input
                    id="description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Used for CI/CD pipeline"
                  />
                </I18nProps>
              </div>

              {ownerKind === 'user' && (
                <AccessFields value={access} onChange={setAccess} />
              )}

              {!isEditing && (
                <div className="space-y-2">
                  <Label htmlFor="key-lifetime">{ts('Expires')}</Label>
                  <Select value={lifetime} onValueChange={setLifetime}>
                    <SelectTrigger id="key-lifetime">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="0">{ts('No expiry')}</SelectItem>
                      {[7, 30, 90].map((days) => (
                        <SelectItem key={days} value={String(days)}>
                          {ts('Expires in {count} days', { count: days })}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <SurfaceFields
                value={allowedSurfaces}
                onChange={setAllowedSurfaces}
              />

              {ownerKind === 'user' && (
                <div className="space-y-2">
                  <Label htmlFor="ownerUserId">
                    <I18nText text={'Owner User ID'} />
                  </Label>
                  <I18nProps>
                    <Input
                      id="ownerUserId"
                      value={isAdmin ? ownerUserId : owner}
                      onChange={(e) => setOwnerUserId(e.target.value)}
                      readOnly={!isAdmin}
                      placeholder="User ID"
                      required
                    />
                  </I18nProps>
                  {ownerName && (
                    <p className="text-xs text-muted-foreground">
                      <I18nText text={'Current owner:'} /> {ownerName}
                    </p>
                  )}
                </div>
              )}
            </div>
          </fieldset>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isLoading}
            >
              <I18nText text={'Cancel'} />
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={
                isLoading ||
                !name.trim() ||
                allowedSurfaces.length === 0 ||
                (ownerKind === 'service_account' && !accountId)
              }
            >
              {isLoading ? (
                <I18nText text={'Saving...'} />
              ) : isEditing ? (
                <I18nText text={'Save changes'} />
              ) : (
                <I18nText text={'Create key'} />
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Picks the service account a new key belongs to, listing the enabled
 * accounts the user manages on the selected node, or creates one and picks
 * it. An account that the server configuration manages takes no new key,
 * so it is not listed.
 */
function ServiceAccountPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  const client = useClient();
  const { ts } = useI18n();
  const remoteNode = useContext(AppBarContext).selectedRemoteNode || 'local';
  const [accounts, setAccounts] = useState<ServiceAccount[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let live = true;
    void orFailure(
      client.GET('/service-accounts', { params: { query: { remoteNode } } })
    ).then((result) => {
      if (!live) return;
      // An account created here before the list answered stays listed,
      // unless the list says it is disabled by now.
      if (result.data) {
        const listed = result.data.serviceAccounts;
        setAccounts((prev) =>
          [
            ...listed,
            ...(prev ?? []).filter((a) => !listed.some((l) => l.id === a.id)),
          ].filter((a) => !a.disabled && !a.managedBy)
        );
      } else {
        setAccounts((prev) => prev ?? []);
        setError('Failed to load service accounts');
      }
    });
    return () => {
      live = false;
    };
  }, [client, remoteNode]);

  const selected = accounts?.find((account) => account.id === value);

  return (
    <div className="space-y-2">
      <Label htmlFor="serviceAccount">
        <I18nText text={'Service account'} />
      </Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Select
          value={value}
          // An account created here is picked in the same render that adds
          // its option, and the select then reports an empty value; the
          // form never clears the pick, so an empty value is ignored.
          onValueChange={(id) => {
            if (id !== '') onChange(id);
          }}
          disabled={!accounts?.length}
        >
          <SelectTrigger id="serviceAccount" className="min-w-0 sm:flex-1">
            <SelectValue
              placeholder={
                accounts === null
                  ? ts('Loading...')
                  : ts('Select a service account')
              }
            />
          </SelectTrigger>
          <SelectContent>
            {accounts?.map((account) => (
              <SelectItem key={account.id} value={account.id}>
                {account.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="outline"
          className="h-9"
          onClick={() => setCreating(true)}
        >
          <I18nText text={'New service account'} />
        </Button>
      </div>
      {error && <p className="text-xs text-destructive">{ts(error)}</p>}
      {selected && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <I18nText text={"The key uses the account's access:"} />
          <AccessSummary account={selected} />
        </div>
      )}
      {creating && (
        <AccountDialog
          onClose={() => setCreating(false)}
          onSaved={(account) => {
            setAccounts((prev) => [...(prev ?? []), account]);
            onChange(account.id);
            setCreating(false);
          }}
        />
      )}
    </div>
  );
}
