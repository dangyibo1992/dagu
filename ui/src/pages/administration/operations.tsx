// SPDX-License-Identifier: GPL-3.0-or-later
import Title from '@/components/ui/title';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useConfig } from '@/contexts/ConfigContext';
import { useI18n } from '@/i18n/I18nProvider';
import OperationsSettings from '@/pages/settings/operations';
import React from 'react';
import { Link, Navigate } from 'react-router-dom';

export default function OperationsPage({
  roles = false,
}: {
  roles?: boolean;
}): React.ReactElement {
  const config = useConfig();
  const { setTitle, selectedRemoteNode } = React.useContext(AppBarContext);
  const { t } = useI18n();

  React.useEffect(() => {
    setTitle(t('navigation.settings'));
  }, [setTitle, t]);

  if (config.authMode !== 'builtin' || selectedRemoteNode !== 'local') {
    return <Navigate to="/administration" replace />;
  }

  return (
    <div
      id="operations"
      className="flex w-full min-w-0 max-w-5xl flex-col gap-4 pb-8"
    >
      <Title>{t('navigation.settings')}</Title>
      <nav className="flex flex-wrap gap-4 text-sm underline">
        <Link to="/administration">{t('navigation.administration')}</Link>
        <Link to="/users">{t('navigation.users')}</Link>
        {config.gitSyncEnabled && <Link to="/git-sync">Git Sync</Link>}
      </nav>
      <OperationsSettings
        key={String(roles)}
        initialTab={roles ? 'roles' : 'oidc'}
        basePath={config.basePath}
      />
    </div>
  );
}
