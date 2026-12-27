// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  ArrowUpRight,
  FolderKanban,
  KeyRound,
  Search,
  SlidersHorizontal,
  SquareTerminal,
  UserCog,
  Users,
  Server,
  Fingerprint,
  Vault,
  Bot,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import Title from '@/components/ui/title';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useConfig } from '@/contexts/ConfigContext';
import { useProjects } from '@/contexts/ProjectContext';
import { useI18n } from '@/i18n/I18nProvider';
import React from 'react';
import { Link } from 'react-router-dom';

type AdminLink = {
  to: string;
  icon: LucideIcon;
  label: string;
  description: string;
};

type AdminSection = {
  title: string;
  links: AdminLink[];
};

function SectionLinks({
  section,
}: {
  section: AdminSection;
}): React.ReactElement {
  return (
    <section className="min-w-0 space-y-1.5">
      <h2 className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        {section.title}{' '}
        <span aria-hidden className="tabular-nums">
          {section.links.length}
        </span>
      </h2>
      <div className="grid gap-2 @xl:grid-cols-2 @4xl:grid-cols-3">
        {section.links.map((link) => (
          <Link
            key={link.to}
            to={link.to}
            className="group flex min-w-0 items-start gap-2.5 rounded-lg border border-border bg-card px-3 py-3 transition-colors hover:border-border-strong hover:bg-muted focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <span className="rounded-md bg-muted p-1.5">
              <link.icon className="size-4" aria-hidden />
            </span>
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <span className="block text-sm font-medium text-foreground">
                {link.label}
              </span>
              <span className="mt-1 block text-xs text-muted-foreground">
                {link.description}
              </span>
            </span>
            <ArrowUpRight
              aria-hidden
              className="mt-1 size-3.5 shrink-0 text-muted-foreground group-hover:text-foreground"
            />
          </Link>
        ))}
      </div>
    </section>
  );
}

export default function AdministrationPage(): React.ReactElement {
  const { setTitle, selectedRemoteNode } = React.useContext(AppBarContext);
  const { t, ts } = useI18n();
  const [query, setQuery] = React.useState('');
  const config = useConfig();
  const { enabled: projectsOn } = useProjects();

  React.useEffect(() => {
    setTitle(t('navigation.administration'));
  }, [setTitle, t]);

  const sections: AdminSection[] = [
    {
      title: t('navigation.access'),
      links: [
        ...(projectsOn
          ? [
              {
                to: '/projects',
                icon: FolderKanban,
                label: t('navigation.projects'),
                description: t('administration.projectsDescription'),
              },
            ]
          : []),
        ...(config.authMode === 'builtin'
          ? [
              {
                to: '/users',
                icon: Users,
                label: t('navigation.users'),
                description: t('administration.usersDescription'),
              },
              {
                to: '/api-keys',
                icon: KeyRound,
                label: t('navigation.apiKeys'),
                description: t('administration.apiKeysDescription'),
              },
              {
                to: '/service-accounts',
                icon: Bot,
                label: t('navigation.serviceAccounts'),
                description: t('administration.serviceAccountsDescription'),
              },
            ]
          : []),
      ],
    },
    {
      title: t('administration.security'),
      links: [
        ...(config.authMode === 'builtin' && selectedRemoteNode === 'local'
          ? [
              {
                to: '/administration/roles',
                icon: UserCog,
                label: t('administration.roles'),
                description: t('administration.rolesDescription'),
              },
              {
                to: '/administration/operations',
                icon: SlidersHorizontal,
                label: t('navigation.settings'),
                description: t('administration.operationsDescription'),
              },
              {
                to: '/sso-users',
                icon: Fingerprint,
                label: ts('SSO users'),
                description: ts('Manage sign-in access for SSO accounts.'),
              },
            ]
          : []),
        {
          to: '/profiles',
          icon: Vault,
          label: t('navigation.profilesSecrets'),
          description: t('administration.profilesDescription'),
        },
      ],
    },
    {
      title: t('navigation.infrastructure'),
      links: [
        {
          to: '/settings#remote-nodes',
          icon: Server,
          label: t('navigation.remoteNodes'),
          description: t('home.remoteNodesDescription'),
        },
        ...(config.terminalEnabled
          ? [
              {
                to: '/terminal',
                icon: SquareTerminal,
                label: t('navigation.terminal'),
                description: t('home.terminalDescription'),
              },
            ]
          : []),
      ],
    },
  ].filter((section) => section.links.length > 0);

  const terms = query.toLowerCase().trim().split(/\s+/);
  const visible = sections
    .map((section) => ({
      ...section,
      links: section.links.filter((link) => {
        const text = [section.title, link.label, link.description, link.to]
          .join(' ')
          .toLowerCase();
        return terms.every((term) => text.includes(term));
      }),
    }))
    .filter((section) => section.links.length);
  return (
    <div className="@container flex min-w-0 flex-col gap-4 pb-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Title className="text-xl">{t('navigation.administration')}</Title>
        <div className="relative w-full @xl:w-80">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-2.5 top-2 size-4 text-muted-foreground"
          />
          <Input
            type="search"
            className="h-8 pl-8 text-xs"
            value={query}
            aria-label={ts('Search administration')}
            placeholder={ts('Search administration')}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setQuery('');
            }}
          />
        </div>
      </div>
      {visible.map((section) => (
        <SectionLinks key={section.title} section={section} />
      ))}
      {!visible.length && (
        <div
          className="flex items-center justify-center gap-2 rounded-lg border border-dashed py-6 text-sm text-muted-foreground"
          role="status"
        >
          {ts('No matches')}
          <Button size="sm" variant="outline" onClick={() => setQuery('')}>
            {ts('Clear')}
          </Button>
        </div>
      )}
    </div>
  );
}
