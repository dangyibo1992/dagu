// Copyright (C) 2026 Yota Hamada
// SPDX-License-Identifier: GPL-3.0-or-later

import { useCallback, useContext, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useClient } from '@/hooks/api';
import { I18nText } from '@/i18n/I18nText';
import { useI18n } from '@/i18n/I18nProvider';
import { Input } from '@/components/ui/input';
import { ToggleButton, ToggleGroup } from '@/components/ui/toggle-group';
import { AccountDialog } from './dialogs';
import {
  AccessSummary,
  useAccountTime,
  AccountState,
  ManagedBadge,
  NoPermission,
  orFailure,
  serviceAccountPath,
  type ServiceAccount,
} from './shared';

/**
 * Lists the service accounts the user manages. Another node starts a fresh
 * list, so no row of the previous node stays.
 */
export default function ServiceAccountsPage() {
  const remoteNode = useContext(AppBarContext).selectedRemoteNode || 'local';
  return <AccountList key={remoteNode} remoteNode={remoteNode} />;
}

const filters = [
  ['all', 'All', () => true],
  ['enabled', 'Enabled', (account: ServiceAccount) => !account.disabled],
  ['disabled', 'Disabled', (account: ServiceAccount) => account.disabled],
  [
    'noKeys',
    'No API keys',
    (account: ServiceAccount) => account.keyCount === 0,
  ],
  [
    'managed',
    'Config-managed',
    (account: ServiceAccount) => !!account.managedBy,
  ],
] as const;

function matchesAccount(account: ServiceAccount, term: string) {
  return (
    !term ||
    [
      account.name,
      account.description,
      account.id,
      account.workspaceAccess.all ? account.role : undefined,
      ...(account.projectGrants ?? []).flatMap(({ project, role }) => [
        project,
        role,
      ]),
      ...(account.workspaceAccess.all
        ? []
        : account.workspaceAccess.grants
      ).flatMap(({ workspace, role }) => [workspace, role]),
    ].some((field) => field?.toLowerCase().includes(term))
  );
}

function AccountList({ remoteNode }: { remoteNode: string }) {
  const client = useClient();
  const navigate = useNavigate();
  const accountTime = useAccountTime();
  const { ts, locale } = useI18n();
  const appBarContext = useContext(AppBarContext);
  const [accounts, setAccounts] = useState<ServiceAccount[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<(typeof filters)[number]>(
    filters[0]
  );
  const [forbidden, setForbidden] = useState(false);

  useEffect(() => {
    appBarContext.setTitle(ts('Service Accounts'));
  }, [appBarContext, ts]);

  const fetchAccounts = useCallback(async () => {
    setIsLoading(true);
    const { data, response } = await orFailure(
      client.GET('/service-accounts', { params: { query: { remoteNode } } })
    );
    // The selected node decides whether the user manages accounts there.
    setForbidden(response.status === 403);
    if (data) {
      setAccounts(data.serviceAccounts);
      setError(null);
    } else {
      setError('Failed to load service accounts');
    }
    setIsLoading(false);
  }, [client, remoteNode]);

  useEffect(() => {
    void fetchAccounts();
  }, [fetchAccounts]);

  if (forbidden) return <NoPermission />;
  const term = search.trim().toLowerCase();
  const matching = accounts.filter((account) => matchesAccount(account, term));
  const visible = matching.filter(selected[2]);

  return (
    <div className="@container flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-auto basis-80">
          <h1 className="text-xl font-semibold tracking-[-0.01em]">
            <I18nText text={'Service Accounts'} />
          </h1>
          <p className="text-xs text-muted-foreground">
            <I18nText
              text={
                'Identities for automation. An account holds the access; its keys prove the caller is the account.'
              }
            />
          </p>
        </div>
        <Button
          onClick={() => setCreating(true)}
          size="sm"
          variant="primary"
          className="h-8"
          // The node's answer decides whether the user may create here.
          disabled={isLoading || !!error}
        >
          <Plus className="h-4 w-4 mr-1.5" />
          <I18nText text={'Create account'} />
        </Button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 p-3 text-sm"
        >
          {ts(error)}
          <Button
            size="xs"
            disabled={isLoading}
            onClick={() => void fetchAccounts()}
          >
            {ts('Retry')}
          </Button>
        </div>
      )}

      {accounts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 grow basis-64 @2xl:max-w-sm">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              className="h-9 pl-9 text-xs"
              aria-label={ts('Search service accounts')}
              placeholder={ts('Account, role, project or workspace')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <ToggleGroup
            aria-label={ts('Filter service accounts')}
            className="flex-wrap @max-2xl:grow"
          >
            {filters.map((filter) => (
              <ToggleButton
                key={filter[0]}
                value={filter[0]}
                groupValue={selected[0]}
                onClick={() => setSelected(filter)}
                className="grow gap-1.5 px-2 tabular-nums"
              >
                {ts(filter[1])}{' '}
                {matching.filter(filter[2]).length.toLocaleString(locale)}
              </ToggleButton>
            ))}
          </ToggleGroup>
        </div>
      )}
      {!error && (
        <Table className="table-fixed text-xs @max-3xl:block">
          <TableHeader className="@max-3xl:sr-only">
            <TableRow>
              <TableHead className="w-[30%]">
                <I18nText text={'Name'} />
              </TableHead>
              <TableHead className="w-[28%]">
                <I18nText text={'Access'} />
              </TableHead>
              <TableHead className="w-[11%]">
                <I18nText text={'API Keys'} />
              </TableHead>
              <TableHead className="w-[20%]">
                <I18nText text={'Last Used'} />
              </TableHead>
              <TableHead className="w-[11%]">
                <I18nText text={'Status'} />
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="@max-3xl:block">
            {visible.length === 0 ? (
              <TableRow className="@max-3xl:block">
                <TableCell
                  colSpan={5}
                  className="py-8 text-center text-sm text-muted-foreground @max-3xl:block"
                >
                  <p role="status">
                    {isLoading
                      ? ts('Loading service accounts...')
                      : accounts.length === 0
                        ? ts(
                            'No service accounts found. Create one to get started.'
                          )
                        : ts('No matching service accounts')}
                  </p>
                  {accounts.length > 0 && (
                    <Button
                      size="sm"
                      className="mt-2"
                      onClick={() => {
                        setSearch('');
                        setSelected(filters[0]);
                      }}
                    >
                      {ts('Reset account filters')}
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ) : (
              visible.map((account) => (
                <TableRow
                  key={account.id}
                  className="@max-3xl:grid @max-3xl:grid-cols-[minmax(0,1fr)_auto] @max-3xl:items-center @max-3xl:gap-2 @max-3xl:p-3 @max-3xl:[&>td]:p-0"
                >
                  <TableCell className="min-w-0 font-medium [overflow-wrap:anywhere]">
                    <div className="flex flex-col">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={serviceAccountPath(account.id)}
                          className="min-w-0 hover:underline focus-visible:underline"
                        >
                          {account.name}
                        </Link>
                        <ManagedBadge managedBy={account.managedBy} />
                      </div>
                      {account.description && (
                        <span className="whitespace-normal break-words text-xs text-muted-foreground">
                          {account.description}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="@max-3xl:col-span-2">
                    <AccessSummary account={account} />
                  </TableCell>
                  <TableCell className="text-xs tabular-nums @max-3xl:col-start-2 @max-3xl:row-start-3 @max-3xl:text-right">
                    <span
                      aria-hidden
                      className="mr-1 text-muted-foreground @3xl:hidden"
                    >
                      {ts('API Keys')}
                    </span>
                    <span>{account.keyCount}</span>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    <span aria-hidden className="mr-1 @3xl:hidden">
                      {ts('Last Used')}
                    </span>
                    {accountTime(account.lastUsedAt)}
                  </TableCell>
                  <TableCell className="text-xs @max-3xl:col-start-2 @max-3xl:row-start-1 @max-3xl:text-right">
                    <AccountState disabled={account.disabled} />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      )}

      {creating && (
        <AccountDialog
          onClose={() => setCreating(false)}
          onSaved={(account) => navigate(serviceAccountPath(account.id))}
        />
      )}
    </div>
  );
}
