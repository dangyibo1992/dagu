// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Folders, Plus, Settings } from 'lucide-react';
import type { UserRole } from '@/api/v1/schema';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useIsAdmin } from '@/contexts/AuthContext';
import { usePageLeaveGuard, useProjects } from '@/contexts/ProjectContext';
import { useI18n } from '@/i18n/I18nProvider';
import { findProject } from '@/lib/project';
import { sidebarSelectorClass } from '@/components/sidebarSelector';
import { useSwitchProject } from './useSwitchProject';

// Every page mounts the selector. Only a request to create a project needs
// the management dialogs, even when the viewer is an administrator.
const CreateProjectDialog = React.lazy(() =>
  import('./ProjectDialogs').then((module) => ({
    default: module.CreateProjectDialog,
  }))
);

type Props = {
  collapsed?: boolean;
  /** The sidebar, or the top bar of a window too narrow for the sidebar. */
  variant?: 'sidebar' | 'header';
  /** Called when an item opens another page, as to close the menu it is in. */
  onNavigate?: () => void;
};

const PROJECTS_PATH = '/projects';
// The values of the admin's items. A project name starts with a letter or
// digit, so neither names a project.
const NEW_PROJECT = ':new';
const MANAGE_PROJECTS = ':manage';

const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  manager: 'Manager',
  developer: 'Developer',
  operator: 'Operator',
  viewer: 'Viewer',
};

// A word starts with a letter or digit, and keeps the marks of its letters.
const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu;
// A letter with the marks that follow it, such as an accent or a vowel sign.
const LETTER = /\P{M}\p{M}*/gu;

/**
 * Up to two letters that stand for a project name in the icon rail: the
 * first letters of its first two words, or the first two of a single word.
 */
function initials(name: string): string {
  // Upper case first, since a letter such as ß becomes two.
  const words = name.toLocaleUpperCase().match(WORD) ?? [];
  const letters =
    words.length > 1
      ? words.slice(0, 2).map((word) => word.match(LETTER)?.[0] ?? '')
      : (words[0]?.match(LETTER) ?? []).slice(0, 2);
  return letters.join('');
}

/**
 * The selector of the project the pages show. It lists the projects the user
 * can see by display name, and shows only when there is more than one. An
 * admin always has it, with items to create a project and to open the
 * projects page. The expanded sidebar says why when the list fails or holds
 * none.
 */
export function ProjectSelector({
  collapsed = false,
  variant = 'sidebar',
  onNavigate,
}: Props): React.ReactElement | null {
  const { t, ts } = useI18n();
  const descriptionId = React.useId();
  const isAdmin = useIsAdmin();
  const navigate = useNavigate();
  const { projects, project, loaded, error, refresh } = useProjects();
  const switchProject = useSwitchProject();
  const guardLeave = usePageLeaveGuard();
  const [creating, setCreating] = React.useState(false);
  // Whether the list is open.
  const open = React.useRef(false);
  // The admin's item chosen in the list. It runs once the list has closed
  // and given focus back to the selector, so that a dialog it opens keeps
  // the focus and gives it back there.
  const chosen = React.useRef<string | null>(null);
  // The project created here. The switch waits until the list read again
  // holds it, since the selection gives way to another project until then.
  const created = React.useRef<string | null>(null);
  const compact = collapsed || variant === 'header';

  React.useEffect(() => {
    const name = created.current;
    if (!name || !findProject(projects, name)) return;
    created.current = null;
    switchProject(name);
  }, [projects, switchProject]);

  const choose = (value: string) => {
    if (value !== NEW_PROJECT && value !== MANAGE_PROJECTS) {
      switchProject(value);
      return;
    }
    // Typing on the closed selector picks an item without opening it; an
    // admin's item runs only from the open list.
    if (open.current) chosen.current = value;
  };
  const openChange = (next: boolean) => {
    open.current = next;
  };
  const runChosen = () => {
    const item = chosen.current;
    chosen.current = null;
    if (item === NEW_PROJECT) {
      setCreating(true);
    } else if (item === MANAGE_PROJECTS) {
      // The page leaves, so a page with a draft asks first.
      guardLeave(() => {
        navigate(PROJECTS_PATH);
        onNavigate?.();
      });
    }
  };

  if (error) {
    if (compact) return null;
    return (
      <div role="alert" className="px-2 text-xs text-destructive">
        {t('common.projectsFailed', { message: error.message })}{' '}
        <button type="button" className="underline" onClick={refresh}>
          {t('common.retry')}
        </button>
      </div>
    );
  }
  if (loaded && projects.length === 0) {
    if (compact) return null;
    return (
      <p role="alert" className="px-2 text-xs text-muted-foreground">
        {t('common.noProjects')}
      </p>
    );
  }
  if (projects.length === 0 || (!isAdmin && projects.length === 1)) {
    return null;
  }

  const selected = projects.find((item) => item.name === project);
  const label = selected?.displayName ?? project;
  // A display name can identify multiple projects. Use the unique project
  // name in compact controls and keyboard typeahead for those entries.
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { displayName } of projects) {
    if (seen.has(displayName)) duplicates.add(displayName);
    seen.add(displayName);
  }
  const ambiguous = duplicates.has(label);
  const title = ambiguous ? `${label} (${project})` : label;
  const currentLabel = ambiguous ? project : label;
  const description = selected
    ? `${title} · ${ts(ROLE_LABELS[selected.role])}`
    : title;
  const options = (
    <SelectContent
      align={variant === 'header' ? 'center' : 'start'}
      collisionPadding={8}
      className="w-80 max-w-[calc(100vw-1rem)]"
      onCloseAutoFocus={runChosen}
    >
      {projects.map((item, index) => {
        const duplicate = duplicates.has(item.displayName);
        const showName = item.name !== item.displayName;
        const labelId = `${descriptionId}-label-${index}`;
        const roleId = `${descriptionId}-role-${index}`;
        const nameId = `${descriptionId}-name-${index}`;
        return (
          <SelectItem
            key={item.name}
            value={item.name}
            textValue={duplicate ? item.name : item.displayName}
            aria-labelledby={
              duplicate && showName ? `${labelId} ${nameId}` : labelId
            }
            aria-describedby={
              showName && !duplicate ? `${nameId} ${roleId}` : roleId
            }
            className="py-2 pl-2.5 data-[state=checked]:bg-muted/60 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring [&>span:last-child]:min-w-0 [&>span:last-child]:flex-1"
          >
            <span className="min-w-0 flex-1">
              <span
                id={labelId}
                className="block text-sm font-medium [overflow-wrap:anywhere]"
              >
                {item.displayName}
              </span>
              {showName && (
                <span
                  id={nameId}
                  className="block font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]"
                >
                  {item.name}
                </span>
              )}
            </span>
            <span
              id={roleId}
              className="shrink-0 rounded border border-border px-1.5 py-0.5 text-xs text-muted-foreground"
            >
              {ts(ROLE_LABELS[item.role])}
            </span>
          </SelectItem>
        );
      })}
      {isAdmin && (
        <>
          <SelectSeparator />
          <SelectItem value={NEW_PROJECT}>
            <Plus />
            {t('common.newProject')}
          </SelectItem>
          <SelectItem value={MANAGE_PROJECTS}>
            <Settings />
            {t('common.manageProjects')}
          </SelectItem>
        </>
      )}
    </SelectContent>
  );
  const dialog = isAdmin && creating && (
    <React.Suspense fallback={<span role="status">{ts('Loading...')}</span>}>
      <CreateProjectDialog
        open
        projects={projects}
        onClose={() => setCreating(false)}
        onCreated={(next) => {
          setCreating(false);
          created.current = next.name;
          refresh();
        }}
      />
    </React.Suspense>
  );
  if (variant === 'header') {
    return (
      <>
        <Select
          value={project}
          onValueChange={choose}
          onOpenChange={openChange}
        >
          <SelectTrigger
            aria-label={t('common.project')}
            aria-description={description}
            title={title}
            className="h-7 max-w-full gap-1 border-transparent bg-transparent px-1.5 text-xs text-inherit shadow-none hover:border-transparent hover:bg-muted"
          >
            <Folders size={14} className="text-current" />
            <span className="min-w-0 truncate">
              <SelectValue>{currentLabel}</SelectValue>
            </span>
          </SelectTrigger>
          {options}
        </Select>
        {dialog}
      </>
    );
  }
  return (
    <div className="px-1">
      <Select value={project} onValueChange={choose} onOpenChange={openChange}>
        <SelectTrigger
          aria-label={t('common.project')}
          className={sidebarSelectorClass(collapsed)}
          aria-description={description}
          title={title}
        >
          {collapsed ? (
            <span className="flex size-6 items-center justify-center rounded-md bg-sidebar-active text-[10px] font-semibold leading-none">
              {initials(currentLabel) || initials(project)}
            </span>
          ) : (
            <div className="flex min-w-0 items-center gap-2.5">
              <Folders size={16} className="shrink-0" />
              <span className="min-w-0 truncate">
                <SelectValue>{currentLabel}</SelectValue>
              </span>
            </div>
          )}
        </SelectTrigger>
        {options}
      </Select>
      {dialog}
    </div>
  );
}
