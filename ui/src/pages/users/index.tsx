// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { components, UserAuthProvider, UserRole } from '@/api/v1/schema';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useAuth, useIsAdmin } from '@/contexts/AuthContext';
import { RoleBadge } from '@/components/project/RoleBadge';
import { getSessionHeaders } from '@/lib/authHeaders';
import { useConfig } from '@/contexts/ConfigContext';
import ConfirmModal from '@/components/ui/confirm-dialog';
import {
  Ban,
  RefreshCw,
  UserPlus,
  Search,
  Key,
  MoreHorizontal,
  Pencil,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ResetPasswordModal } from './ResetPasswordModal';
import { UserFormModal } from './UserFormModal';
import { I18nText } from '@/i18n/I18nText';
import { useI18n } from '@/i18n/I18nProvider';

type User = components['schemas']['User'];
type UsersListResponse = components['schemas']['UsersListResponse'];

function AuthProviderBadge({
  user,
  managedRoleProviders,
  managedWorkspaceAccessProviders,
}: {
  user: User;
  managedRoleProviders: UserAuthProvider[];
  managedWorkspaceAccessProviders: UserAuthProvider[];
}) {
  const { ts } = useI18n();
  const provider = user.authProvider ?? UserAuthProvider.builtin;
  if (provider === UserAuthProvider.builtin) {
    return ts('Local');
  }
  const providerLabel =
    provider === UserAuthProvider.oidc ? 'SSO' : ts('Proxy');
  const roleManaged = managedRoleProviders.includes(provider);
  const workspaceAccessManaged =
    managedWorkspaceAccessProviders.includes(provider);
  if (!roleManaged && !workspaceAccessManaged) {
    return providerLabel;
  }
  if (roleManaged && workspaceAccessManaged) {
    return (
      <Badge variant="outline" className="h-auto whitespace-normal py-0.5">
        {ts('Managed by {provider}', { provider: providerLabel })}
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="h-auto whitespace-normal py-0.5">
      {ts(
        roleManaged
          ? 'Role managed by {provider}'
          : 'Workspace access managed by {provider}',
        { provider: providerLabel }
      )}
    </Badge>
  );
}

function canUsePassword(user: User): boolean {
  return !user.authProvider || user.authProvider === UserAuthProvider.builtin;
}

export default function UsersPage() {
  const { selectedRemoteNode } = useContext(AppBarContext);
  const { user } = useAuth();
  // Discard local filters and pending decisions when the target changes.
  return <UserList key={JSON.stringify([selectedRemoteNode, user?.id])} />;
}

function UserList() {
  const { ts, t, locale } = useI18n();
  const [filter, setFilter] = useState<'all' | 'active' | 'disabled'>('all');
  const [query, setQuery] = useState('');
  const date = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    [locale]
  );
  const format = (value: string) => {
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) ? date.format(timestamp) : '—';
  };
  const config = useConfig();
  const { user: currentUser } = useAuth();
  const isAdmin = useIsAdmin();
  const appBarContext = useContext(AppBarContext);
  const [users, setUsers] = useState<User[]>([]);
  const [managedRoleProviders, setManagedRoleProviders] = useState<
    UserAuthProvider[]
  >([]);
  const [managedWorkspaceAccessProviders, setManagedWorkspaceAccessProviders] =
    useState<UserAuthProvider[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const fetchSequence = useRef(0);

  // Modal states
  const [creating, setCreating] = useState(false);
  const [customRoles, setCustomRoles] = useState<
    components['schemas']['LocalRole'][]
  >([]);
  const customName = (user: User) =>
    customRoles.find((r) => r.id === user.customRoleId)?.name ??
    user.customRoleId ??
    '';
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [resetPasswordUser, setResetPasswordUser] = useState<User | null>(null);
  const [pending, setPending] = useState<{
    user: User;
    action: 'Delete' | 'Disable' | 'Enable';
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [changeError, setChangeError] = useState(false);
  const confirmChange = (
    user: User,
    action: 'Delete' | 'Disable' | 'Enable'
  ) => {
    if (!isAdmin || user.id === currentUser?.id) return;
    setChangeError(false);
    setPending({ user, action });
  };

  // Set page title
  useEffect(() => {
    appBarContext.setTitle(t('navigation.users'));
  }, [appBarContext, t]);

  const fetchUsers = useCallback(async () => {
    const sequence = ++fetchSequence.current;
    setIsLoading(true);
    setError(null);
    setUsers([]);
    setCreating(false);
    setCustomRoles([]);
    setManagedRoleProviders([]);
    setManagedWorkspaceAccessProviders([]);
    setEditingUser(null);
    setResetPasswordUser(null);
    setPending(null);
    try {
      const remoteNode = encodeURIComponent(
        appBarContext.selectedRemoteNode || 'local'
      );
      const response = await fetch(
        `${config.apiURL}/users?remoteNode=${remoteNode}`,
        {
          headers: getSessionHeaders(),
        }
      );

      if (!response.ok) {
        throw new Error('Failed to fetch users');
      }

      const data = (await response.json()) as UsersListResponse;
      if (sequence !== fetchSequence.current) {
        return;
      }
      setUsers(data.users || []);
      setCustomRoles(data.customRoles ?? []);
      const roleProviders =
        data.managedRoleProviders ??
        (data.oidcWorkspaceAccessSyncEnabled ? [UserAuthProvider.oidc] : []);
      setManagedRoleProviders(roleProviders);
      setManagedWorkspaceAccessProviders(
        data.managedWorkspaceAccessProviders ?? roleProviders
      );
      setError(null);
    } catch {
      if (sequence !== fetchSequence.current) {
        return;
      }
      setError('Failed to fetch users');
    } finally {
      if (sequence === fetchSequence.current) {
        setIsLoading(false);
      }
    }
  }, [config.apiURL, appBarContext.selectedRemoteNode]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const applyChange = async () => {
    if (
      !pending ||
      !isAdmin ||
      pending.user.id === currentUser?.id ||
      saving ||
      changeError
    )
      return;
    const { user, action } = pending;
    const remove = action === 'Delete';
    setSaving(true);
    setChangeError(false);
    try {
      const node = encodeURIComponent(
        appBarContext.selectedRemoteNode || 'local'
      );
      const response = await fetch(
        `${config.apiURL}/users/${encodeURIComponent(user.id)}?remoteNode=${node}`,
        {
          method: remove ? 'DELETE' : 'PATCH',
          headers: {
            ...getSessionHeaders(),
            ...(!remove && { 'Content-Type': 'application/json' }),
          },
          ...(!remove && {
            body: JSON.stringify({ isDisabled: action === 'Disable' }),
          }),
        }
      );
      if (!response.ok) throw new Error();
      await fetchUsers();
    } catch {
      setChangeError(true);
    } finally {
      setSaving(false);
    }
  };
  const localAdmins = users.filter(
    (user) =>
      canUsePassword(user) && user.role === UserRole.admin && !user.isDisabled
  );
  const protectedAdmin =
    localAdmins.length === 1 ? localAdmins[0]?.id : undefined;
  const username = query.trim().toLowerCase();
  const matches = users.filter((u) =>
    [u.username, u.id, u.role, customName(u)].some((value) =>
      value.toLowerCase().includes(username)
    )
  );
  const disabled = matches.filter((u) => u.isDisabled).length;
  const visible =
    filter === 'all'
      ? matches
      : matches.filter((u) => !!u.isDisabled === (filter === 'disabled'));
  const filters = [
    ['all', 'All', matches.length],
    ['active', 'Active', matches.length - disabled],
    ['disabled', 'Disabled', disabled],
  ] as const;
  return (
    <div className="@container flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight">{ts('Users')}</h1>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={ts('Refresh')}
            title={ts('Refresh')}
            disabled={isLoading || saving}
            onClick={fetchUsers}
          >
            <RefreshCw aria-hidden className="size-4" />
          </Button>
          {isAdmin && (
            <Button
              size="sm"
              variant="primary"
              disabled={isLoading || saving || !!error}
              onClick={() => setCreating(true)}
            >
              <UserPlus aria-hidden className="size-4" />
              {t('localUsers.add')}
            </Button>
          )}
        </div>
      </div>
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-md border p-3 text-sm"
        >
          {ts(error)}
          <Button size="sm" variant="outline" onClick={fetchUsers}>
            {ts('Retry')}
          </Button>
        </div>
      )}
      {!error && (
        <div className="card-obsidian min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
            <div className="relative min-w-0 grow basis-52 @2xl:max-w-sm">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                data-testid="user-search"
                type="search"
                className="h-8 pl-8 text-xs"
                aria-label={ts('Find by username, ID or role')}
                placeholder={ts('Find by username, ID or role')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div
              className="flex flex-wrap items-center gap-1"
              role="group"
              aria-label={ts('Status')}
            >
              {filters.map(([id, label, count]) => (
                <Button
                  key={id}
                  data-testid={'user-filter-' + id}
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1.5 px-2 text-xs text-muted-foreground aria-pressed:bg-foreground aria-pressed:text-background"
                  aria-pressed={id === filter}
                  onClick={() => setFilter(id)}
                >
                  {ts(label)}{' '}
                  <span className="tabular-nums">
                    {isLoading ? '—' : count}
                  </span>
                </Button>
              ))}
            </div>
          </div>
          <Table className="text-xs @max-4xl:block [&_td]:text-xs">
            <TableHeader className="@max-4xl:sr-only">
              <TableRow>
                <TableHead className="w-[200px]">
                  <I18nText text={'Username'} />
                </TableHead>
                <TableHead>
                  <I18nText text={'Role'} />
                </TableHead>
                <TableHead>
                  <I18nText text={'Auth'} />
                </TableHead>
                <TableHead>
                  <I18nText text={'Status'} />
                </TableHead>
                <TableHead className="w-[150px]">
                  <I18nText text={'Created'} />
                </TableHead>
                <TableHead className="w-[150px]">
                  <I18nText text={'Updated'} />
                </TableHead>
                <TableHead>
                  <span className="sr-only">
                    <I18nText text={'Actions'} />
                  </span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="@max-4xl:block">
              {isLoading ? (
                <TableRow className="@max-4xl:block">
                  <TableCell
                    colSpan={7}
                    className="py-8 text-center text-muted-foreground @max-4xl:block"
                  >
                    <I18nText text={'Loading users...'} />
                  </TableCell>
                </TableRow>
              ) : visible.length === 0 ? (
                <TableRow className="@max-4xl:block">
                  <TableCell
                    colSpan={7}
                    className="py-8 text-center text-muted-foreground @max-4xl:block"
                  >
                    <div
                      className="flex flex-col items-center gap-2"
                      role="status"
                    >
                      {ts('No users found')}
                      {(query || filter !== 'all') && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setQuery('');
                            setFilter('all');
                          }}
                        >
                          {ts('Clear filters')}
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                visible.map((user) => (
                  <TableRow
                    key={user.id}
                    className="@max-4xl:grid @max-4xl:grid-cols-[minmax(0,1fr)_auto] @max-4xl:items-center @max-4xl:gap-x-2 @max-4xl:gap-y-1.5 @max-4xl:p-3 @max-4xl:[&_td]:p-0"
                  >
                    <TableCell className="font-medium">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <bdi className="[overflow-wrap:anywhere]">
                          {user.username}
                        </bdi>
                        {user.id === currentUser?.id && (
                          <Badge>{ts('(you)')}</Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="@max-4xl:col-start-1 @max-4xl:row-start-2">
                      {user.customRoleId ? (
                        <Badge
                          variant="outline"
                          className="whitespace-normal break-all"
                        >
                          {customName(user)}
                        </Badge>
                      ) : (
                        <RoleBadge
                          role={user.role}
                          workspaceAccess={user.workspaceAccess}
                        />
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground @max-4xl:col-span-2">
                      <span className="mr-2 @4xl:hidden">{ts('Auth')}</span>
                      <AuthProviderBadge
                        user={user}
                        managedRoleProviders={managedRoleProviders}
                        managedWorkspaceAccessProviders={
                          managedWorkspaceAccessProviders
                        }
                      />
                    </TableCell>
                    <TableCell className="@max-4xl:col-start-2 @max-4xl:row-start-2 @max-4xl:text-right">
                      <Badge
                        variant="outline"
                        className={
                          user.isDisabled
                            ? 'border-foreground bg-foreground text-background'
                            : ''
                        }
                      >
                        {user.isDisabled ? (
                          <Ban aria-hidden />
                        ) : (
                          <UserCheck aria-hidden />
                        )}
                        {ts(user.isDisabled ? 'Disabled' : 'Active')}
                      </Badge>
                    </TableCell>
                    {(['createdAt', 'updatedAt'] as const).map((field) => (
                      <TableCell
                        key={field}
                        className="tabular-nums text-muted-foreground @max-4xl:col-span-2"
                      >
                        <span className="mr-2 @4xl:hidden">
                          {ts(field === 'createdAt' ? 'Created' : 'Updated')}
                        </span>
                        {format(user[field])}
                      </TableCell>
                    ))}
                    <TableCell className="text-right @max-4xl:col-start-2 @max-4xl:row-start-1">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            disabled={!isAdmin}
                            data-testid={'user-actions-' + user.id}
                            aria-label={ts('Actions for {name}', {
                              name: user.username,
                            })}
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {user.id === currentUser?.id && (
                            <p className="max-w-56 border-b px-2 py-2 text-xs text-muted-foreground">
                              {ts(
                                'You cannot disable or delete your own account.'
                              )}
                            </p>
                          )}
                          <DropdownMenuItem
                            onClick={() => setEditingUser(user)}
                          >
                            <Pencil className="h-4 w-4 mr-2" />
                            <I18nText text={'Edit'} />
                          </DropdownMenuItem>
                          {isAdmin && canUsePassword(user) && (
                            <DropdownMenuItem
                              onClick={() => setResetPasswordUser(user)}
                            >
                              <Key className="h-4 w-4 mr-2" />
                              <I18nText text={'Reset password'} />
                            </DropdownMenuItem>
                          )}
                          {isAdmin &&
                            user.id !== currentUser?.id &&
                            user.id !== protectedAdmin && (
                              <DropdownMenuItem
                                onClick={() =>
                                  confirmChange(
                                    user,
                                    user.isDisabled ? 'Enable' : 'Disable'
                                  )
                                }
                              >
                                {user.isDisabled ? (
                                  <>
                                    <UserCheck className="h-4 w-4 mr-2" />
                                    <I18nText text={'Enable'} />
                                  </>
                                ) : (
                                  <>
                                    <Ban className="h-4 w-4 mr-2" />
                                    <I18nText text={'Disable'} />
                                  </>
                                )}
                              </DropdownMenuItem>
                            )}
                          <DropdownMenuItem
                            onClick={() => confirmChange(user, 'Delete')}
                            className="text-destructive"
                            disabled={
                              user.id === currentUser?.id ||
                              user.id === protectedAdmin
                            }
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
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
      )}

      {(editingUser || (creating && isAdmin)) && (
        <UserFormModal
          open
          user={editingUser ?? undefined}
          customRoles={customRoles}
          protectAccess={!!editingUser && editingUser.id === protectedAdmin}
          managedRoleProviders={managedRoleProviders}
          managedWorkspaceAccessProviders={managedWorkspaceAccessProviders}
          onClose={() => {
            setEditingUser(null);
            setCreating(false);
          }}
          onSuccess={() => {
            setEditingUser(null);
            fetchUsers();
          }}
        />
      )}

      {/* Reset Password Modal */}
      <ResetPasswordModal
        open={!!resetPasswordUser}
        user={resetPasswordUser || undefined}
        onClose={() => setResetPasswordUser(null)}
      />

      {pending && (
        <ConfirmModal
          title={ts(
            pending.action === 'Delete'
              ? 'Delete user'
              : pending.action === 'Disable'
                ? 'Disable user'
                : 'Enable user'
          )}
          buttonText={ts(pending.action)}
          visible
          dismissModal={() => {
            if (!saving) setPending(null);
          }}
          onSubmit={applyChange}
          cancelDisabled={saving}
          submitDisabled={
            saving ||
            changeError ||
            !isAdmin ||
            pending.user.id === currentUser?.id
          }
          initialFocus="cancel"
          submitOnEnter={false}
        >
          <p className="mb-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {ts('Node')} ·{' '}
            <bdi>{appBarContext.selectedRemoteNode || 'local'}</bdi>
          </p>
          <p className="text-sm [overflow-wrap:anywhere]">
            {ts(
              pending.action === 'Delete'
                ? 'Are you sure you want to delete user "{username}"? This action cannot be undone.'
                : pending.action === 'Disable'
                  ? '{username} will no longer be able to sign in.'
                  : '{username} will be able to sign in again.',
              { username: pending.user.username }
            )}
          </p>
          {changeError && (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {ts(
                'Could not change this account. Refresh the list and check its status.'
              )}
            </p>
          )}
        </ConfirmModal>
      )}
    </div>
  );
}
