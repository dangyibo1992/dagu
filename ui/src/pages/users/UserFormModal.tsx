// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { useState, useContext } from 'react';
import { useConfig } from '@/contexts/ConfigContext';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useProjects } from '@/contexts/ProjectContext';
import { getSessionHeaders } from '@/lib/authHeaders';
import { components, UserAuthProvider, UserRole } from '@/api/v1/schema';
import {
  normalizeWorkspaceAccess,
  WorkspaceAccessEditor,
  WorkspaceAccessSummary,
} from '@/components/WorkspaceAccessEditor';
import {
  hasProjectAccess,
  ProjectAccessEditor,
  projectAccessOf,
  projectAccessPayload,
  type ProjectAccess,
} from '@/components/project/ProjectAccessEditor';
import { RoleBadge } from '@/components/project/RoleBadge';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { AlertCircle, Check, X } from 'lucide-react';
import { I18nText } from '@/i18n/I18nText';
import { useI18n } from '@/i18n/I18nProvider';

type User = components['schemas']['User'];
type WorkspaceAccess = components['schemas']['WorkspaceAccess'];

type UserFormModalProps = {
  open: boolean;
  user?: User;
  customRoles?: components['schemas']['LocalRole'][];
  protectAccess?: boolean;
  managedRoleProviders?: UserAuthProvider[];
  managedWorkspaceAccessProviders?: UserAuthProvider[];
  onClose: () => void;
  onSuccess: () => void;
};

const ROLES = [
  {
    value: 'admin',
    label: 'Admin',
    description: 'Full access including user management',
  },
  {
    value: 'manager',
    label: 'Manager',
    description: 'Manage workflows and runs, view project audit logs',
  },
  {
    value: 'developer',
    label: 'Developer',
    description: 'DAG create/edit/delete and execution',
  },
  { value: 'operator', label: 'Operator', description: 'DAG execution only' },
  { value: 'viewer', label: 'Viewer', description: 'Read-only access' },
] as const;

export function UserFormModal({
  open,
  user: savedUser,
  customRoles = [],
  protectAccess = false,
  managedRoleProviders = [],
  managedWorkspaceAccessProviders = [],
  onClose,
  onSuccess,
}: UserFormModalProps) {
  const { t, ts } = useI18n();
  const config = useConfig();
  const appBarContext = useContext(AppBarContext);
  const projects = useProjects();
  const creating = !savedUser;
  const user = savedUser ?? {
    username: '',
    role: UserRole.viewer,
    authProvider: UserAuthProvider.builtin,
    workspaceAccess: { all: true, grants: [] },
    projectGrants: undefined,
  };
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [customId, setCustomId] = useState(savedUser?.customRoleId ?? '');
  const roleManaged =
    !!user.authProvider && managedRoleProviders.includes(user.authProvider);
  const workspaceAccessManaged =
    !!user.authProvider &&
    managedWorkspaceAccessProviders.includes(user.authProvider);
  const authorizationManaged = roleManaged || workspaceAccessManaged;
  const managedProviderLabel =
    user.authProvider === UserAuthProvider.proxy ? ts('Proxy') : 'SSO';
  let managedBadgeLabel = ts('Workspace access managed by {provider}', {
    provider: managedProviderLabel,
  });
  if (roleManaged) {
    managedBadgeLabel = workspaceAccessManaged
      ? ts('Managed by {provider}', { provider: managedProviderLabel })
      : ts('Role managed by {provider}', { provider: managedProviderLabel });
  }

  const [username, setUsername] = useState(user.username);
  const [role, setRole] = useState<string>(user.role);
  const [workspaceAccess, setWorkspaceAccess] = useState<WorkspaceAccess>(() =>
    normalizeWorkspaceAccess(user.workspaceAccess)
  );
  const [projectAccess, setProjectAccess] = useState<ProjectAccess>(() =>
    projectAccessOf(user.role, user.workspaceAccess, user.projectGrants)
  );
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const effectiveRole = workspaceAccess.all ? role : UserRole.viewer;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setError(null);
    if (creating && password !== confirmation) {
      setError(t('setup.passwordsDoNotMatch'));
      return;
    }
    if (creating && password.length < 8) {
      setError(t('auth.passwordMinLength'));
      return;
    }

    if (projects.enabled) {
      // An edit that leaves access as saved sends none, so needs no check.
      const changed =
        Object.keys(projectAccessPayload(projectAccess, savedUser)).length > 0;
      if (
        !workspaceAccessManaged &&
        changed &&
        !hasProjectAccess(projectAccess)
      ) {
        setError(t('common.needRole'));
        return;
      }
    } else if (
      !workspaceAccessManaged &&
      !workspaceAccess.all &&
      workspaceAccess.grants.length === 0
    ) {
      setError(ts('Select at least one workspace'));
      return;
    }

    setIsLoading(true);

    try {
      const remoteNode = encodeURIComponent(
        appBarContext.selectedRemoteNode || 'local'
      );
      // Do not overwrite concurrent revocations on a rename.
      const access = projects.enabled
        ? projectAccessPayload(projectAccess, savedUser)
        : {
            role: effectiveRole === savedUser?.role ? undefined : effectiveRole,
            workspaceAccess:
              savedUser &&
              JSON.stringify(workspaceAccess) ===
                JSON.stringify(normalizeWorkspaceAccess(user.workspaceAccess))
                ? undefined
                : workspaceAccess,
            projectGrants: undefined,
          };
      const payload = {
        username,
        ...(creating && { password }),
        ...(!protectAccess &&
          customId !== (savedUser?.customRoleId ?? '') && {
            customRoleId: customId,
          }),
        ...(!protectAccess && !roleManaged && { role: access.role }),
        ...(!protectAccess &&
          !workspaceAccessManaged && {
            workspaceAccess: access.workspaceAccess,
            projectGrants: access.projectGrants,
          }),
      };
      const endpoint = `${config.apiURL}/users${savedUser ? '/' + encodeURIComponent(savedUser.id) : ''}?remoteNode=${remoteNode}`;
      const response = await fetch(endpoint, {
        method: creating ? 'POST' : 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...getSessionHeaders(),
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        if (response.status === 409) {
          setError(ts('This username is already in use.'));
          return;
        }
        throw new Error();
      }
      onSuccess();
    } catch {
      setError(
        ts(
          'Could not save this account. Check the username and access settings.'
        )
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => !isOpen && !isLoading && onClose()}
    >
      <DialogContent
        hideCloseButton={isLoading}
        className="max-h-[90dvh] overflow-y-auto sm:max-w-lg"
      >
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2 pr-6">
            <DialogTitle>
              {creating ? t('localUsers.add') : ts('Edit user')}
            </DialogTitle>
            {authorizationManaged && (
              <Badge
                variant="outline"
                className="h-auto whitespace-normal py-0.5"
              >
                {managedBadgeLabel}
              </Badge>
            )}
          </div>
          <DialogDescription className="text-xs [overflow-wrap:anywhere]">
            {ts('Node')} ·{' '}
            <bdi>{appBarContext.selectedRemoteNode || 'local'}</bdi>
            {savedUser && (
              <>
                {' '}
                · <bdi>{savedUser.username}</bdi>
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3">
          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-md border p-3 text-sm"
            >
              <AlertCircle className="h-4 w-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <fieldset
            disabled={isLoading}
            className="min-w-0 space-y-3 rounded-md border bg-muted/20 p-3"
          >
            <div className="space-y-1.5">
              <Label htmlFor="username" className="text-sm">
                <I18nText text={'Username'} />
              </Label>
              <Input
                id="username"
                maxLength={64}
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                autoComplete="off"
                className="h-9"
              />
            </div>
            {creating && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="new-password">{t('auth.password')}</Label>
                  <Input
                    className="h-9"
                    id="new-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="confirm-password">
                    {t('setup.confirmPassword')}
                  </Label>
                  <Input
                    className="h-9"
                    id="confirm-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={confirmation}
                    onChange={(e) => setConfirmation(e.target.value)}
                  />
                </div>
              </div>
            )}
          </fieldset>
          {!protectAccess &&
            (!user.authProvider ||
              user.authProvider === UserAuthProvider.builtin) &&
            (customRoles.length > 0 || !!savedUser?.customRoleId) && (
              <div className="space-y-1.5">
                <Label htmlFor="custom-role">{t('localUsers.custom')}</Label>
                <Select
                  value={customId || 'builtin'}
                  onValueChange={(id) => {
                    setCustomId(id === 'builtin' ? '' : id);
                    if (id !== 'builtin') {
                      setRole(UserRole.viewer);
                      setProjectAccess((prev) => ({
                        ...prev,
                        role: prev.role === null ? null : UserRole.viewer,
                      }));
                    }
                  }}
                >
                  <SelectTrigger id="custom-role" className="h-9 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="builtin">
                      {t('localUsers.builtin')}
                    </SelectItem>
                    {customRoles.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.name}
                      </SelectItem>
                    ))}
                    {customId &&
                      !customRoles.some((r) => r.id === customId) && (
                        <SelectItem disabled value={customId}>
                          {customId}
                        </SelectItem>
                      )}
                  </SelectContent>
                </Select>
              </div>
            )}
          {protectAccess ? (
            <RoleBadge
              role={user.role}
              workspaceAccess={user.workspaceAccess}
            />
          ) : projects.enabled ? (
            <ProjectAccessEditor
              value={projectAccess}
              onChange={setProjectAccess}
              projects={projects.projects}
              managedRoleLabel={
                customId
                  ? (customRoles.find((r) => r.id === customId)?.name ??
                    customId)
                  : undefined
              }
              managedRole={
                customId ? UserRole.viewer : roleManaged ? user.role : undefined
              }
              roleDisabled={
                roleManaged &&
                (workspaceAccessManaged || user.role !== UserRole.viewer)
              }
              grantsDisabled={workspaceAccessManaged}
            />
          ) : (
            <>
              {!customId && (
                <div className="space-y-1.5">
                  <Label htmlFor="role" className="text-sm">
                    <I18nText text={'Role'} />
                  </Label>
                  {roleManaged ? (
                    <div
                      aria-label={ts('Role managed by {provider}', {
                        provider: managedProviderLabel,
                      })}
                      className="rounded-md border border-border bg-muted/30 px-3 py-2 text-sm capitalize"
                    >
                      <I18nText text={user.role} />
                    </div>
                  ) : (
                    <Select
                      value={effectiveRole}
                      onValueChange={setRole}
                      disabled={!workspaceAccess.all}
                    >
                      <SelectTrigger
                        id="role"
                        className="min-h-9 h-auto whitespace-normal text-left"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ROLES.map((r) => (
                          <SelectItem key={r.value} value={r.value}>
                            <div className="flex flex-col">
                              <span>
                                <I18nText text={r.label} />
                              </span>
                              <span className="text-xs text-muted-foreground">
                                <I18nText text={r.description} />
                              </span>
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              )}

              {workspaceAccessManaged ? (
                <div className="space-y-1.5">
                  <Label className="text-sm">
                    <I18nText text={'Workspace Access'} />
                  </Label>
                  <WorkspaceAccessSummary
                    value={workspaceAccess}
                    workspaces={appBarContext.workspaces}
                  />
                  <p className="text-xs text-muted-foreground">
                    {ts(
                      roleManaged
                        ? 'Role and workspace access are updated by {provider} at sign-in.'
                        : 'Workspace access is updated by {provider} at sign-in.',
                      { provider: managedProviderLabel }
                    )}
                  </p>
                </div>
              ) : (
                <WorkspaceAccessEditor
                  value={workspaceAccess}
                  onChange={(next) => {
                    setWorkspaceAccess(next);
                    if (!next.all) {
                      setRole(UserRole.viewer);
                    }
                  }}
                  workspaces={appBarContext.workspaces ?? []}
                />
              )}
            </>
          )}

          <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
            <Button
              type="button"
              variant="ghost"
              disabled={isLoading}
              onClick={onClose}
            >
              <X className="h-4 w-4" />
              <I18nText text={'Cancel'} />
            </Button>
            <Button type="submit" variant="primary" disabled={isLoading}>
              <Check className="h-4 w-4" />
              {isLoading
                ? ts('Saving...')
                : creating
                  ? t('localUsers.create')
                  : ts('Update')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
