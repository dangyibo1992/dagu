// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  components,
  SyncConfigResponseSource,
  SyncStatus,
  SyncSummary,
} from '@/api/v1/schema';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useErrorModal } from '@/components/ui/error-modal';
import { IconButton } from '@/components/ui/icon-button';
import { ToggleGroup, ToggleButton } from '@/components/ui/toggle-group';
import { getQueryErrorMessage, isNotFoundQueryError } from '@/lib/queryErrors';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RelativeTime } from '@/components/ui/relative-time';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useSimpleToast } from '@/components/ui/simple-toast';
import { Spinner } from '@/components/ui/spinner';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useCanWriteGitSync, useIsAdmin } from '@/contexts/AuthContext';
import { useProjects } from '@/contexts/ProjectContext';
import { useClient, useQuery } from '@/hooks/api';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useI18n } from '@/i18n/I18nProvider';
import { I18nTemplate } from '@/i18n/I18nTemplate';
import { LAPTOP_QUERY } from '@/lib/breakpoints';
import { shouldIgnoreKeyboardShortcuts } from '@/lib/keyboard-shortcuts';
import { DEFAULT_PROJECT_NAME } from '@/lib/project';
import { cn } from '@/lib/utils';
import ConfirmModal from '@/components/ui/confirm-dialog';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CircleAlert,
  CircleCheck,
  EyeOff,
  FolderGit2,
  FoldVertical,
  UnfoldVertical,
  GitBranch,
  Info,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import React, {
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useSearchParams } from 'react-router-dom';
import { BatchDeleteDialog } from './BatchDeleteDialog';
import { CleanupDialog } from './CleanupDialog';
import { DeleteDialog } from './DeleteDialog';
import { DeleteMissingDialog } from './DeleteMissingDialog';
import { ForgetDialog } from './ForgetDialog';
import { MoveDialog } from './MoveDialog';
import { PublishComposer } from './PublishComposer';
import { RepositoryPicker } from './RepositoryPicker';
import { redactGitText, repositoryLabel } from './repository';
import { SyncItemList, type SyncRow } from './SyncItemList';
import {
  CommitHash,
  SyncItemPanel,
  type SyncItemActions,
} from './SyncItemPanel';
import { SourcePicker, type SyncSource } from './SourcePicker';
import { GitLabWebhook } from './GitLabWebhook';
import { SyncSettingsDialog } from './SyncSettingsDialog';
import {
  createSyncKindCounts,
  normalizeSyncItemKind,
  parseSyncKind,
  syncKindFilters,
  syncKindLabels,
  type SyncKind,
} from './sync-kind';
import { isPublishable, STATUS_ORDER, STATUS_POLL_MS } from './sync-status';
import { useSyncReconcile } from './useSyncReconcile';
import {
  EmptyState,
  LoadErrorState,
  PageLoading,
} from '@/components/PageStates';

type SyncStatusResponse = components['schemas']['SyncStatusResponse'];
type SyncConfigResponse = components['schemas']['SyncConfigResponse'];

const ALL_KINDS = 'all';
// The names a default commit message lists before it counts the rest.
const NAMED_IN_MESSAGE = 3;

const INTERVAL_UNITS: [seconds: number, unit: string][] = [
  [86400, 'd'],
  [3600, 'h'],
  [60, 'm'],
];

/** A pull interval in the largest unit that divides it, as in 30s, 5m or 2h. */
function formatInterval(seconds: number): string {
  for (const [size, unit] of INTERVAL_UNITS) {
    if (seconds % size === 0) return `${seconds / size}${unit}`;
  }
  return `${seconds}s`;
}

function isChange({ item }: SyncRow): boolean {
  return item.status !== SyncStatus.synced;
}

/** A commit message that names the items, or the first of them. */
function defaultCommitMessage(
  itemIds: string[],
  ts: (text: string, values?: Record<string, string | number>) => string
): string {
  if (itemIds.length === 1) {
    return ts('Update {item}', { item: itemIds[0] ?? '' });
  }
  if (itemIds.length <= NAMED_IN_MESSAGE) {
    return ts('Update {items}', { items: itemIds.join(', ') });
  }
  return ts('Update {items} and {count} more', {
    items: itemIds.slice(0, NAMED_IN_MESSAGE - 1).join(', '),
    count: itemIds.length - (NAMED_IN_MESSAGE - 1),
  });
}

export default function GitSyncPage() {
  const { ts } = useI18n();
  const { project } = useProjects();
  const { selectedRemoteNode, setTitle } = useContext(AppBarContext);
  const remoteNode = selectedRemoteNode || 'local';
  const [params, setParams] = useSearchParams();
  const sourceId = params.get('sourceId') || 'default';
  const isAdmin = useIsAdmin();
  const { data, error, mutate } = useQuery('/sync/sources', {
    params: { query: { remoteNode } },
  });
  const source = data?.sources?.find((entry) => entry.id === sourceId);
  useEffect(() => {
    setTitle(ts('Git Sync'));
  }, [setTitle, ts]);

  const selectSource = (id: string) => {
    const next = new URLSearchParams(params);
    if (project) next.set('project', project);
    next.delete('item');
    next.delete('type');
    if (id === 'default') next.delete('sourceId');
    else next.set('sourceId', id);
    setParams(next, { replace: true });
  };

  // An old server ignores sourceId and would write to the default repository.
  // Resolve the binding before mounting any controls that can change files.
  if (sourceId !== 'default' && (!source || error)) {
    if (!data && !error) return <PageLoading />;
    return (
      <EmptyState
        icon={<FolderGit2 />}
        title={ts('Repository unavailable')}
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => void mutate()}>
              {ts('Retry')}
            </Button>
            <Button size="sm" onClick={() => selectSource('default')}>
              {ts('Default repository')}
            </Button>
          </div>
        }
      />
    );
  }

  const sourceBar =
    error && !isNotFoundQueryError(error) ? (
      <Banner tone="error" icon={CircleAlert}>
        {ts("Couldn't load repositories")}{' '}
        <Button size="xs" variant="link" onClick={() => void mutate()}>
          {ts('Retry')}
        </Button>
      </Banner>
    ) : (
      data?.sources && (
        <SourcePicker
          source={source}
          sources={data.sources}
          remoteNode={remoteNode}
          canManage={isAdmin}
          onSelect={selectSource}
          reload={mutate}
        />
      )
    );
  // Recreate the entire working set, including open dialogs and file selection.
  return (
    <RepositoryView
      key={JSON.stringify([remoteNode, project, sourceId])}
      remoteNode={remoteNode}
      source={source}
      sourceBar={sourceBar}
      refreshSources={mutate}
    />
  );
}

function RepositoryView({
  remoteNode,
  source,
  sourceBar,
  refreshSources,
}: {
  remoteNode: string;
  source?: SyncSource;
  sourceBar: React.ReactNode;
  refreshSources: () => void;
}) {
  const sourceId = source?.id;
  const { ts, locale } = useI18n();
  const client = useClient();
  const canWrite = useCanWriteGitSync();
  const isAdmin = useIsAdmin();
  const { showToast } = useSimpleToast();
  const { showError } = useErrorModal();
  const wide = useMediaQuery(LAPTOP_QUERY);

  // State
  const [isPulling, setIsPulling] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [editingSettings, setEditingSettings] = useState(false);
  // Replacing the repository's version is agreed to when the dialog opens,
  // so a conflict that a refresh reveals later is never forced.
  const [publishTarget, setPublishTarget] = useState<{
    itemId: string;
    force: boolean;
    remoteDeleted: boolean;
  } | null>(null);
  const [itemMessage, setItemMessage] = useState('');
  const [commitMessage, setCommitMessage] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [revertItem, setRevertItem] = useState<{
    itemId: string;
    remoteDeleted: boolean;
  } | null>(null);
  const [forgetItem, setForgetItem] = useState<string | null>(null);
  const [deleteItem, setDeleteItem] = useState<string | null>(null);
  const [moveItem, setMoveItem] = useState<string | null>(null);
  const [cleanupModal, setCleanupModal] = useState(false);
  const [deleteMissingModal, setDeleteMissingModal] = useState(false);
  const [batchDeleteModal, setBatchDeleteModal] = useState(false);
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
  const [fileFilter, setFileFilter] = useState<'all' | 'changes' | 'conflicts'>(
    'all'
  );
  const [searchQuery, setSearchQuery] = useState('');
  // A bulk toggle only changes the default and clears individual exceptions.
  const [folders, setFolders] = useState(() => ({
    open: false,
    exceptions: new Set<string>(),
  }));
  const [sectionOverrides, setSectionOverrides] = useState<
    Partial<Record<SyncStatus, boolean>>
  >({});
  const userTouchedSelectionRef = useRef(false);
  const prevPublishableRef = useRef<string>('[]');
  const searchRef = useRef<HTMLInputElement>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  // A late move or delete from an inactive view must not change the URL.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Fetch sync status
  const {
    data: statusData,
    error: statusError,
    mutate: mutateStatus,
  } = useQuery(
    '/sync/status',
    {
      params: {
        query: { remoteNode, sourceId },
      },
    },
    { refreshInterval: STATUS_POLL_MS }
  );

  // Fetch sync config
  const {
    data: configData,
    error: configError,
    mutate: mutateConfig,
  } = useQuery('/sync/config', {
    params: {
      query: { remoteNode, sourceId },
    },
  });

  const {
    data: repositoriesData,
    error: repositoriesError,
    mutate: mutateRepositories,
  } = useQuery('/sync/repositories', {
    params: {
      query: { remoteNode },
    },
  });

  // Admins change the git sync settings here, unless git_sync in
  // config.yaml sets the default project's.
  const {
    enabled: projectsOn,
    project,
    projects,
    selectProject,
  } = useProjects();
  const changeProject = (name: string) => {
    selectProject(name);
    setSearchParams({ project: name }, { replace: true });
  };
  const projectLabel =
    projects.find((p) => p.name === project)?.displayName || project;

  const status = statusData as SyncStatusResponse | undefined;
  const config = useMemo(() => {
    const response = configData as SyncConfigResponse | undefined;
    // A remote node older than source keeps a change of the default
    // project's settings only until it restarts, so they stay read-only.
    const defaultProject = !projectsOn || project === DEFAULT_PROJECT_NAME;
    if (source) {
      return response && source.managed
        ? { ...response, source: SyncConfigResponseSource.config }
        : response;
    }
    if (!response || response.source || !defaultProject) {
      return response;
    }
    return { ...response, source: SyncConfigResponseSource.config };
  }, [configData, projectsOn, project, source]);
  const settingsFromConfig = config?.source === SyncConfigResponseSource.config;
  const pushEnabled = !!config?.pushEnabled;
  const canPublish = canWrite && pushEnabled;
  // Pull-only mounts refuse local discard, forget and cleanup as well.
  const canEditItems = source ? canPublish : canWrite;

  const reconcile = useSyncReconcile({
    remoteNode,
    sourceId,
    onSuccess: () => mutateStatus(),
  });

  const typeFilter = parseSyncKind(searchParams.get('type'));
  const activeParam = searchParams.get('item');

  const updateParams = useCallback(
    (change: (params: URLSearchParams) => void) => {
      if (!mounted.current) return;
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          change(params);
          return params;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  const setTypeFilter = (kind: SyncKind | null) =>
    updateParams((params) => {
      if (kind) params.set('type', kind);
      else params.delete('type');
    });

  const setActiveItem = useCallback(
    (itemId: string | null) =>
      updateParams((params) => {
        if (itemId) params.set('item', itemId);
        else params.delete('item');
      }),
    [updateParams]
  );

  const syncRows = useMemo<SyncRow[]>(
    () =>
      status?.items
        ? status.items.map((item) => ({
            itemId: item.itemId,
            item,
            kind: normalizeSyncItemKind(item.kind),
          }))
        : [],
    [status?.items]
  );
  const deferredSearchQuery = useDeferredValue(searchQuery);

  const publishableIds = useMemo(
    () =>
      syncRows
        .filter(({ item }) => isPublishable(item.status))
        .map(({ itemId }) => itemId)
        .sort(),
    [syncRows]
  );
  const publishableKey = JSON.stringify(publishableIds);

  useEffect(() => {
    userTouchedSelectionRef.current = false;
    prevPublishableRef.current = '[]';
    setSelectedItems(new Set());
    setFileFilter('all');
    setSearchQuery('');
  }, [remoteNode, project]);

  const allKnownItemIds = useMemo(
    () => new Set(syncRows.map(({ itemId }) => itemId)),
    [syncRows]
  );

  // Auto-select publishable items without overriding manual choices on polling.
  useEffect(() => {
    const next = JSON.parse(publishableKey) as string[];
    const prev = JSON.parse(prevPublishableRef.current) as string[];
    const prevSet = new Set(prev);

    setSelectedItems((current) => {
      if (!userTouchedSelectionRef.current) {
        return new Set(next);
      }

      // Keep any currently selected item that still exists.
      const updated = new Set<string>();
      for (const id of current) {
        if (allKnownItemIds.has(id)) {
          updated.add(id);
        }
      }
      // Auto-add newly publishable items.
      for (const id of next) {
        if (!prevSet.has(id)) {
          updated.add(id);
        }
      }
      return updated;
    });

    prevPublishableRef.current = publishableKey;
  }, [publishableKey, allKnownItemIds]);

  const rowByID = useMemo(
    () => new Map(syncRows.map((row) => [row.itemId, row] as const)),
    [syncRows]
  );

  const typeCounts = useMemo(() => {
    const counts = createSyncKindCounts();
    for (const { kind } of syncRows) {
      counts[kind] += 1;
    }
    return counts;
  }, [syncRows]);

  const query = deferredSearchQuery.trim().toLowerCase();
  const matchingRows = useMemo(
    () =>
      syncRows.filter(
        ({ itemId, item, kind }) =>
          (typeFilter === null || kind === typeFilter) &&
          (query === '' ||
            itemId.toLowerCase().includes(query) ||
            item.filePath.toLowerCase().includes(query) ||
            item.displayName.toLowerCase().includes(query))
      ),
    [syncRows, typeFilter, query]
  );

  const changes = useMemo(() => matchingRows.filter(isChange), [matchingRows]);
  const conflicts = useMemo(
    () => changes.filter((row) => row.item.status === SyncStatus.conflict),
    [changes]
  );
  const filters = [
    ['all', 'All', matchingRows],
    ['changes', 'Changes', changes],
    ['conflicts', 'Conflicts', conflicts],
  ] as const;
  const filteredRows =
    fileFilter === 'all'
      ? matchingRows
      : fileFilter === 'changes'
        ? changes
        : conflicts;
  const revealMatches = !!query || fileFilter !== 'all';
  const resetFilters = () => {
    setSearchQuery('');
    setFileFilter('all');
    setTypeFilter(null);
  };

  const hasFolders = useMemo(
    () => filteredRows.some((row) => row.item.filePath.includes('/')),
    [filteredRows]
  );
  const isFolderOpen = useCallback(
    (id: string) =>
      revealMatches || folders.open !== folders.exceptions.has(id),
    [folders, revealMatches]
  );
  const toggleFolder = (id: string) =>
    setFolders((previous) => {
      const exceptions = new Set(previous.exceptions);
      if (!exceptions.delete(id)) exceptions.add(id);
      return { ...previous, exceptions };
    });
  const toggleAllFolders = (open: boolean) => {
    setFolders({ open, exceptions: new Set() });
    if (open)
      setSectionOverrides(
        Object.fromEntries(STATUS_ORDER.map((status) => [status, true]))
      );
  };
  const hasChanges = useMemo(() => filteredRows.some(isChange), [filteredRows]);
  // Synced files fold while changes are shown; a search opens every section.
  const isExpanded = useCallback(
    (section: SyncStatus) =>
      revealMatches ||
      (sectionOverrides[section] ??
        (section !== SyncStatus.synced || !hasChanges)),
    [revealMatches, sectionOverrides, hasChanges]
  );
  const toggleSection = (section: SyncStatus) =>
    setSectionOverrides((prev) => ({
      ...prev,
      [section]: !isExpanded(section),
    }));

  // Avoid fetching a hidden file and its history on initial load.
  const firstShown = useMemo(() => {
    let first: SyncRow | undefined;
    for (const row of filteredRows) {
      if (!revealMatches && row.item.filePath.includes('/')) continue;
      if (!isExpanded(row.item.status)) continue;
      if (
        !first ||
        STATUS_ORDER.indexOf(row.item.status) <
          STATUS_ORDER.indexOf(first.item.status) ||
        (row.item.status === first.item.status &&
          row.item.filePath.localeCompare(first.item.filePath) < 0)
      )
        first = row;
    }
    return first?.itemId;
  }, [filteredRows, revealMatches, isExpanded]);
  const activeId =
    activeParam && filteredRows.some((row) => row.itemId === activeParam)
      ? activeParam
      : wide
        ? (firstShown ?? null)
        : null;
  const activeRow = activeId ? rowByID.get(activeId) : undefined;
  // A narrow window shows the active file in a dialog, so moving through the
  // rows there only moves the focus.
  const dialogRow = wide ? undefined : activeRow;

  const openPath = (path: string) => {
    const target = syncRows.find((row) => row.item.filePath === path);
    if (target) {
      setSearchQuery('');
      setFileFilter('all');
      updateParams((params) => {
        params.delete('type');
        params.set('item', target.itemId);
      });
    }
  };
  const activate = (itemId: string, open: boolean) => {
    if (open || wide) setActiveItem(itemId);
  };

  // "/" moves to the filter, as in most code hosts.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || shouldIgnoreKeyboardShortcuts(event)) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const toggleItem = useCallback((itemId: string) => {
    userTouchedSelectionRef.current = true;
    setSelectedItems((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  }, []);

  const toggleItems = useCallback((itemIds: string[], select: boolean) => {
    userTouchedSelectionRef.current = true;
    setSelectedItems((prev) => {
      const next = new Set(prev);
      for (const id of itemIds) {
        if (select) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }, []);

  const clearSelection = () => {
    userTouchedSelectionRef.current = true;
    setSelectedItems(new Set());
  };

  // Publishable items from the current selection.
  const publishableSelectedIds = useMemo(
    () =>
      Array.from(selectedItems)
        .filter((id) => {
          const row = rowByID.get(id);
          return row && isPublishable(row.item.status);
        })
        .sort(),
    [selectedItems, rowByID]
  );

  // Deletable items from the current selection exclude untracked entries.
  const deletableSelectedIds = useMemo(
    () =>
      Array.from(selectedItems).filter((id) => {
        const row = rowByID.get(id);
        return row && row.item.status !== SyncStatus.untracked;
      }),
    [selectedItems, rowByID]
  );

  const hasModifiedOrConflictInSelection = useMemo(
    () =>
      deletableSelectedIds.some((id) => {
        const row = rowByID.get(id);
        return (
          row &&
          (row.item.status === SyncStatus.modified ||
            row.item.status === SyncStatus.conflict)
        );
      }),
    [deletableSelectedIds, rowByID]
  );

  const selectedInRows = useMemo(
    () => Array.from(selectedItems).filter((id) => rowByID.has(id)).length,
    [selectedItems, rowByID]
  );

  // Filters never change what the batch actions will affect.
  const hiddenSelected = useMemo(
    () =>
      selectedInRows -
      filteredRows.reduce(
        (count, { itemId }) => count + Number(selectedItems.has(itemId)),
        0
      ),
    [selectedInRows, filteredRows, selectedItems]
  );

  const batchMessage = defaultCommitMessage(publishableSelectedIds, ts);
  const publishItem = publishTarget?.itemId ?? null;
  const publishConflict = !!publishTarget?.force;
  const missingCount = status?.counts?.missing || 0;

  const reportError = (error: unknown, fallback: string) =>
    showError(redactGitText(getQueryErrorMessage(error, ts(fallback))));
  const failureDetails = (failures: components['schemas']['SyncError'][]) =>
    failures.map(({ itemId, message }) =>
      redactGitText(itemId ? itemId + ': ' + message : message)
    );

  // Handlers
  const handlePull = async () => {
    setIsPulling(true);
    try {
      const response = await client.POST('/sync/pull', {
        params: { query: { remoteNode, sourceId } },
      });
      if (response.error) {
        reportError(response.error, 'Pull failed');
      } else if (response.data?.errors?.length) {
        showError(
          ts('Some files could not be pulled'),
          undefined,
          undefined,
          failureDetails(response.data.errors)
        );
      } else if (response.data?.conflicts?.length) {
        showToast(
          ts('Pull completed with conflicts: {count}', {
            count: response.data.conflicts.length,
          })
        );
      } else {
        showToast(
          ts('Pulled {synced}, removed {deleted}', {
            synced: response.data?.synced?.length || 0,
            deleted: response.data?.deleted?.length || 0,
          })
        );
      }
    } catch (err) {
      reportError(err, 'Pull failed');
    } finally {
      setIsPulling(false);
      // A failed pull records its error in the status.
      void mutateStatus();
    }
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    setRefreshKey((key) => key + 1);
    try {
      await Promise.all([
        mutateStatus(),
        mutateConfig(),
        mutateRepositories(),
        refreshSources(),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  };

  // Files left out of a publish stay out of the next one.
  const publishSucceeded = (published: string[]) => {
    setSelectedItems((prev) => {
      const next = new Set(prev);
      for (const id of published) next.delete(id);
      return next;
    });
    void mutateStatus();
  };

  const handlePublishItem = async (itemId: string, force: boolean) => {
    setIsPublishing(true);
    try {
      const response = await client.POST('/sync/items/{itemId}/publish', {
        params: { path: { itemId }, query: { remoteNode, sourceId } },
        body: {
          message: itemMessage.trim() || ts('Update {item}', { item: itemId }),
          force,
        },
      });
      if (response.error) {
        reportError(response.error, 'Publish failed');
        return;
      }
      showToast(ts('Published {item}', { item: itemId }));
      setPublishTarget(null);
      setItemMessage('');
      publishSucceeded([itemId]);
    } catch (err) {
      reportError(err, 'Publish failed');
    } finally {
      setIsPublishing(false);
    }
  };

  const handlePublishSelected = async () => {
    if (publishableSelectedIds.length === 0 || isPublishing) return;
    setIsPublishing(true);
    const draft = commitMessage;
    try {
      const response = await client.POST('/sync/publish-all', {
        params: { query: { remoteNode, sourceId } },
        body: {
          message: draft.trim() || batchMessage,
          itemIds: publishableSelectedIds,
        },
      });
      if (response.error) {
        reportError(response.error, 'Publish failed');
        return;
      }
      // A batch publishes what it can; the files that failed stay selected.
      const published = response.data?.synced ?? [];
      const failures = response.data?.errors ?? [];
      if (published.length > 0) {
        showToast(
          ts(
            published.length === 1
              ? 'Published {count} item'
              : 'Published {count} items',
            { count: published.length }
          )
        );
        // A message typed while the publish ran is for the next one.
        setCommitMessage((current) => (current === draft ? '' : current));
      }
      if (failures.length > 0) {
        showError(
          ts('Some files were not published'),
          undefined,
          undefined,
          failureDetails(failures)
        );
      }
      publishSucceeded(published);
    } catch (err) {
      reportError(err, 'Publish failed');
    } finally {
      setIsPublishing(false);
    }
  };

  const handleDiscard = async (itemId: string) => {
    try {
      const response = await client.POST('/sync/items/{itemId}/discard', {
        params: { path: { itemId }, query: { remoteNode, sourceId } },
      });
      if (response.error) {
        reportError(response.error, 'Discard failed');
      } else {
        showToast(ts('Discarded changes to {item}', { item: itemId }));
        mutateStatus();
      }
    } catch (err) {
      reportError(err, 'Discard failed');
    }
  };

  const handleSettingsSaved = (saved: SyncConfigResponse) => {
    // The saved settings, so that a dialog opened at once starts from them.
    void mutateConfig(saved);
    setEditingSettings(false);
    void mutateStatus();
    void mutateRepositories();
    if (source) refreshSources();
    if (saved.warnings?.length) {
      showError(
        saved.warnings.map(redactGitText).join('\n'),
        undefined,
        ts('The settings are saved, with a warning')
      );
    } else {
      showToast(ts('Git sync settings saved'));
    }
  };

  const itemActions: SyncItemActions = {
    canWrite: canEditItems,
    pushEnabled,
    onPublish: (itemId, remoteDeleted) => {
      setItemMessage('');
      setPublishTarget({
        itemId,
        remoteDeleted,
        force: rowByID.get(itemId)?.item.status === SyncStatus.conflict,
      });
    },
    onDiscard: (itemId, remoteDeleted) =>
      setRevertItem({ itemId, remoteDeleted }),
    onForget: setForgetItem,
    onDelete: setDeleteItem,
    onMove: setMoveItem,
  };

  const settingsDialog = isAdmin && (
    <SyncSettingsDialog
      open={editingSettings}
      config={config}
      configError={configError}
      onRetry={() => void mutateConfig()}
      remoteNode={remoteNode}
      sourceId={sourceId}
      projectName={projectLabel}
      onClose={() => setEditingSettings(false)}
      onSaved={handleSettingsSaved}
    />
  );

  const entries = repositoriesData?.repositories;
  const showPicker =
    !!repositoriesError ||
    !entries ||
    entries.length > 1 ||
    (projectsOn && entries[0]?.project !== project);
  const projectPicker = showPicker && (
    <RepositoryPicker
      repositories={entries}
      onChangeProject={changeProject}
      error={repositoriesError}
      onRetry={() => void mutateRepositories()}
    />
  );

  if (!status) {
    return statusError ? (
      <>
        {sourceBar}
        <LoadErrorState
          title={ts("Couldn't load Git sync status")}
          error={{
            message: redactGitText(
              getQueryErrorMessage(
                statusError,
                ts('The server did not respond.')
              )
            ),
          }}
          onRetry={() => void mutateStatus()}
        />
      </>
    ) : (
      <PageLoading />
    );
  }

  // Not configured state
  if (!status.enabled) {
    return (
      <>
        {sourceBar}
        {projectPicker}
        <EmptyState
          headingLevel={1}
          icon={<GitBranch />}
          title={
            source || projectsOn
              ? ts('Git sync is off for {project}', {
                  project: source?.id || projectLabel,
                })
              : ts('Git sync is off')
          }
          description={
            settingsFromConfig ? (
              <I18nTemplate
                text="{setting} in the server’s {file} or the {variables} environment variables turn Git sync off. Turn it on there, or remove them to set it up here."
                values={{
                  setting: <code className="text-xs">git_sync</code>,
                  file: <code className="text-xs">config.yaml</code>,
                  variables: <code className="text-xs">DAGU_GITSYNC_*</code>,
                }}
              />
            ) : source ? (
              ts(
                'Sync workflows and supporting files in a separate project folder. Wiki pages and shared resources stay in the default repository.'
              )
            ) : isAdmin ? (
              ts(
                'Sync DAGs and Wiki pages with a Git repository, to pull changes from it and publish edits made here.'
              )
            ) : (
              ts(
                'An admin can sync DAGs and Wiki pages with a Git repository in the Git sync settings.'
              )
            )
          }
          action={
            isAdmin &&
            !settingsFromConfig && (
              <Button onClick={() => setEditingSettings(true)}>
                <Settings className="h-4 w-4" />
                {ts('Set up Git sync')}
              </Button>
            )
          }
        />
        {settingsDialog}
      </>
    );
  }

  const repository = repositoryLabel(status.repository ?? '');
  const repoName = redactGitText(repository.name);
  const repositoryHref =
    repository.href && redactGitText(repository.href) === repository.href
      ? repository.href
      : undefined;
  const branch = redactGitText(status.branch ?? '');
  const lastSyncFailed =
    status.lastSyncStatus === 'error' || status.summary === SyncSummary.error;
  const kindsShown = syncKindFilters.filter(
    (kind) => typeCounts[kind] > 0 || kind === typeFilter
  );

  const sectionActions = (section: SyncStatus) =>
    section === SyncStatus.missing && canEditItems ? (
      <div className="flex shrink-0 items-center">
        <IconButton
          size="sm"
          icon={EyeOff}
          label={ts('Stop tracking all missing files')}
          onClick={() => setCleanupModal(true)}
        />
        {pushEnabled && (
          <IconButton
            size="sm"
            tone="destructive"
            icon={Trash2}
            label={ts('Delete all missing files from the repository')}
            onClick={() => setDeleteMissingModal(true)}
          />
        )}
      </div>
    ) : null;

  const listEmpty = (
    <div className="flex h-full flex-col items-center justify-center gap-1 p-6 text-center text-xs text-muted-foreground">
      {syncRows.length === 0 ? (
        <>
          <p className="font-medium text-foreground">
            {ts('No files to sync yet')}
          </p>
          <p>
            {source
              ? ts('Local folder: {mount}', { mount: source.mount })
              : ts(
                  'DAGs and Wiki pages made here, and files pulled from the repository, show here.'
                )}
          </p>
        </>
      ) : fileFilter !== 'all' ? (
        <p>{ts('No files match these filters')}</p>
      ) : query ? (
        <p>{ts('No files match “{query}”', { query: searchQuery.trim() })}</p>
      ) : (
        <p>{ts('No files of this type')}</p>
      )}
      {syncRows.length > 0 && !hiddenSelected && (
        <Button variant="link" size="xs" onClick={resetFilters}>
          {ts('Clear all filters')}
        </Button>
      )}
    </div>
  );

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col gap-3 overflow-auto">
      <header className="grid min-w-0 shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5">
        <h1 className="min-w-0 text-xl font-semibold tracking-tight">
          {ts('Git Sync')}
        </h1>
        <div className="col-span-2 row-start-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
          {projectsOn && (
            <span
              className="max-w-full truncate font-medium text-foreground"
              title={projectLabel}
            >
              {projectLabel}
            </span>
          )}
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <FolderGit2 className="size-3.5 shrink-0" aria-hidden />
            {repositoryHref ? (
              <a
                href={repositoryHref}
                target="_blank"
                rel="noreferrer"
                className="truncate font-mono text-foreground underline-offset-2 hover:underline"
                title={repoName}
              >
                {repoName}
              </a>
            ) : (
              <span
                className="truncate font-mono text-foreground"
                title={repoName}
              >
                {repoName}
              </span>
            )}
            {config?.path && (
              <span className="max-w-[45%] truncate font-mono">
                /{redactGitText(config.path).replace(/^\/+/, '')}
              </span>
            )}
          </span>
          <span
            className="inline-flex min-w-0 max-w-full items-center gap-1 rounded border bg-muted/50 px-1.5 py-0.5 font-mono text-foreground"
            title={ts('Branch')}
          >
            <GitBranch className="size-3.5 text-muted-foreground" aria-hidden />
            <span className="truncate">{branch}</span>
          </span>
          <span className="inline-flex flex-wrap items-center gap-1.5">
            {status.lastSyncAt ? (
              <>
                {ts('Last sync')}{' '}
                <RelativeTime
                  timestamp={status.lastSyncAt}
                  fallback={ts('Never synced')}
                />
              </>
            ) : (
              ts('Never synced')
            )}
            {status.lastSyncCommit && (
              <CommitHash hash={status.lastSyncCommit} />
            )}
          </span>
          {config?.autoSync?.enabled && !!config.autoSync.interval && (
            <span>
              {ts('Pulls every {interval}', {
                interval: formatInterval(config.autoSync.interval),
              })}
            </span>
          )}
          {!pushEnabled && <span>{ts('Read-only')}</span>}
        </div>
        <div className="col-start-2 row-start-1 flex items-center gap-1">
          <IconButton
            icon={RefreshCw}
            label={ts('Refresh status')}
            busy={isRefreshing}
            onClick={() => void handleRefresh()}
          />
          {isAdmin && remoteNode === 'local' && (
            <GitLabWebhook
              project={project || DEFAULT_PROJECT_NAME}
              sourceId={sourceId || 'default'}
              repository={repoName}
              branch={branch}
            />
          )}
          {isAdmin && (
            <IconButton
              icon={Settings}
              label={ts('Git sync settings')}
              onClick={() => setEditingSettings(true)}
            />
          )}
          <Button
            variant="outline"
            size="sm"
            className="ml-1"
            onClick={() => void handlePull()}
            disabled={isPulling || !canWrite}
            title={
              canWrite
                ? ts('Pull from {branch}', { branch: branch })
                : ts('Write permission required')
            }
          >
            {isPulling ? <Spinner /> : <ArrowDownToLine />}
            {ts('Pull')}
          </Button>
        </div>
      </header>

      {sourceBar}
      {projectPicker}
      {!!statusError && (
        <Banner tone="info" icon={Info}>
          {ts('Sync status may be outdated. Refresh to try again.')}
        </Banner>
      )}
      {lastSyncFailed && (
        <Banner tone="error" icon={CircleAlert}>
          <p className="font-medium">{ts('The last sync failed')}</p>
          {status.lastError && (
            <p className="mt-0.5 max-h-24 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere] font-mono text-[11px] opacity-90">
              {redactGitText(status.lastError)}
            </p>
          )}
        </Banner>
      )}
      {status.pendingPath && (
        <Banner tone="info" icon={Info}>
          <I18nTemplate
            text="Switching to the folder {path}. Publishing, deleting and moving wait until a pull of it finishes."
            values={{
              path: (
                <code className="font-mono [overflow-wrap:anywhere]">
                  {redactGitText(status.pendingPath)}
                </code>
              ),
            }}
          />
        </Banner>
      )}

      <div className="flex min-h-[20rem] min-w-0 flex-1 overflow-hidden rounded-lg border bg-card">
        <section
          aria-label={ts('Files')}
          className="flex min-h-0 min-w-0 w-full flex-col lg:w-[22rem] lg:shrink-0 lg:border-r xl:w-[26rem]"
        >
          <div className="flex shrink-0 items-center gap-1.5 p-2">
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                ref={searchRef}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Escape' &&
                    searchQuery &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    setSearchQuery('');
                  }
                }}
                placeholder={ts('Filter files')}
                className="h-8 pl-7 pr-7 text-xs"
                aria-label={ts('Filter files')}
              />
              {searchQuery && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={ts('Clear search (Esc)')}
                  className="absolute right-0.5 top-1/2 size-7 -translate-y-1/2"
                  onClick={() => {
                    setSearchQuery('');
                    searchRef.current?.focus();
                  }}
                >
                  <X aria-hidden />
                </Button>
              )}
            </div>
            <Select
              value={typeFilter ?? ALL_KINDS}
              onValueChange={(value) =>
                setTypeFilter(value === ALL_KINDS ? null : (value as SyncKind))
              }
            >
              <SelectTrigger
                size="sm"
                className="h-8 min-w-0 w-auto max-w-[40%] text-xs"
                aria-label={ts('File type')}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value={ALL_KINDS}>
                  {ts('All types')}{' '}
                  <span className="tabular-nums text-muted-foreground">
                    {syncRows.length}
                  </span>
                </SelectItem>
                {kindsShown.map((kind) => (
                  <SelectItem key={kind} value={kind}>
                    {ts(syncKindLabels[kind].plural)}{' '}
                    <span className="tabular-nums text-muted-foreground">
                      {typeCounts[kind]}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {hasFolders && !revealMatches && (
              <>
                <IconButton
                  label={ts('Expand all folders')}
                  icon={UnfoldVertical}
                  size="sm"
                  onClick={() => toggleAllFolders(true)}
                />
                <IconButton
                  label={ts('Collapse all folders')}
                  icon={FoldVertical}
                  size="sm"
                  onClick={() => toggleAllFolders(false)}
                />
              </>
            )}
          </div>

          {syncRows.length > 0 && (
            <div className="shrink-0 border-b px-2 pb-2">
              <ToggleGroup
                aria-label={ts('Filter by sync status')}
                className="flex w-full flex-wrap"
              >
                {filters.map(([value, label, rows]) => (
                  <ToggleButton
                    key={value}
                    value={value}
                    groupValue={fileFilter}
                    onClick={() => setFileFilter(value)}
                    className="h-auto min-h-7 flex-1 gap-1.5 px-2 py-1 tabular-nums focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-foreground aria-pressed:text-background"
                  >
                    {value === 'conflicts' && rows.length > 0 && (
                      <span
                        aria-hidden
                        className="size-1.5 shrink-0 rounded-full bg-destructive"
                      />
                    )}
                    {ts(label)} {rows.length.toLocaleString(locale)}
                  </ToggleButton>
                ))}
              </ToggleGroup>
            </div>
          )}
          {status.summary === SyncSummary.synced &&
            syncRows.length > 0 &&
            !revealMatches && (
              <p className="flex shrink-0 items-center gap-1.5 border-b px-3 py-2 text-xs text-muted-foreground">
                <CircleCheck className="size-3.5 text-success" aria-hidden />
                {ts('Everything is in sync with {branch}', {
                  branch: branch,
                })}
              </p>
            )}

          <div className="min-h-0 flex-1 overflow-y-auto">
            <SyncItemList
              rows={filteredRows}
              activeId={activeId}
              onActivate={activate}
              selection={
                canPublish
                  ? {
                      selected: selectedItems,
                      onToggle: toggleItem,
                      onToggleMany: toggleItems,
                    }
                  : null
              }
              isExpanded={isExpanded}
              isFolderOpen={isFolderOpen}
              onToggleFolder={toggleFolder}
              onToggleSection={revealMatches ? undefined : toggleSection}
              sectionActions={sectionActions}
              empty={listEmpty}
            />
          </div>

          {canPublish && hiddenSelected > 0 && (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 border-t bg-muted/40 px-3 py-1 text-xs">
              <span role="status">
                {ts('Selected outside this view: {count}', {
                  count: hiddenSelected,
                })}
              </span>
              <Button
                variant="link"
                className="h-auto p-0 text-xs"
                size="xs"
                onClick={resetFilters}
              >
                {ts('Clear all filters')}
              </Button>
            </div>
          )}
          {canPublish && (publishableIds.length > 0 || selectedInRows > 0) && (
            <PublishComposer
              publishable={publishableIds.length > 0}
              count={publishableSelectedIds.length}
              branch={branch}
              defaultMessage={batchMessage}
              message={commitMessage}
              onMessageChange={setCommitMessage}
              publishing={isPublishing}
              onPublish={() => void handlePublishSelected()}
              selectedCount={selectedInRows}
              deletableCount={deletableSelectedIds.length}
              onDeleteSelected={() => setBatchDeleteModal(true)}
              onClearSelection={clearSelection}
            />
          )}
          {canWrite && !pushEnabled && (
            <div className="shrink-0 border-t bg-surface-variant/50 px-3 py-2.5 text-xs text-muted-foreground">
              {ts(
                'Publishing is off for this repository. You can still pull changes.'
              )}
              {isAdmin && !settingsFromConfig && (
                <Button
                  variant="link"
                  size="xs"
                  className="h-auto px-1 py-0 text-xs"
                  onClick={() => setEditingSettings(true)}
                >
                  {ts('Turn on publishing')}
                </Button>
              )}
            </div>
          )}
        </section>

        {wide && (
          <section
            aria-label={ts('File')}
            className="hidden min-w-0 flex-1 lg:flex lg:flex-col"
          >
            {activeRow ? (
              <SyncItemPanel
                openPath={openPath}
                key={activeRow.itemId}
                row={activeRow}
                remoteNode={remoteNode}
                sourceId={sourceId}
                actions={itemActions}
                refreshKey={refreshKey}
              />
            ) : (
              <div className="flex h-full items-center justify-center p-6 text-center text-xs text-muted-foreground">
                {ts('Select a file to see how it differs from the repository.')}
              </div>
            )}
          </section>
        )}
      </div>

      {settingsDialog}

      {/* A narrow window shows a file in a dialog. */}
      <Dialog
        open={!!dialogRow}
        onOpenChange={(open) => !open && setActiveItem(null)}
      >
        <DialogContent
          hideCloseButton
          className="flex h-[85vh] max-w-5xl flex-col gap-0 overflow-hidden p-0"
        >
          <DialogTitle className="sr-only">{dialogRow?.itemId}</DialogTitle>
          <DialogDescription className="sr-only">
            {ts('How the file differs from the repository')}
          </DialogDescription>
          {dialogRow && (
            <SyncItemPanel
              openPath={openPath}
              row={dialogRow}
              remoteNode={remoteNode}
              sourceId={sourceId}
              actions={itemActions}
              refreshKey={refreshKey}
              onClose={() => setActiveItem(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Publish one item */}
      <Dialog
        open={!!publishTarget}
        onOpenChange={(open) =>
          !open && !isPublishing && setPublishTarget(null)
        }
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base">
              {ts('Publish {item}', { item: publishItem ?? '' })}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {publishTarget?.remoteDeleted
                ? ts('Publishing restores the file in the repository.')
                : publishConflict
                  ? ts(
                      'The repository changed this file too. Publishing replaces its version with the one here.'
                    )
                  : ts('Commits the file to {branch} and pushes it.', {
                      branch: branch,
                    })}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              if (publishItem && !isPublishing) {
                void handlePublishItem(publishItem, publishConflict);
              }
            }}
          >
            <Label htmlFor="commit-message" className="text-xs">
              {ts('Commit message')}
            </Label>
            <Input
              id="commit-message"
              className="h-8 text-sm"
              placeholder={ts('Update {item}', { item: publishItem ?? '' })}
              value={itemMessage}
              onChange={(e) => setItemMessage(e.target.value)}
              autoFocus
            />
            <DialogFooter className="pt-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isPublishing}
                onClick={() => setPublishTarget(null)}
              >
                {ts('Cancel')}
              </Button>
              <Button
                type="submit"
                variant={publishConflict ? 'destructive' : 'primary'}
                size="sm"
                disabled={isPublishing}
              >
                {isPublishing ? <Spinner /> : <ArrowUpFromLine />}
                {publishTarget?.remoteDeleted
                  ? ts('Restore and publish')
                  : publishConflict
                    ? ts('Replace and publish')
                    : ts('Publish')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Revert Confirmation Modal */}
      <ConfirmModal
        title={
          revertItem?.remoteDeleted
            ? ts('Accept deletion')
            : ts('Discard changes')
        }
        buttonText={
          revertItem?.remoteDeleted ? ts('Delete local file') : ts('Discard')
        }
        initialFocus="cancel"
        visible={!!revertItem}
        dismissModal={() => setRevertItem(null)}
        onSubmit={() => {
          if (revertItem) {
            void handleDiscard(revertItem.itemId);
          }
          setRevertItem(null);
        }}
      >
        <p className="text-sm text-muted-foreground">
          <I18nTemplate
            text={
              revertItem?.remoteDeleted
                ? 'Delete the local file {item}? This cannot be undone.'
                : 'Discard local changes to {item}? This cannot be undone.'
            }
            values={{
              item: (
                <span className="font-mono font-medium text-foreground">
                  {revertItem?.itemId}
                </span>
              ),
            }}
          />
        </p>
      </ConfirmModal>

      {/* Forget Dialog */}
      <ForgetDialog
        open={!!forgetItem}
        itemId={forgetItem || ''}
        isForgetting={reconcile.isForgetting}
        onConfirm={async () => {
          if (forgetItem && (await reconcile.handleForget(forgetItem))) {
            setForgetItem(null);
            setActiveItem(null);
          }
        }}
        onCancel={() => setForgetItem(null)}
      />

      {/* Delete Dialog */}
      <DeleteDialog
        open={!!deleteItem}
        itemId={deleteItem || ''}
        itemStatus={
          (deleteItem && rowByID.get(deleteItem)?.item.status) ||
          SyncStatus.synced
        }
        isDeleting={reconcile.isDeleting}
        onConfirm={async (force) => {
          if (deleteItem && (await reconcile.handleDelete(deleteItem, force))) {
            setDeleteItem(null);
            setActiveItem(null);
          }
        }}
        onCancel={() => setDeleteItem(null)}
      />

      {/* Move Dialog */}
      <MoveDialog
        open={!!moveItem}
        itemId={moveItem || ''}
        itemStatus={
          (moveItem && rowByID.get(moveItem)?.item.status) || SyncStatus.synced
        }
        isMoving={reconcile.isMoving}
        onConfirm={async (newItemId, message, force) => {
          if (
            moveItem &&
            (await reconcile.handleMove(moveItem, newItemId, message, force))
          ) {
            setMoveItem(null);
            setActiveItem(newItemId);
          }
        }}
        onCancel={() => setMoveItem(null)}
      />

      {/* Cleanup Dialog */}
      <CleanupDialog
        open={cleanupModal}
        missingCount={missingCount}
        isCleaningUp={reconcile.isCleaningUp}
        onConfirm={async () => {
          if (await reconcile.handleCleanup()) {
            setCleanupModal(false);
          }
        }}
        onCancel={() => setCleanupModal(false)}
      />

      {/* Delete Missing Dialog */}
      <DeleteMissingDialog
        open={deleteMissingModal}
        missingCount={missingCount}
        isDeletingMissing={reconcile.isDeletingMissing}
        onConfirm={async (message) => {
          if (await reconcile.handleDeleteMissing(message)) {
            setDeleteMissingModal(false);
          }
        }}
        onCancel={() => setDeleteMissingModal(false)}
      />

      {/* Batch Delete Dialog */}
      <BatchDeleteDialog
        open={batchDeleteModal}
        itemIds={deletableSelectedIds}
        hasModifiedOrConflict={hasModifiedOrConflictInSelection}
        isDeletingBatch={reconcile.isDeletingBatch}
        onConfirm={async (message, force) => {
          if (
            await reconcile.handleDeleteBatch(
              deletableSelectedIds,
              message,
              force
            )
          ) {
            setBatchDeleteModal(false);
            setSelectedItems(new Set());
            userTouchedSelectionRef.current = false;
          }
        }}
        onCancel={() => setBatchDeleteModal(false)}
      />
    </div>
  );
}

/** A notice above the files, in the tone of what it reports. */
function Banner({
  tone,
  icon: Icon,
  children,
}: {
  tone: 'error' | 'info';
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex shrink-0 items-start gap-2 rounded-md border px-3 py-2 text-xs',
        tone === 'error'
          ? 'border-destructive/30 bg-destructive/10 text-destructive'
          : 'border-border bg-muted/50 text-foreground'
      )}
    >
      <Icon className="mt-px size-3.5 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
