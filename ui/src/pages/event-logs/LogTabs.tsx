// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ClipboardList, History, ScrollText } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';
import { Link, matchPath, useLocation } from 'react-router-dom';
import {
  useCanViewAuditLogs,
  useCanViewEventLogs,
} from '@/contexts/AuthContext';
import { useI18n } from '@/i18n/I18nProvider';
import { cn } from '@/lib/utils';

export function LogTabs({ children }: { children: ReactNode }): ReactElement {
  const { pathname, search } = useLocation();
  const { t, ts } = useI18n();
  const canViewAudit = useCanViewAuditLogs();
  const canViewEvents = useCanViewEventLogs();
  const actions = new URLSearchParams(search).get('view') === 'actions';
  const tabs = [
    {
      visible: canViewEvents,
      to: '/event-logs',
      label: t('navigation.events'),
      Icon: ScrollText,
    },
    {
      visible: canViewEvents,
      to: '/event-logs?view=actions',
      label: ts('Action history'),
      Icon: History,
    },
    {
      to: '/audit-logs',
      label: t('navigation.auditLogs'),
      Icon: ClipboardList,
      visible: canViewAudit,
    },
  ].filter(({ visible }) => visible);

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <nav
        aria-label={ts('Logs')}
        className="inline-flex max-w-full shrink-0 flex-wrap items-center self-start border-b border-border"
      >
        {tabs.map(({ to, label, Icon }) => {
          const active =
            matchPath(to.split('?')[0]!, pathname) !== null &&
            (to === '/audit-logs' || actions === to.includes('?view=actions'));
          return (
            <Link
              key={to}
              to={to}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-10 items-center gap-1.5 border-b-2 px-2 py-2 text-xs sm:px-4 sm:text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                active
                  ? 'border-foreground text-foreground'
                  : 'border-transparent text-text-secondary hover:bg-muted hover:text-foreground'
              )}
            >
              <Icon className="size-4" />
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}
