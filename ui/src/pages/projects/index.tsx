// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import React from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArchiveRestore,
  FileText,
  FolderX,
  Folders,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { ProjectState, type UserRole, type components } from '@/api/v1/schema';
import {
  InlineLoadError,
  LoadErrorState,
  PageLoading,
} from '@/components/PageStates';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { ToggleButton, ToggleGroup } from '@/components/ui/toggle-group';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import Title from '@/components/ui/title';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useConfig } from '@/contexts/ConfigContext';
import { useProjects } from '@/contexts/ProjectContext';
import { useQuery } from '@/hooks/api';
import { useI18n } from '@/i18n/I18nProvider';
import { DEFAULT_PROJECT_NAME, findProject, type Project } from '@/lib/project';
import { isNotFoundQueryError } from '@/lib/queryErrors';
import {
  CreateProjectDialog,
  DeleteProjectDialog,
  DeleteStateDialog,
  DisplayNameDialog,
  RestoreProjectDialog,
  type UnattachedProject,
} from '@/components/project/ProjectDialogs';

const MIGRATION_REPORT_PATH = '/projects/migration-report';
const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  manager: 'Manager',
  developer: 'Developer',
  operator: 'Operator',
  viewer: 'Viewer',
};

type UnattachedStateDir = components['schemas']['UnattachedStateDir'];

/** Groups unattached state directories by the project name they record. */
function unattachedProjects(dirs: UnattachedStateDir[]): UnattachedProject[] {
  const byName = new Map<string, string[]>();
  for (const dir of dirs) {
    byName.set(dir.name, [...(byName.get(dir.name) ?? []), dir.path]);
  }
  return [...byName]
    .map(([name, paths]) => ({ name, paths }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Lists every project for admins, with the projects that need their
 * attention, and creates, renames, and deletes projects.
 */
export default function ProjectsPage(): React.ReactElement {
  const { t, ts } = useI18n();
  const appBar = React.useContext(AppBarContext);
  const config = useConfig();
  const remoteNode = appBar.selectedRemoteNode || 'local';
  const { refresh: refreshSelector } = useProjects();
  const [creating, setCreating] = React.useState(false);
  const [renaming, setRenaming] = React.useState<Project | null>(null);
  const [deleting, setDeleting] = React.useState<Project | null>(null);
  const [restoring, setRestoring] = React.useState<UnattachedProject | null>(
    null
  );
  const [deletingState, setDeletingState] =
    React.useState<UnattachedProject | null>(null);

  const { setTitle } = appBar;
  React.useEffect(() => {
    setTitle(t('navigation.projects'));
  }, [setTitle, t]);

  const list = useQuery('/projects', {
    params: { query: { remoteNode } },
  });
  const projects = list.data?.projects ?? [];
  const unattached = React.useMemo(
    () => unattachedProjects(list.data?.unattachedStateDirs ?? []),
    [list.data?.unattachedStateDirs]
  );

  // The list here and the project selector both change with each project.
  const changed = () => {
    void list.mutate();
    refreshSelector();
  };

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-96">
          <Title>{t('navigation.projects')}</Title>
          <p className="mt-1 text-sm text-muted-foreground">
            {ts(
              'Each project has its own DAGs, runs, settings, and access. Pages show its display name; links and the CLI use its name.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {config?.authMode === 'builtin' && (
            <Button asChild size="sm" variant="outline" className="h-8">
              <Link to="/users">
                <Users aria-hidden />
                {t('navigation.users')}
              </Link>
            </Button>
          )}
          {/* The dialog checks a new name against the loaded list. */}
          <Button
            size="sm"
            variant="primary"
            className="h-8"
            disabled={!list.data}
            onClick={() => setCreating(true)}
          >
            <Plus className="h-4 w-4" />
            {ts('New project')}
          </Button>
        </div>
      </div>

      <MigrationReportNotice remoteNode={remoteNode} />
      <PathWarnings warnings={list.data?.warnings ?? []} />
      <UnattachedState
        unattached={unattached}
        onRestore={setRestoring}
        onDelete={setDeletingState}
      />

      {!list.data && list.error && (
        <LoadErrorState
          title={ts("Couldn't load the projects")}
          error={list.error}
          onRetry={() => void list.mutate()}
        />
      )}
      {!list.data && !list.error && <PageLoading />}
      {list.data && (
        <ProjectList
          key={remoteNode}
          projects={projects}
          onRename={setRenaming}
          onDelete={setDeleting}
        />
      )}

      <CreateProjectDialog
        open={creating}
        projects={projects}
        onClose={() => setCreating(false)}
        onCreated={() => {
          setCreating(false);
          changed();
        }}
      />
      <DisplayNameDialog
        project={renaming}
        onClose={() => setRenaming(null)}
        onSaved={() => {
          setRenaming(null);
          changed();
        }}
      />
      <RestoreProjectDialog
        unattached={restoring}
        onClose={() => setRestoring(null)}
        onRestored={() => {
          setRestoring(null);
          changed();
        }}
      />
      <DeleteStateDialog
        unattached={deletingState}
        onClose={() => setDeletingState(null)}
        onDeleted={() => {
          setDeletingState(null);
          void list.mutate();
        }}
      />
      <DeleteProjectDialog
        project={deleting}
        onClose={() => {
          setDeleting(null);
          // A delete that failed while removing files leaves the project
          // marked deleting, which the list and the selector then show.
          changed();
        }}
        onDeleted={() => {
          setDeleting(null);
          changed();
        }}
      />
    </div>
  );
}

function ProjectList({
  projects,
  onRename,
  onDelete,
}: {
  projects: Project[];
  onRename: (project: Project) => void;
  onDelete: (project: Project) => void;
}): React.ReactElement {
  const { ts, locale } = useI18n();
  const { project } = useProjects();
  const current = findProject(projects, project);
  const [search, setSearch] = React.useState('');
  const [attentionOnly, setAttentionOnly] = React.useState(false);
  const term = search.trim().toLowerCase();
  const matches = term
    ? projects.filter(
        ({ name, displayName }) =>
          name.toLowerCase().includes(term) ||
          displayName.toLowerCase().includes(term)
      )
    : projects;
  const attention = matches.filter(
    ({ state }) =>
      state === ProjectState.missing || state === ProjectState.deleting
  );
  const visible = attentionOnly ? attention : matches;
  const formatter = React.useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    [locale]
  );
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 grow basis-64 @2xl:max-w-sm">
          <Search
            aria-hidden
            className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label={ts('Search projects')}
            placeholder={ts('Project name or display name')}
            className="h-9 px-9"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === 'Escape' &&
                search &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                event.stopPropagation();
                setSearch('');
              }
            }}
          />
          {search && (
            <IconButton
              icon={X}
              label={ts('Clear search (Esc)')}
              size="sm"
              className="absolute right-1 top-1/2 -translate-y-1/2"
              onClick={() => setSearch('')}
            />
          )}
        </div>
        <ToggleGroup
          aria-label={ts('Filter projects by state')}
          className="min-h-9 flex-wrap @max-2xl:grow"
        >
          <ToggleButton
            value="all"
            groupValue={attentionOnly ? 'attention' : 'all'}
            onClick={() => setAttentionOnly(false)}
            className="grow gap-2 tabular-nums"
          >
            {ts('All')} {matches.length.toLocaleString(locale)}
          </ToggleButton>
          <ToggleButton
            value="attention"
            groupValue={attentionOnly ? 'attention' : 'all'}
            onClick={() => setAttentionOnly(true)}
            className="grow gap-2 tabular-nums"
            title={ts('Missing or deleting projects')}
          >
            {ts('Needs attention')} {attention.length.toLocaleString(locale)}
          </ToggleButton>
        </ToggleGroup>
      </div>
      <Table className="table-fixed text-xs @max-2xl:block">
        <TableHeader className="@max-2xl:sr-only">
          <TableRow>
            <TableHead>{ts('Project')}</TableHead>
            <TableHead className="w-32">{ts('State')}</TableHead>
            <TableHead className="w-36">{ts('Your role')}</TableHead>
            <TableHead className="w-48">{ts('Created')}</TableHead>
            <TableHead className="w-14">
              <span className="sr-only">{ts('Actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="@max-2xl:block">
          {!visible.length && (
            <TableRow className="@max-2xl:block">
              <TableCell
                colSpan={5}
                className="py-8 text-center text-sm text-muted-foreground @max-2xl:block"
              >
                <p role="status">
                  {projects.length
                    ? ts('No matching projects')
                    : ts('No projects yet')}
                </p>
                {(search || attentionOnly) && (
                  <Button
                    className="mt-2"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSearch('');
                      setAttentionOnly(false);
                    }}
                  >
                    {ts('Clear all filters')}
                  </Button>
                )}
              </TableCell>
            </TableRow>
          )}
          {visible.map((item) => (
            <ProjectRow
              key={item.name}
              project={item}
              current={current === item}
              formatter={formatter}
              onRename={() => onRename(item)}
              onDelete={() => onDelete(item)}
            />
          ))}
        </TableBody>
      </Table>
    </>
  );
}

function ProjectRow({
  project,
  current,
  formatter,
  onRename,
  onDelete,
}: {
  project: Project;
  current: boolean;
  formatter: Intl.DateTimeFormat;
  onRename: () => void;
  onDelete: () => void;
}): React.ReactElement {
  const { ts } = useI18n();
  const isDefault = project.name === DEFAULT_PROJECT_NAME;
  const deleting = project.state === ProjectState.deleting;
  const created = new Date(project.createdAt);
  return (
    <TableRow
      aria-current={current || undefined}
      className="aria-current:bg-muted/40 @max-2xl:grid @max-2xl:grid-cols-[1fr_auto] @max-2xl:items-center @max-2xl:gap-2 @max-2xl:p-3 @max-2xl:[&>td]:p-0"
    >
      <TableCell className="min-w-0 whitespace-normal [overflow-wrap:anywhere] py-3">
        <div className="flex items-start gap-2">
          <Folders
            aria-hidden
            className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
          />
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="min-w-0 text-sm font-medium text-foreground">
              {project.displayName}
            </span>
            {current && (
              <Badge variant="outline" className="bg-background text-[11px]">
                {ts('Current project')}
              </Badge>
            )}
          </div>
        </div>
        {project.displayName !== project.name && (
          <div className="ml-6 mt-0.5 font-mono text-xs text-muted-foreground">
            {project.name}
          </div>
        )}
        <StateNote state={project.state} />
        {project.inPlaceFiles && project.inPlaceFiles.length > 0 && (
          <InPlaceFiles files={project.inPlaceFiles} />
        )}
      </TableCell>
      <TableCell className="@max-2xl:col-start-1 @max-2xl:row-start-2">
        <StateBadge state={project.state} />
      </TableCell>
      <TableCell className="text-xs text-muted-foreground @max-2xl:col-span-2 @max-2xl:row-start-3">
        <span className="@2xl:hidden">{ts('Your role')} · </span>
        {ts(ROLE_LABELS[project.role])}
      </TableCell>
      <TableCell className="text-xs tabular-nums text-muted-foreground @max-2xl:col-span-2 @max-2xl:row-start-4">
        <span className="@2xl:hidden">{ts('Created')} · </span>
        {Number.isNaN(created.getTime()) ? (
          '—'
        ) : (
          <time dateTime={project.createdAt}>{formatter.format(created)}</time>
        )}
      </TableCell>
      <TableCell className="@max-2xl:col-start-2 @max-2xl:row-start-1 @max-2xl:self-start">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={ts('Actions for {name}', {
                name: project.displayName,
              })}
            >
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {!deleting && (
              <DropdownMenuItem onClick={onRename}>
                <Pencil className="mr-2 h-4 w-4" />
                {ts('Change display name')}
              </DropdownMenuItem>
            )}
            {isDefault ? (
              <DropdownMenuItem disabled>
                <Trash2 className="mr-2 h-4 w-4" />
                {ts('The default project cannot be deleted')}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={onDelete} className="text-destructive">
                <Trash2 className="mr-2 h-4 w-4" />
                {deleting ? ts('Finish delete') : ts('Delete')}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </TableCell>
    </TableRow>
  );
}

function StateBadge({ state }: { state: ProjectState }): React.ReactElement {
  const { ts } = useI18n();
  switch (state) {
    case ProjectState.missing:
      return <Badge variant="warning">{ts('Missing')}</Badge>;
    case ProjectState.deleting:
      return <Badge variant="error">{ts('Deleting')}</Badge>;
    default:
      return <Badge variant="success">{ts('Active')}</Badge>;
  }
}

/** Tells an admin what a state that needs attention means and what to do. */
function StateNote({
  state,
}: {
  state: ProjectState;
}): React.ReactElement | null {
  const { ts } = useI18n();
  let text: string | null = null;
  if (state === ProjectState.missing) {
    text = ts(
      'Its DAG directory is gone, so it is not scheduled. Its runs, settings, and access stay until the directory returns or you delete the project.'
    );
  } else if (state === ProjectState.deleting) {
    text = ts(
      'A delete is running, or stopped after it began removing files. Delete the project again to finish it.'
    );
  }
  if (!text) return null;
  return (
    <p className="ml-6 mt-1 text-xs leading-relaxed text-muted-foreground">
      {text}
    </p>
  );
}

/**
 * Lists the files that run in place as a project's, folded, with what
 * moving one changes.
 */
function InPlaceFiles({ files }: { files: string[] }): React.ReactElement {
  const { ts } = useI18n();
  return (
    <details className="ml-6 mt-1 text-xs text-muted-foreground">
      <summary className="cursor-pointer select-none hover:text-foreground">
        {ts('Files that run in place: {count}', { count: files.length })}
      </summary>
      <p className="mt-1">
        {ts(
          'These DAG files lie outside the project’s DAG directory and run where they are. A DAG that sets no working_dir runs in the folder of its file, so moving one into the DAG directory changes where it runs.'
        )}
      </p>
      <ul className="mt-1 space-y-0.5 font-mono break-all">
        {files.map((file) => (
          <li key={file}>{file}</li>
        ))}
      </ul>
    </details>
  );
}

/** Shows the warnings about the paths that projects use. */
function PathWarnings({
  warnings,
}: {
  warnings: string[];
}): React.ReactElement | null {
  const { ts } = useI18n();
  if (warnings.length === 0) return null;
  return (
    <section
      aria-labelledby="project-path-warnings"
      className="rounded-md border border-warning/30 bg-warning/10 p-3"
    >
      <div className="flex min-w-0 items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
        <div className="min-w-0">
          <h2
            id="project-path-warnings"
            className="text-sm font-medium text-foreground"
          >
            {ts('Path settings to check')}
          </h2>
          <ul className="mt-1 list-disc space-y-1 pl-4 text-sm text-muted-foreground">
            {warnings.map((warning) => (
              <li key={warning} className="[overflow-wrap:anywhere]">
                {warning}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/**
 * Lists the projects that state directories record but the registry lacks,
 * each to restore or to delete.
 */
function UnattachedState({
  unattached,
  onRestore,
  onDelete,
}: {
  unattached: UnattachedProject[];
  onRestore: (unattached: UnattachedProject) => void;
  onDelete: (unattached: UnattachedProject) => void;
}): React.ReactElement | null {
  const { ts } = useI18n();
  if (unattached.length === 0) return null;
  return (
    <section
      aria-labelledby="unattached-state"
      className="rounded-md border border-warning/30 bg-warning/10 p-3"
    >
      <div className="flex min-w-0 items-start gap-2">
        <FolderX className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
        <div className="min-w-0">
          <h2
            id="unattached-state"
            className="text-sm font-medium text-foreground"
          >
            {ts('State of projects that are not registered')}
          </h2>
          <p className="text-sm text-muted-foreground">
            {ts(
              'These state directories hold the runs, logs, and settings of a project that the registry no longer has, as after it was restored from an older backup. A project of the same name cannot be created until you restore or delete them.'
            )}
          </p>
        </div>
      </div>
      <ul className="mt-2 divide-y divide-warning/20">
        {unattached.map((item) => (
          <li
            key={item.name}
            className="flex flex-col items-start gap-3 py-2 pl-6 @2xl:flex-row"
          >
            <div className="min-w-0 flex-1">
              <div className="font-mono text-sm font-medium text-foreground [overflow-wrap:anywhere]">
                {item.name}
              </div>
              <ul className="font-mono text-xs text-muted-foreground break-all">
                {item.paths.map((path) => (
                  <li key={path}>{path}</li>
                ))}
              </ul>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                className="h-8"
                aria-label={ts('Restore {name}', { name: item.name })}
                onClick={() => onRestore(item)}
              >
                <ArchiveRestore className="h-4 w-4" />
                {ts('Restore')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-8 text-destructive"
                aria-label={ts('Delete the state of {name}', {
                  name: item.name,
                })}
                onClick={() => onDelete(item)}
              >
                <Trash2 className="h-4 w-4" />
                {ts('Delete')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Points to the report of the upgrade to projects, when the install has
 * one, with what needs attention in it. A report with no workspace, no
 * move, and nothing to do, as a fresh install records, shows none.
 */
function MigrationReportNotice({
  remoteNode,
}: {
  remoteNode: string;
}): React.ReactElement | null {
  const { t, ts } = useI18n();
  const report = useQuery(
    '/projects/migration-report',
    { params: { query: { remoteNode } } },
    { shouldRetryOnError: false }
  );
  if (report.error && isNotFoundQueryError(report.error)) return null;
  if (!report.data && !report.error) return null;

  const attention = report.data?.attention ?? [];
  if (
    report.data &&
    report.data.projects.length === 0 &&
    report.data.moves.length === 0 &&
    attention.length === 0
  ) {
    return null;
  }
  return (
    <section
      aria-labelledby="migration-report-notice"
      className={
        attention.length > 0
          ? 'rounded-md border border-warning/30 bg-warning/10 p-3'
          : 'rounded-md border border-border bg-card p-3'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <h2
              id="migration-report-notice"
              className="text-sm font-medium text-foreground"
            >
              {t('navigation.migrationReport')}
            </h2>
            {report.data ? (
              <p className="text-sm text-muted-foreground">
                {attention.length > 0
                  ? ts(
                      'Workspaces made into projects: {projects}. Groups that need your attention: {groups}.',
                      {
                        projects: report.data.projects.length,
                        groups: attention.length,
                      }
                    )
                  : ts(
                      'Workspaces made into projects: {projects}. Nothing needs your attention.',
                      { projects: report.data.projects.length }
                    )}
              </p>
            ) : (
              <InlineLoadError
                error={report.error}
                onRetry={() => void report.mutate()}
              />
            )}
          </div>
        </div>
        {report.data && (
          <Button asChild size="sm" variant="outline" className="h-8">
            <Link to={MIGRATION_REPORT_PATH}>{ts('Open report')}</Link>
          </Button>
        )}
      </div>
    </section>
  );
}
