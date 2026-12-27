// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ClipboardList, History, Lock, ScrollText } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';
import { Link, matchPath, useLocation } from 'react-router-dom';
import { useHasFeature } from '@/hooks/useLicense';
import { useI18n } from '@/i18n/I18nProvider';
import { cn } from '@/lib/utils';

/**
 * Shows events, workflow actions and audit logs as tabs of one page. A lock marks
 * the audit log tab while the license does not include audit logs.
 */
export function LogTabs({ children }: { children: ReactNode }): ReactElement {
  const { pathname, search } = useLocation();
  const { t, ts } = useI18n();
  const hasAudit = useHasFeature('audit');
  const actions = new URLSearchParams(search).get('view') === 'actions';
  const tabs = [
    { to: '/event-logs', label: t('navigation.events'), Icon: ScrollText },
    {
      to: '/event-logs?view=actions',
      label: ts('Action history'),
      Icon: History,
    },
    {
      to: '/audit-logs',
      label: t('navigation.auditLogs'),
      Icon: ClipboardList,
      locked: !hasAudit,
    },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <nav
        aria-label={ts('Logs')}
        className="inline-flex max-w-full shrink-0 flex-wrap items-center self-start border-b border-border"
      >
        {tabs.map(({ to, label, Icon, locked }) => {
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
                  ? 'border-primary text-foreground [&_svg]:text-primary'
                  : 'border-transparent text-text-secondary hover:bg-muted hover:text-foreground'
              )}
            >
              <Icon className="size-4" />
              {label}
              {locked && (
                <>
                  <Lock aria-hidden className="size-3.5" />
                  <span className="sr-only">{`, ${ts('Not included')}`}</span>
                </>
              )}
            </Link>
          );
        })}
      </nav>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}
