// SPDX-License-Identifier: GPL-3.0-or-later
import Title from '@/components/ui/title';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useConfig } from '@/contexts/ConfigContext';
import { useLeaveGuardHost } from '@/contexts/LeaveGuardHostContext';
import { useLeaveGuardLinks } from '@/features/workflow-workspace/settings/useLeaveGuardLinks';
import { useSettingsLeaveGuard } from '@/features/workflow-workspace/settings/useSettingsLeaveGuard';
import { useI18n } from '@/i18n/I18nProvider';
import OperationsSettings from '@/pages/settings/operations';
import React from 'react';
import { Link, Navigate, useHref } from 'react-router-dom';

export default function OperationsPage({
  roles = false,
}: {
  roles?: boolean;
}): React.ReactElement {
  const config = useConfig();
  const { setTitle, selectedRemoteNode } = React.useContext(AppBarContext);
  const { t } = useI18n();
  const { setDirty, guard, atRisk, confirmDialog } = useSettingsLeaveGuard();
  const register = useLeaveGuardHost()?.register;
  const baseHref = useHref(
    roles ? '/administration/roles' : '/administration/operations'
  );
  const onDirtyChange = React.useCallback(
    (dirty: boolean) => setDirty('page', dirty),
    [setDirty]
  );
  React.useEffect(() => register?.(guard), [register, guard]);
  useLeaveGuardLinks({ dirty: atRisk, baseHref, guard });

  React.useEffect(() => {
    setTitle(t('administration.integrations'));
  }, [setTitle, t]);

  if (config.authMode !== 'builtin' || selectedRemoteNode !== 'local') {
    return <Navigate to="/administration" replace />;
  }

  return (
    <div
      id="operations"
      className="flex w-full min-w-0 max-w-6xl flex-col gap-4 pb-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Title className="text-xl">{t('administration.integrations')}</Title>
        <nav
          aria-label={t('navigation.administration')}
          className="flex flex-wrap gap-1 rounded-lg border bg-muted/50 p-1 text-xs text-muted-foreground [&>a]:rounded-md [&>a]:px-2 [&>a]:py-1 [&>a:hover]:bg-card [&>a:hover]:text-foreground [&>a:focus-visible]:ring-2"
        >
          <Link to="/administration">{t('navigation.administration')}</Link>
          <Link to="/users">{t('navigation.users')}</Link>
          {config.gitSyncEnabled && (
            <Link to="/git-sync">{t('navigation.gitSync')}</Link>
          )}
        </nav>
      </div>
      <OperationsSettings
        key={String(roles)}
        initialTab={roles ? 'roles' : 'oidc'}
        basePath={config.basePath}
        onDirtyChange={onDirtyChange}
      />
      {confirmDialog}
    </div>
  );
}
