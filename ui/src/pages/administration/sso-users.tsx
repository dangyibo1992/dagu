// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { RefreshCw, Search } from 'lucide-react';
import React from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import Title from '@/components/ui/title';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useConfig } from '@/contexts/ConfigContext';
import { useI18n } from '@/i18n/I18nProvider';
import { getAuthHeaders } from '@/lib/authHeaders';

type Account = { id: string; username: string; disabled: boolean };

function isAccount(value: unknown): value is Account {
  return (
    !!value &&
    typeof value === 'object' &&
    'id' in value &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    'username' in value &&
    typeof value.username === 'string' &&
    'disabled' in value &&
    typeof value.disabled === 'boolean'
  );
}

export default function SSOUsers() {
  const { basePath } = useConfig();
  const { ts } = useI18n();
  const { setTitle } = React.useContext(AppBarContext);
  const [users, setUsers] = React.useState<Account[]>([]);
  const [busy, setBusy] = React.useState(true);
  const [error, setError] = React.useState(false);
  const [pending, setPending] = React.useState<Account | null>(null);
  const [updated, setUpdated] = React.useState<Account | null>(null);
  const [query, setQuery] = React.useState('');
  const [filter, setFilter] = React.useState<'All' | 'Active' | 'Disabled'>(
    'All'
  );

  React.useEffect(() => setTitle(ts('SSO users')), [setTitle, ts]);

  const load = React.useCallback(
    async (target?: Account, signal?: AbortSignal) => {
      setBusy(true);
      setError(false);
      setUpdated(null);
      setPending(null);
      try {
        const r = await fetch(basePath + '/ops-settings/users', {
          method: target ? 'PUT' : 'GET',
          headers: getAuthHeaders(),
          signal,
          body: target
            ? JSON.stringify({ id: target.id, disabled: !target.disabled })
            : undefined,
        });
        if (!r.ok) throw new Error();
        const accounts: unknown = await r.json();
        if (signal?.aborted) return;
        if (!Array.isArray(accounts) || !accounts.every(isAccount))
          throw new Error();
        if (target) {
          const result = accounts.find((account) => account.id === target.id);
          if (!result || result.disabled === target.disabled) throw new Error();
          setUpdated(result);
        }
        setUsers(accounts);
      } catch {
        if (signal?.aborted) return;
        // A failed update can still have taken effect. Require a fresh GET.
        setUsers([]);
        setError(true);
      } finally {
        if (!signal?.aborted) setBusy(false);
      }
    },
    [basePath]
  );
  React.useEffect(() => {
    const controller = new AbortController();
    void load(undefined, controller.signal);
    return () => controller.abort();
  }, [load]);

  const disabledCount = users.filter((u) => u.disabled).length;
  const term = query.trim().toLowerCase();
  const visible = users.filter(
    (u) =>
      (filter === 'All' || u.disabled === (filter === 'Disabled')) &&
      (u.username.toLowerCase().includes(term) ||
        u.id.toLowerCase().includes(term))
  );
  const placeholder = ts('Search SSO by username or ID');
  return (
    <div className="flex min-w-0 max-w-4xl flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Title className="text-xl">{ts('SSO users')}</Title>
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void load()}
        >
          <RefreshCw aria-hidden />
          {ts(error ? 'Retry' : 'Refresh')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {ts(
          'Only other non-admin SSO accounts are listed. Disabling an account ends its sessions.'
        )}
      </p>
      {error && (
        <p
          className="status-warning rounded-md border p-3 text-sm"
          role="alert"
        >
          {ts(
            'Could not verify SSO account status. Refresh before trying again.'
          )}
        </p>
      )}
      {updated && (
        <p
          role="status"
          className="rounded-md border bg-muted/40 p-2 text-xs [overflow-wrap:anywhere]"
        >
          <bdi>{updated.username}</bdi> ·{' '}
          {ts(updated.disabled ? 'Disabled' : 'Active')}
        </p>
      )}
      {!error && (
        <section
          aria-busy={busy}
          aria-label={ts('SSO users')}
          className="min-w-0 divide-y rounded-lg border bg-card"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 p-2">
            <div className="relative min-w-0 flex-1 basis-60">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-2.5 top-2 size-4 text-muted-foreground"
              />
              <Input
                type="search"
                aria-label={placeholder}
                placeholder={placeholder}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="h-8 pl-8 text-xs"
              />
            </div>
            <div className="flex flex-wrap gap-1 rounded-md bg-muted/50 p-1">
              {(['All', 'Active', 'Disabled'] as const).map((key) => (
                <Button
                  key={key}
                  variant="ghost"
                  size="xs"
                  aria-pressed={filter === key}
                  onClick={() => setFilter(key)}
                  className="gap-1.5 px-2 tabular-nums aria-pressed:bg-foreground aria-pressed:text-background"
                >
                  {ts(key)}{' '}
                  <span>
                    {key === 'All'
                      ? users.length
                      : key === 'Disabled'
                        ? disabledCount
                        : users.length - disabledCount}
                  </span>
                </Button>
              ))}
            </div>
          </div>
          {!visible.length && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-center gap-2 p-5 text-xs text-muted-foreground"
            >
              {ts(
                busy
                  ? 'Loading…'
                  : users.length
                    ? 'No matches'
                    : 'No eligible SSO accounts.'
              )}
              {!!users.length && (
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    setFilter('All');
                    setQuery('');
                  }}
                >
                  {ts('Clear')}
                </Button>
              )}
            </div>
          )}
          {visible.map((u) => (
            <div
              key={u.id}
              className="flex flex-wrap items-center gap-2 px-3 py-2"
            >
              <div className="min-w-0 flex-1 basis-40 [overflow-wrap:anywhere]">
                <bdi className="block text-sm font-medium">{u.username}</bdi>
                <bdi className="block font-mono text-xs text-muted-foreground">
                  {u.id}
                </bdi>
              </div>
              <div className="ml-auto flex flex-wrap items-center gap-3">
                <span className="rounded border px-1.5 py-0.5 text-xs">
                  {ts(u.disabled ? 'Disabled' : 'Active')}
                </span>
                <Button
                  variant="outline"
                  size="xs"
                  disabled={busy}
                  aria-label={[
                    ts(u.disabled ? 'Enable' : 'Disable'),
                    u.username,
                  ].join(' ')}
                  onClick={() => setPending(u)}
                >
                  {ts(u.disabled ? 'Enable' : 'Disable')}
                </Button>
              </div>
            </div>
          ))}
        </section>
      )}
      <Dialog
        open={!!pending}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      >
        {pending && (
          <DialogContent className="w-[calc(100%-2rem)] max-w-sm gap-3 rounded-lg p-4">
            <DialogHeader>
              <DialogTitle className="pr-6 text-base">
                {ts(
                  pending.disabled
                    ? 'Enable SSO account?'
                    : 'Disable SSO account?'
                )}
              </DialogTitle>
              <DialogDescription className="text-xs">
                {ts(
                  pending.disabled
                    ? 'This account can sign in again if permitted by the identity provider.'
                    : 'All sessions for this account will end.'
                )}
              </DialogDescription>
            </DialogHeader>
            <div className="min-w-0 rounded-md border bg-muted/40 p-2 [overflow-wrap:anywhere]">
              <bdi className="block text-sm font-medium">
                {pending.username}
              </bdi>
              <bdi className="block font-mono text-xs text-muted-foreground">
                {pending.id}
              </bdi>
            </div>
            <DialogFooter className="flex-row justify-end gap-2 pt-0">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setPending(null)}
              >
                {ts('Cancel')}
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={busy}
                onClick={() => void load(pending)}
              >
                {ts(pending.disabled ? 'Enable' : 'Disable')}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
