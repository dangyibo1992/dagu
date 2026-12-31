// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  Activity,
  Bell,
  Blocks,
  BookOpen,
  ClipboardList,
  ClipboardCheck,
  FileCode2,
  CalendarDays,
  FileCog,
  FileText,
  FolderOpen,
  Folders,
  Gauge,
  GitBranch,
  History,
  KeyRound,
  Layers,
  Library,
  Monitor,
  Network,
  Package,
  Plug,
  ScrollText,
  Server,
  Settings,
  Settings2,
  SlidersHorizontal,
  SquareTerminal,
  UserCog,
  Users,
  Webhook,
} from 'lucide-react';
import * as React from 'react';
import { UserRole } from '@/api/v1/schema';
import {
  useAuth,
  useCanAccessGitSync,
  useCanAccessSystemStatus,
  useCanManageAPIKeys,
  useCanManageProfiles,
  useCanManageWebhooks,
  useCanViewAuditLogs,
  useCanViewEventLogs,
  useIsAdmin,
} from '@/contexts/AuthContext';
import { useConfig } from '@/contexts/ConfigContext';
import { useProjectRole, useProjects } from '@/contexts/ProjectContext';
import { useRemoteNode } from '@/contexts/RemoteNodeContext';
import { useI18n } from '@/i18n/I18nProvider';
import { opsPermissions } from '@/lib/authSession';
import { roleAtLeast } from '@/lib/workspaceAccess';

/** A page the current user can open from the app navigation. */
export type NavigationLink = {
  to: string;
  text: string;
  icon: React.ReactNode;
  /** Paths that also mark this link active; defaults to `to` and its children. */
  activePaths?: string[];
  /**
   * Pages reached through this link's page. The sidebar shows only this link,
   * active on any of them; the command palette lists each.
   */
  subpages?: NavigationLink[];
};

export type NavigationSection<T = NavigationLink> = {
  key: string;
  label: string;
  icon: React.ReactNode;
  items: T[];
};

/**
 * Returns the app's navigation destinations filtered by the current user's
 * permissions. Administration has its own link for admins. Sections with
 * no visible pages are omitted.
 */
export function useNavigationSections(): {
  mainItems: NavigationLink[];
  sections: NavigationSection[];
  administration?: NavigationLink;
} {
  const config = useConfig();
  const isAdmin = useIsAdmin();
  const { user } = useAuth();
  const projectRole = useProjectRole();
  const { enabled: projectsOn } = useProjects();
  const remoteNode = useRemoteNode();
  // While projects are on, these pages work on the selected project.
  const projectScopedRole =
    projectRole !== undefined ? projectRole : (user?.role ?? null);
  const canWrite =
    config.authMode !== 'builtin'
      ? config.permissions.writeDags
      : roleAtLeast(projectScopedRole, UserRole.developer);
  const canManageNotifications =
    config.authMode !== 'builtin'
      ? config.permissions.writeDags
      : roleAtLeast(projectScopedRole, UserRole.developer);
  const canAccessSystemStatus = useCanAccessSystemStatus();
  const canAccessGitSync = useCanAccessGitSync();
  const canManageWebhooks = useCanManageWebhooks();
  const canManageProfiles = useCanManageProfiles();
  const canViewEventLogs = useCanViewEventLogs();
  const canViewAuditLogs = useCanViewAuditLogs();
  const canManageAPIKeys = useCanManageAPIKeys();
  const { t } = useI18n();

  // A project grant never adds features outside a custom session's local
  // REST allowlist. Delegated users have a separate link in the sidebar.
  const permissions =
    config.authMode === 'builtin' ? opsPermissions() : undefined;
  const visible = ({ to }: NavigationLink) => {
    if (!permissions?.length) return true;
    if (to === '/calendars' && permissions.includes('calendars')) return true;
    return (
      permissions.includes('view') &&
      [
        '/',
        '/dags',
        '/dag-runs',
        '/schedule',
        '/approvals',
        '/artifacts',
        '/calendars',
      ].includes(to)
    );
  };

  const auditLink = {
    to: '/audit-logs',
    text: t('navigation.auditLogs'),
    icon: <ClipboardList size={16} />,
  };
  const mainItems: NavigationLink[] = [
    {
      to: '/',
      text: t('navigation.overview'),
      icon: <Gauge size={16} />,
      activePaths: ['/', '/dashboard', '/cockpit'],
    },
    {
      to: '/dags',
      text: t('navigation.workflows'),
      icon: <Network size={16} />,
    },
    {
      to: '/dag-runs',
      text: t('navigation.executions'),
      icon: <History size={16} />,
    },
    {
      to: '/schedule',
      text: t('navigation.schedule'),
      icon: <CalendarDays size={16} />,
    },
    { to: '/queues', text: t('navigation.queues'), icon: <Layers size={16} /> },
    {
      to: '/approvals',
      text: t('navigation.approvals'),
      icon: <ClipboardCheck size={16} />,
      activePaths: ['/approvals'],
    },
  ];

  const sections: NavigationSection<NavigationLink | false>[] = [
    {
      key: 'resources',
      label: t('navigation.resources'),
      icon: <FolderOpen size={16} />,
      items: [
        {
          to: '/artifacts',
          text: t('navigation.artifacts'),
          icon: <Package size={16} />,
        },
        {
          to: '/wiki',
          text: t('navigation.wiki'),
          icon: <BookOpen size={16} />,
        },
        // The server reads the library on this node alone.
        projectsOn &&
          remoteNode === 'local' && {
            to: '/library',
            text: t('navigation.library'),
            icon: <Library size={16} />,
          },
        {
          to: '/skills',
          text: t('navigation.skills'),
          icon: <FileText size={16} />,
        },
        canAccessGitSync && {
          to: '/git-sync',
          text: t('navigation.gitSync'),
          icon: <GitBranch size={16} />,
        },
      ],
    },
    {
      key: 'monitor',
      label: t('navigation.monitor'),
      icon: <Monitor size={16} />,
      items: [
        canAccessSystemStatus && {
          to: '/system-status',
          text: t('navigation.systemStatus'),
          icon: <Activity size={16} />,
        },
        canViewEventLogs
          ? withSubpages(
              {
                to: '/event-logs',
                text: t('navigation.events'),
                icon: <ScrollText size={16} />,
              },
              [canViewAuditLogs && auditLink]
            )
          : canViewAuditLogs && auditLink,
        canManageNotifications && {
          to: '/notifications',
          text: t('navigation.notifications'),
          icon: <Bell size={16} />,
          activePaths: [
            '/notifications',
            '/notification-rules',
            '/notification-channels',
          ],
        },
      ],
    },
    {
      key: 'configure',
      label: t('navigation.configure'),
      icon: <Settings2 size={16} />,
      items: [
        canManageProfiles && {
          to: '/profiles',
          text: t('navigation.profilesSecrets'),
          icon: <SlidersHorizontal size={16} />,
        },
        withSubpages(
          {
            to: '/integrations',
            text: t('navigation.integrations'),
            icon: <Blocks size={16} />,
          },
          [
            config.connectionsEnabled === true && {
              to: '/connections',
              text: t('navigation.connections'),
              icon: <Plug size={16} />,
            },
            canManageWebhooks && {
              to: '/webhooks',
              text: t('navigation.webhooks'),
              icon: <Webhook size={16} />,
            },
            {
              to: '/api-docs',
              text: t('navigation.apiReference'),
              icon: <FileCode2 size={16} />,
            },
          ]
        ),
        canWrite && {
          to: '/base-config',
          text: t('navigation.baseConfig'),
          icon: <FileCog size={16} />,
        },
        {
          to: '/calendars',
          text: t('navigation.calendars'),
          icon: <CalendarDays size={16} />,
        },
        {
          to: '/nodes',
          text: t('navigation.nodes'),
          icon: <Server size={16} />,
        },
        // Admins find API keys under Administration.
        !isAdmin &&
          canManageAPIKeys && {
            to: '/api-keys',
            text: t('navigation.apiKeys'),
            icon: <KeyRound size={16} />,
          },
        !isAdmin &&
          canManageAPIKeys && {
            to: '/service-accounts',
            text: t('navigation.serviceAccounts'),
            icon: <UserCog size={16} />,
          },
      ],
    },
  ];

  return {
    mainItems: mainItems.filter(visible),
    administration: isAdmin
      ? withSubpages(
          {
            to: '/administration',
            text: t('navigation.administration'),
            icon: <Settings size={16} />,
          },
          [
            projectsOn && {
              to: '/projects',
              text: t('navigation.projects'),
              icon: <Folders size={16} />,
            },
            config.authMode === 'builtin' && {
              to: '/users',
              text: t('navigation.users'),
              icon: <Users size={16} />,
            },
            config.authMode === 'builtin' && {
              to: '/api-keys',
              text: t('navigation.apiKeys'),
              icon: <KeyRound size={16} />,
            },
            config.authMode === 'builtin' && {
              to: '/service-accounts',
              text: t('navigation.serviceAccounts'),
              icon: <UserCog size={16} />,
            },
            {
              to: '/settings',
              text: t('navigation.settings'),
              icon: <Settings size={16} />,
            },
            config.terminalEnabled && {
              to: '/terminal',
              text: t('navigation.terminal'),
              icon: <SquareTerminal size={16} />,
            },
          ]
        )
      : undefined,
    sections: sections
      .map((section) => ({
        ...section,
        items: section.items.filter(
          (item): item is NavigationLink => item !== false && visible(item)
        ),
      }))
      .filter((section) => section.items.length > 0),
  };
}

/** Groups the visible pages under a link, which is active on any of them. */
function withSubpages(
  link: NavigationLink,
  pages: (NavigationLink | false)[]
): NavigationLink {
  const subpages = pages.filter(
    (page): page is NavigationLink => page !== false
  );
  return {
    ...link,
    activePaths: [link.to, ...subpages.map((page) => page.to)],
    subpages,
  };
}
