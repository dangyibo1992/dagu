import { opsPermissions } from '@/lib/authSession';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { RemoteNodesFeedback } from '@/components/RemoteNodesFeedback';
import { sidebarSelectorClass } from '@/components/sidebarSelector';
import { UserMenu } from '@/components/UserMenu';
import { useAuth } from '@/contexts/AuthContext';
import { useConfig } from '@/contexts/ConfigContext';
import { cn } from '@/lib/utils';
import { getResponsiveTitleClass } from '@/lib/text-utils';
import { roleAtLeast } from '@/lib/workspaceAccess';
import { defaultWorkspaceSelection } from '@/lib/workspace';
import {
  ConnectionAttentionNotificationConnection,
  UserRole,
  ViewSpecType,
} from '@/api/v1/schema';
import {
  viewMatchesScope,
  viewScopeForSelection,
} from '@/features/views/viewScope';
import {
  ChevronRight,
  ClipboardCheck,
  Globe,
  GripVertical,
  LayoutGrid,
  PanelLeft,
  PanelLeftClose,
  Pin,
  Search,
  Star,
  Users,
} from 'lucide-react';
import * as React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AppBarContext } from './contexts/AppBarContext';
import { useViews } from '@/hooks/useViews';
import { useUserPreferences } from './contexts/UserPreference';
import { ThemeSelector } from './components/ThemeSelector';
import { WorkspaceSelector } from './components/workspace/WorkspaceSelector';
import { ProjectSelector } from './components/project/ProjectSelector';
import { useProjects } from './contexts/ProjectContext';
import { LanguageSelector } from './components/LanguageSelector';
import { WorkspaceDeprecationNotice } from './components/WorkspaceDeprecationNotice';
import { useI18n } from './i18n/I18nProvider';
import {
  type NavigationLink,
  type NavigationSection,
  useNavigationSections,
} from './hooks/useNavigationSections';
import { useScrollFade } from './hooks/useScrollFade';
import { useConnectionAttention } from '@/hooks/useConnectionAttention';
import {
  useCommandPaletteShortcut,
  useCommandPalette,
} from './components/command-palette/CommandPaletteProvider';

// The Integrations item shows a badge, and opens Connections, while a
// connection needs reconnecting or its sign-in ends within two days.
const INTEGRATIONS_PATH = '/integrations';
const CONNECTIONS_PATH = '/connections';
const NOTIFICATIONS_PATH = '/notifications';
const NOTIFICATION_CHANNELS_PATH = '/notification-channels';

type NavItemProps = {
  to: string;
  icon?: React.ReactNode;
  text: string;
  isOpen: boolean;
  onClick?: () => void;
  activePaths?: string | string[];
  reorderable?: boolean;
  suppressActive?: boolean;
  pinned?: boolean;
  onTogglePin?: () => void;
  /**
   * The rail uses a dot, and the expanded menu shows the visible count.
   * The title tells why, and a screen reader hears the label after the
   * item's text.
   */
  badge?: { title: string; label: string; count: number; warning?: boolean };
};

type SidebarLink = NavigationLink & {
  /** The page path stays the same when a badge changes the destination. */
  navKey: string;
  badge?: NavItemProps['badge'];
  suppressActive?: boolean;
};

type MainListItemsProps = {
  isOpen?: boolean;
  onNavItemClick?: () => void;
  onToggle?: () => void;
  customColor?: boolean;
  /** Leaves the title and collapse toggle to a container that has its own. */
  hideHeader?: boolean;
};

const DEFAULT_TITLE = 'Dagu';

function getTitleInitial(title: string): string {
  return Array.from(title.trim())[0]?.toUpperCase() ?? 'D';
}

const sidebarItemBaseClassName =
  'transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring';

const sidebarRowClassName =
  'flex h-9 items-center gap-2.5 rounded-md px-2 text-sm text-sidebar-foreground [[data-density=compact]_&]:h-8';

const sidebarItemClassName = cn(
  sidebarItemBaseClassName,
  'hover:bg-sidebar-hover hover:text-sidebar-accent-foreground active:bg-sidebar-active'
);

const sidebarItemActiveClassName = cn(
  sidebarItemBaseClassName,
  'bg-sidebar-active font-semibold text-sidebar-accent-foreground [&_svg]:stroke-[2.25]'
);

function NavGroup({
  label,
  isOpen,
  children,
}: {
  label: string;
  isOpen: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        'space-y-0.5',
        !isOpen && 'border-t border-sidebar-border pt-2'
      )}
    >
      {isOpen && (
        <div
          aria-hidden="true"
          className="truncate px-3 pb-1 text-xs font-medium text-muted-foreground"
        >
          {label}
        </div>
      )}
      {children}
    </div>
  );
}

function AttentionCount({
  badge,
}: {
  badge: NonNullable<NavItemProps['badge']>;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'ml-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-semibold tabular-nums',
        badge.warning
          ? 'bg-warning text-warning-foreground'
          : 'bg-error text-destructive-foreground'
      )}
    >
      {badge.count}
    </span>
  );
}

function uniqueRemoteNodes(nodes: string[]): string[] {
  return [...new Set(nodes.map((node) => node.trim()).filter(Boolean))];
}

type RemoteNodeSelectContentProps = {
  nodes: string[];
};

function RemoteNodeSelectContent({
  nodes,
}: RemoteNodeSelectContentProps): React.ReactElement {
  const uniqueNodes = uniqueRemoteNodes(nodes);
  return (
    <SelectContent>
      {uniqueNodes.map((node) => (
        <SelectItem key={node} value={node}>
          {node}
        </SelectItem>
      ))}
    </SelectContent>
  );
}

function NavIcon({
  icon,
  badge,
}: Pick<NavItemProps, 'icon' | 'badge'>): React.ReactElement {
  return (
    <span className="relative shrink-0">
      {icon}
      {badge && (
        <span
          aria-hidden="true"
          className={cn(
            'absolute -right-1 -top-1 size-2 rounded-full',
            badge.warning ? 'bg-warning' : 'bg-error'
          )}
        />
      )}
    </span>
  );
}

function isPageActive(
  location: ReturnType<typeof useLocation>,
  { activePaths, to }: Pick<NavItemProps, 'activePaths' | 'to'>
): boolean {
  return activePaths
    ? isBasePathActive(location, activePaths)
    : isNavTargetActive(location, to);
}

function NavItem({
  to,
  icon,
  text,
  isOpen,
  onClick,
  activePaths,
  reorderable = false,
  suppressActive = false,
  badge,
  pinned,
  onTogglePin,
}: NavItemProps): React.ReactElement {
  const location = useLocation();
  const { t } = useI18n();
  const isActive =
    !suppressActive && isPageActive(location, { activePaths, to });
  const pinLabel = onTogglePin
    ? t(pinned ? 'navigation.unpinPage' : 'navigation.pinPage', { page: text })
    : undefined;

  const linkClassName = cn(
    sidebarRowClassName,
    'group relative',
    isOpen && onTogglePin && 'pr-8',
    reorderable && 'cursor-grab active:cursor-grabbing',
    isActive ? sidebarItemActiveClassName : sidebarItemClassName
  );

  return (
    <div className="group/row relative px-1">
      <Link
        to={to}
        onClick={onClick}
        className={linkClassName}
        aria-current={isActive ? 'page' : undefined}
        draggable={reorderable ? false : undefined}
        aria-description={
          reorderable ? t('navigation.reorderBookmark') : undefined
        }
        aria-keyshortcuts={
          reorderable ? 'Alt+ArrowUp Alt+ArrowDown' : undefined
        }
        title={
          badge?.title ??
          (isOpen && reorderable ? t('navigation.reorderBookmark') : text)
        }
      >
        {icon && <NavIcon icon={icon} badge={isOpen ? undefined : badge} />}
        <span
          className={cn(
            isOpen ? 'truncate' : 'sr-only',
            !isActive && 'font-medium'
          )}
        >
          {text}
        </span>
        {badge && isOpen && <AttentionCount badge={badge} />}
        {badge && <span className="sr-only">{badge.label}</span>}
        {reorderable && isOpen && (
          <GripVertical
            size={14}
            aria-hidden="true"
            className="ml-auto shrink-0 opacity-0 group-hover:opacity-60 group-focus-visible:opacity-60"
          />
        )}
      </Link>
      {isOpen && onTogglePin && (
        <button
          type="button"
          onClick={onTogglePin}
          aria-label={pinLabel}
          title={pinLabel}
          className={cn(
            'absolute right-1.5 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded text-sidebar-foreground hover:bg-sidebar-hover focus-visible:ring-1 focus-visible:ring-sidebar-ring',
            'group-hover/row:opacity-100 group-focus-within/row:opacity-100',
            'opacity-60',
            !pinned && '[@media(hover:hover)]:opacity-0'
          )}
        >
          <Pin size={14} fill={pinned ? 'currentColor' : 'none'} />
        </button>
      )}
    </div>
  );
}

function SidebarGroup({
  section,
  isOpen,
  onNavItemClick,
  onPin,
}: MainListItemsProps & {
  section: NavigationSection<SidebarLink>;
  onPin: (path: string) => void;
}): React.ReactElement {
  const { icon, items, label, key } = section;
  const location = useLocation();
  const { preferences, updatePreference } = useUserPreferences();
  const { expandedNavSections } = preferences;
  const active = items.some((item) => isPageActive(location, item));
  // Following a deep link must not change the user's saved groups.
  const [closedAt, setClosedAt] = React.useState<string>();
  const expanded =
    expandedNavSections.includes(key) || (active && closedAt !== location.key);
  const badge =
    isOpen && expanded ? undefined : items.find((item) => item.badge)?.badge;

  function toggle() {
    setClosedAt(expanded ? location.key : undefined);
    updatePreference(
      'expandedNavSections',
      expanded
        ? expandedNavSections.filter((name) => name !== key)
        : [...expandedNavSections, key]
    );
  }

  const trigger = (
    <button
      type="button"
      aria-label={label}
      {...(isOpen && { 'aria-expanded': expanded, onClick: toggle })}
      aria-description={badge?.title}
      title={badge?.title ?? (isOpen ? undefined : label)}
      className={cn(
        sidebarRowClassName,
        'w-full font-medium data-[state=open]:bg-sidebar-active',
        active && (!isOpen || !expanded)
          ? sidebarItemActiveClassName
          : sidebarItemClassName
      )}
    >
      <NavIcon icon={icon} badge={isOpen ? undefined : badge} />
      {isOpen && (
        <>
          <span className="truncate">{label}</span>
          {badge && <AttentionCount badge={badge} />}
          <ChevronRight
            size={14}
            className={cn(
              'shrink-0 opacity-60 transition-transform',
              !badge && 'ml-auto',
              expanded && 'rotate-90'
            )}
          />
        </>
      )}
    </button>
  );

  if (!isOpen) {
    return (
      <div className="px-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
          <DropdownMenuContent
            side="right"
            align="start"
            sideOffset={10}
            className="max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto"
          >
            {items.map((item) => (
              <DropdownMenuItem key={item.navKey} asChild>
                <Link
                  to={item.to}
                  className="gap-2 aria-[current=page]:text-primary"
                  title={item.badge?.title}
                  aria-current={
                    !item.suppressActive && isPageActive(location, item)
                      ? 'page'
                      : undefined
                  }
                >
                  <NavIcon icon={item.icon} badge={item.badge} />
                  {item.text}
                  {item.badge && (
                    <span className="sr-only">{item.badge.label}</span>
                  )}
                </Link>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  }

  return (
    <div role="group" aria-label={label}>
      <div className="px-1">{trigger}</div>
      {expanded && (
        <div className="ml-5 mt-0.5 space-y-0.5 border-l border-sidebar-border pl-1">
          {items.map((item) => (
            <NavItem
              key={item.navKey}
              {...item}
              isOpen
              onClick={onNavItemClick}
              onTogglePin={() => onPin(item.navKey)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function CommandPaletteTrigger({
  isOpen,
  customColor,
}: {
  isOpen: boolean;
  customColor: boolean;
}): React.ReactElement {
  const { open } = useCommandPalette();
  const { ts } = useI18n();
  const shortcut = useCommandPaletteShortcut();

  return (
    <div className="px-1">
      <button
        type="button"
        onClick={open}
        aria-label={ts('Search...')}
        aria-keyshortcuts={shortcut.keys}
        title={isOpen ? undefined : `${ts('Search...')} (${shortcut.label})`}
        className={cn(
          'flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-sm text-sidebar-foreground transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring',
          isOpen && !customColor
            ? 'border border-sidebar-border bg-card shadow-xs hover:border-border-strong'
            : 'hover:bg-sidebar-hover'
        )}
      >
        <Search size={16} className="shrink-0" />
        {isOpen && (
          <>
            <span className="truncate">{ts('Search...')}</span>
            <kbd className="ml-auto rounded border border-sidebar-border px-1.5 font-sans text-[11px] leading-4">
              {shortcut.label}
            </kbd>
          </>
        )}
      </button>
    </div>
  );
}

function PinnedViewItems({
  items,
  remoteNode,
  isOpen,
  onNavItemClick,
}: MainListItemsProps & {
  items: (Pick<NavItemProps, 'to' | 'text' | 'icon'> & { id: string })[];
  remoteNode: string;
}): React.ReactElement {
  const { preferences, updatePreference } = useUserPreferences();
  const [draggedId, setDraggedId] = React.useState<string | null>(null);
  const [dropId, setDropId] = React.useState<string | null>(null);
  const storedOrder = preferences.pinnedViewOrder?.[remoteNode];
  const order = [
    ...new Set([
      ...(Array.isArray(storedOrder) ? storedOrder : []),
      ...items.map((item) => item.id),
    ]),
  ];
  const sortedItems = [...items].sort(
    (a, b) => order.indexOf(a.id) - order.indexOf(b.id)
  );

  function moveItem(fromId: string, toId: string): void {
    const ids = sortedItems.map((item) => item.id);
    const from = ids.indexOf(fromId);
    const to = ids.indexOf(toId);
    if (from < 0 || to < 0 || from === to) {
      return;
    }
    ids.splice(from, 1);
    ids.splice(to, 0, fromId);
    const visibleIds = new Set(ids);
    let index = 0;
    updatePreference('pinnedViewOrder', {
      ...preferences.pinnedViewOrder,
      // Preserve the positions of bookmarks hidden by the workspace filter.
      [remoteNode]: order.map((id) =>
        visibleIds.has(id) ? ids[index++]! : id
      ),
    });
  }

  function clearDrag(): void {
    setDraggedId(null);
    setDropId(null);
  }

  return (
    <>
      {sortedItems.map((item, index) => (
        <div
          key={item.id}
          draggable
          className={cn(
            'relative cursor-grab active:cursor-grabbing',
            draggedId === item.id && 'opacity-50',
            dropId === item.id &&
              draggedId !== item.id &&
              'after:absolute after:inset-x-1 after:h-0.5 after:bg-sidebar-primary',
            dropId === item.id &&
              (sortedItems.findIndex((item) => item.id === draggedId) < index
                ? 'after:bottom-0'
                : 'after:top-0')
          )}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', item.id);
            setDraggedId(item.id);
          }}
          onDragOver={(event) => {
            if (draggedId === null) {
              return;
            }
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            setDropId(item.id);
          }}
          onDragLeave={(event) => {
            if (
              !event.currentTarget.contains(event.relatedTarget as Node | null)
            ) {
              setDropId(null);
            }
          }}
          onDrop={(event) => {
            if (draggedId !== null) {
              event.preventDefault();
              moveItem(draggedId, item.id);
            }
            clearDrag();
          }}
          onDragEnd={clearDrag}
          onKeyDown={(event) => {
            if (
              !event.altKey ||
              !['ArrowUp', 'ArrowDown'].includes(event.key)
            ) {
              return;
            }
            event.preventDefault();
            const target =
              sortedItems[index + (event.key === 'ArrowUp' ? -1 : 1)];
            if (target) {
              moveItem(item.id, target.id);
            }
          }}
        >
          <NavItem
            {...item}
            isOpen={isOpen ?? false}
            onClick={onNavItemClick}
            reorderable
          />
        </div>
      ))}
    </>
  );
}

function isNavTargetActive(
  location: ReturnType<typeof useLocation>,
  target: string
): boolean {
  const [targetWithoutHash = '', targetHash] = target.split('#');
  const [targetPath, targetSearch] = targetWithoutHash.split('?');
  if (targetHash) {
    return (
      location.pathname === targetPath && location.hash === `#${targetHash}`
    );
  }
  const pathMatches =
    location.pathname === targetPath ||
    (targetPath !== '/' && location.pathname.startsWith(targetPath + '/'));
  if (!pathMatches) {
    return false;
  }
  if (targetSearch) {
    if (location.pathname !== targetPath) {
      return false;
    }
    const expected = new URLSearchParams(targetSearch);
    const actual = new URLSearchParams(location.search);
    return [...expected].every(([key, value]) => actual.get(key) === value);
  }
  return true;
}

function isBasePathActive(
  location: ReturnType<typeof useLocation>,
  basePath: string | string[]
): boolean {
  const paths = Array.isArray(basePath) ? basePath : [basePath];
  return paths.some((path) => {
    if (path.includes('#')) {
      return isNavTargetActive(location, path);
    }
    if (path === '/') {
      return location.pathname === '/';
    }
    return (
      location.pathname === path ||
      location.pathname.startsWith(path + '/') ||
      (path.endsWith('-') && location.pathname.startsWith(path))
    );
  });
}

export const mainListItems = React.forwardRef<
  HTMLDivElement,
  MainListItemsProps
>(function MainListItems(
  {
    isOpen = false,
    onNavItemClick,
    onToggle,
    customColor = false,
    hideHeader = false,
  },
  ref
) {
  const config = useConfig();
  const { user } = useAuth();
  const appBar = React.useContext(AppBarContext);
  const location = useLocation();
  const { views: kanbanViews } = useViews();
  const { views: workflowViews } = useViews(ViewSpecType.workflow);
  const { views: runViews } = useViews(ViewSpecType.run);
  const { views: artifactViews } = useViews(ViewSpecType.artifact);
  const workflowViewScope = viewScopeForSelection(appBar.workspaceSelection);
  const pinnedKanbanViews = kanbanViews.filter((view) => view.pinned);
  const pinnedRunViews = runViews.filter(
    (view) => view.pinned && viewMatchesScope(view, workflowViewScope)
  );
  const pinnedWorkflowViews = workflowViews.filter(
    (view) => view.pinned && viewMatchesScope(view, workflowViewScope)
  );
  const pinnedArtifactViews = artifactViews.filter(
    (view) => view.pinned && viewMatchesScope(view, workflowViewScope)
  );
  const activeViewId = new URLSearchParams(location.search).get('view');
  const isPinnedWorkflowViewActive =
    location.pathname === '/dags' &&
    pinnedWorkflowViews.some((view) => view.id === activeViewId);
  const isPinnedRunViewActive =
    location.pathname === '/dag-runs' &&
    pinnedRunViews.some((view) => view.id === activeViewId);
  const isPinnedArtifactViewActive =
    location.pathname === '/artifacts' &&
    pinnedArtifactViews.some((view) => view.id === activeViewId);
  const canWrite =
    config.authMode !== 'builtin'
      ? config.permissions.writeDags
      : roleAtLeast(user?.role ?? null, UserRole.developer);
  const { enabled: projectsOn } = useProjects();
  const { t, ts } = useI18n();
  const navigation = useNavigationSections();
  const { preferences, updatePreference } = useUserPreferences();
  const { pinnedPages } = preferences;
  const pinnedViewActive: Record<string, boolean> = {
    '/dags': isPinnedWorkflowViewActive,
    '/dag-runs': isPinnedRunViewActive,
    '/artifacts': isPinnedArtifactViewActive,
  };
  // The approval center is a primary page next to Executions; it reuses the
  // existing run permissions, so it needs no extra gate here.
  const mainItems = [
    ...navigation.mainItems.map((item) => ({
      ...item,
      suppressActive: pinnedViewActive[item.to] ?? false,
    })),
    {
      to: '/approvals',
      text: t('navigation.approvals'),
      icon: <ClipboardCheck size={16} />,
      activePaths: ['/approvals'],
    },
  ];
  const attention = useConnectionAttention();
  // The badge names each reason with its count. The link opens the first
  // workspace, which holds a connection to reconnect when there is one.
  const attentionReasons = (
    [
      {
        count: attention.needsReconnect,
        title: 'navigation.connectionsNeedReconnect',
        label: 'navigation.needReconnectSuffix',
      },
      {
        count: attention.refreshTokenExpiring,
        title: 'navigation.connectionsSignInEnding',
        label: 'navigation.signInEndingSuffix',
      },
    ] as const
  ).filter((reason) => reason.count > 0);
  const integrationsItem: Partial<Pick<NavItemProps, 'to' | 'badge'>> =
    attentionReasons.length > 0
      ? {
          to: `${CONNECTIONS_PATH}?${new URLSearchParams({ workspace: attention.workspaces[0] ?? '' })}`,
          badge: {
            count: attention.needsReconnect + attention.refreshTokenExpiring,
            title: attentionReasons
              .map((reason) => t(reason.title, { count: reason.count }))
              .join('\n'),
            label: attentionReasons
              .map((reason) => t(reason.label, { count: reason.count }))
              .join(''),
            // An ending sign-in alone is a warning, as on the page.
            warning: attention.needsReconnect === 0,
          },
        }
      : {};
  // The notification connection belongs to no workspace, so the
  // Notifications item carries its badge and opens the page that manages it.
  const notificationTitle =
    attention.notificationConnection ===
    ConnectionAttentionNotificationConnection.needs_reconnect
      ? ts('The notification connection needs reconnecting.')
      : attention.notificationConnection ===
          ConnectionAttentionNotificationConnection.refresh_token_expiring
        ? ts(
            'The notification connection’s sign-in ends within two days or has ended.'
          )
        : null;
  const notificationsItem: Partial<Pick<NavItemProps, 'to' | 'badge'>> =
    notificationTitle
      ? {
          to: NOTIFICATION_CHANNELS_PATH,
          badge: {
            count: 1,
            title: notificationTitle,
            label: `. ${notificationTitle}`,
            warning:
              attention.notificationConnection !==
              ConnectionAttentionNotificationConnection.needs_reconnect,
          },
        }
      : {};
  const navSections = navigation.sections.map((section) => ({
    ...section,
    items: section.items.map(
      (item): SidebarLink => ({
        ...item,
        navKey: item.to,
        suppressActive: pinnedViewActive[item.to],
        ...(item.to === INTEGRATIONS_PATH && integrationsItem),
        ...(item.to === NOTIFICATIONS_PATH && notificationsItem),
      })
    ),
  }));
  // Pin only links visible in the current project, role and node.
  const pinnedItems = navSections
    .flatMap((section) => section.items)
    .filter((item) => pinnedPages.includes(item.navKey))
    .sort(
      (a, b) => pinnedPages.indexOf(a.navKey) - pinnedPages.indexOf(b.navKey)
    );
  const groups = navSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => !pinnedPages.includes(item.navKey)),
    }))
    .filter((section) => section.items.length > 0);

  const hasPinned =
    pinnedItems.length +
      pinnedKanbanViews.length +
      pinnedRunViews.length +
      pinnedWorkflowViews.length +
      pinnedArtifactViews.length >
    0;
  const showDelegatedUsers =
    user?.role !== UserRole.admin &&
    (appBar.selectedRemoteNode || 'local') === 'local' &&
    opsPermissions()?.includes('users');
  const title = config.title || DEFAULT_TITLE;
  const titleInitial = getTitleInitial(title);
  const toggleLabel = t(
    isOpen ? 'navigation.collapseSidebar' : 'navigation.expandSidebar'
  );
  // The nav scrolls on short screens; the fade shows sections below.
  const [navRef, navFade] = useScrollFade<HTMLElement>('y');

  return (
    <div ref={ref} className="flex h-full flex-col">
      {!hideHeader && (
        <div
          className={cn(
            'mb-3 flex h-12 shrink-0 items-center gap-2 border-b border-sidebar-border px-1',
            !isOpen && 'justify-center'
          )}
        >
          {isOpen && (
            <>
              <span
                aria-hidden="true"
                className="flex size-6 shrink-0 items-center justify-center rounded-md bg-foreground text-sm font-bold text-background"
              >
                {titleInitial}
              </span>
              <span
                title={title}
                className={cn(
                  'min-w-0 flex-1 truncate font-semibold tracking-tight text-sidebar-accent-foreground',
                  getResponsiveTitleClass(title, 'sidebar-expanded')
                )}
              >
                {title}
              </span>
            </>
          )}
          <button
            type="button"
            onClick={onToggle}
            className={cn(
              'flex size-8 shrink-0 items-center justify-center rounded-md text-sidebar-foreground',
              sidebarItemClassName
            )}
            aria-label={toggleLabel}
            title={toggleLabel}
            aria-expanded={isOpen}
          >
            {isOpen ? <PanelLeftClose size={16} /> : <PanelLeft size={18} />}
          </button>
        </div>
      )}
      <nav
        ref={navRef}
        style={navFade}
        aria-label={t('navigation.primary')}
        className={cn(
          'min-h-0 flex-1 overflow-x-hidden overflow-y-auto flex flex-col',
          isOpen ? 'gap-4 [[data-density=compact]_&]:gap-3' : 'gap-2'
        )}
      >
        <AppBarContext.Consumer>
          {(context) => {
            const {
              remoteNodes,
              selectedRemoteNode,
              selectRemoteNode,
              workspaces,
              workspaceSelection,
              selectWorkspace,
              createWorkspace,
              deleteWorkspace,
            } = context;
            const selectableRemoteNodes = uniqueRemoteNodes(remoteNodes ?? []);
            if (!projectsOn && selectableRemoteNodes.length === 0) return null;

            return (
              <div className="space-y-1.5 empty:hidden">
                {projectsOn ? (
                  <ProjectSelector
                    collapsed={!isOpen}
                    onNavigate={onNavItemClick}
                  />
                ) : (
                  <WorkspaceSelector
                    workspaces={workspaces ?? []}
                    workspaceSelection={
                      workspaceSelection ?? defaultWorkspaceSelection()
                    }
                    onSelectWorkspace={(selection) =>
                      void selectWorkspace?.(selection)
                    }
                    onCreate={async (name) => {
                      await createWorkspace?.(name);
                    }}
                    onDelete={async (id) => {
                      await deleteWorkspace?.(id);
                    }}
                    canWrite={canWrite && isOpen}
                    variant="sidebar"
                    collapsed={!isOpen}
                  />
                )}
                {selectableRemoteNodes.length > 1 && (
                  <div className="px-1">
                    <Select
                      value={selectedRemoteNode}
                      onValueChange={selectRemoteNode}
                    >
                      <SelectTrigger
                        aria-label={t('navigation.remoteNode')}
                        className={sidebarSelectorClass(!isOpen)}
                        title={selectedRemoteNode}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Globe size={16} className="shrink-0" />
                          <span
                            className={isOpen ? 'min-w-0 truncate' : 'sr-only'}
                          >
                            <SelectValue />
                          </span>
                        </div>
                      </SelectTrigger>
                      <RemoteNodeSelectContent nodes={selectableRemoteNodes} />
                    </Select>
                    {isOpen && (
                      <RemoteNodesFeedback className="mt-1.5 px-2 text-xs" />
                    )}
                  </div>
                )}
              </div>
            );
          }}
        </AppBarContext.Consumer>

        <CommandPaletteTrigger isOpen={isOpen} customColor={customColor} />

        {hasPinned && (
          <NavGroup isOpen={isOpen} label={ts('Pinned')}>
            <PinnedViewItems
              key={appBar.selectedRemoteNode}
              remoteNode={appBar.selectedRemoteNode || 'local'}
              items={[
                ...pinnedKanbanViews.map((view) => ({
                  id: view.id,
                  to: `/views/${view.id}`,
                  text: view.name,
                  icon: <LayoutGrid size={18} />,
                })),
                ...pinnedRunViews.map((view) => ({
                  id: view.id,
                  to: `/dag-runs?view=${encodeURIComponent(view.id)}`,
                  text: view.name,
                  icon: <Star size={18} />,
                })),
                ...pinnedWorkflowViews.map((view) => ({
                  id: view.id,
                  to: `/dags?view=${encodeURIComponent(view.id)}`,
                  text: view.name,
                  icon: <Star size={18} />,
                })),
                ...pinnedArtifactViews.map((view) => ({
                  id: view.id,
                  to: `/artifacts?view=${encodeURIComponent(view.id)}`,
                  text: view.name,
                  icon: <Star size={18} />,
                })),
              ]}
              isOpen={isOpen}
              onNavItemClick={onNavItemClick}
            />

            {pinnedItems.map((item) => (
              <NavItem
                key={item.navKey}
                {...item}
                isOpen={isOpen}
                onClick={onNavItemClick}
                pinned
                onTogglePin={() =>
                  updatePreference(
                    'pinnedPages',
                    pinnedPages.filter((path) => path !== item.navKey)
                  )
                }
              />
            ))}
          </NavGroup>
        )}

        <NavGroup isOpen={isOpen} label={ts('Workbench')}>
          {mainItems.map((item) => (
            <NavItem
              key={item.to}
              {...item}
              isOpen={isOpen}
              onClick={onNavItemClick}
            />
          ))}
        </NavGroup>

        {groups.length > 0 && (
          <NavGroup isOpen={isOpen} label={ts('Management')}>
            {groups.map((section) => (
              <SidebarGroup
                key={section.key}
                section={section}
                isOpen={isOpen}
                onNavItemClick={onNavItemClick}
                onPin={(path) =>
                  updatePreference('pinnedPages', [...pinnedPages, path])
                }
              />
            ))}
          </NavGroup>
        )}

        {(showDelegatedUsers || navigation.administration) && (
          <NavGroup isOpen={isOpen} label={ts('System')}>
            {showDelegatedUsers && (
              <NavItem
                to="/users"
                icon={<Users size={16} />}
                text={t('navigation.users')}
                isOpen={isOpen}
                onClick={onNavItemClick}
              />
            )}
            {navigation.administration && (
              <NavItem
                {...navigation.administration}
                isOpen={isOpen}
                onClick={onNavItemClick}
              />
            )}
          </NavGroup>
        )}
      </nav>

      <div className="mt-auto flex shrink-0 flex-col gap-0.5 border-t border-sidebar-border py-2">
        <div
          className={cn(
            'px-2',
            isOpen
              ? 'flex items-center gap-0.5'
              : 'flex flex-col items-center gap-1.5'
          )}
        >
          <div className={cn(isOpen && 'min-w-0 flex-1')}>
            <UserMenu isCollapsed={!isOpen} />
          </div>
          <ThemeSelector compact />
          <LanguageSelector variant="sidebar" compact />
          <WorkspaceDeprecationNotice />
        </div>
        {isOpen && config.version && (
          <span
            title={`v${config.version}`}
            className="truncate px-4 font-mono text-[11px] text-muted-foreground"
          >
            {`v${config.version}`}
          </span>
        )}
      </div>
    </div>
  );
});
