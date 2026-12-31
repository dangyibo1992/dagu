// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { UserRole, type components } from '@/api/v1/schema';
import { Button } from '@/components/ui/button';
import { FieldSelect } from '@/components/ui/field-select';
import { Input } from '@/components/ui/input';
import { AppBarContext } from '@/contexts/AppBarContext';
import {
  useAuth,
  useCanViewAuditLogs,
  useIsAdmin,
} from '@/contexts/AuthContext';
import { useConfig } from '@/contexts/ConfigContext';
import { useProjects } from '@/contexts/ProjectContext';
import { useI18n } from '@/i18n/I18nProvider';
import { useClient } from '@/hooks/api';
import dayjs from '@/lib/dayjs';
import { selectableProjects } from '@/lib/project';
import { roleAtLeast } from '@/lib/workspaceAccess';
import {
  ChevronLeft,
  ChevronRight,
  Filter,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useContext, useEffect, useState } from 'react';
import { auditDates, CustomDates, type DateFilter } from './AuditDates';
import { AuditEntryDetailsDrawer } from './AuditEntryDetailsDrawer';
import {
  actionLabel,
  auditMetadata,
  AuditResult,
  results,
  sourceLabels,
  type AuditEntry,
} from './auditPresentation';

const PAGE_SIZE = 50;
// Header and rows must hide the source column at the same breakpoint.
const auditGrid =
  'grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] @[36rem]:grid-cols-[5rem_1fr_1.2fr_1.5fr_1fr_1rem] @[46rem]:grid-cols-[5rem_1fr_1.2fr_1.5fr_1fr_1fr_1rem] items-center gap-x-2 px-3';
const categories = {
  terminal: 'Terminal',
  user: 'User',
  dag: 'DAG',
  api_key: 'API Key',
  webhook: 'Webhook',
  notification: 'Notification',
  git_sync: 'Git Sync',
  doc: 'Wiki',
  mcp: 'MCP',
  secret: 'Secret',
  connection: 'Connection',
  workspace: 'Workspace',
  system: 'System',
  agent: 'Agent',
};
const advancedFields = {
  action: 'Action',
  workspace: 'Workspace',
  credentialId: 'Credential ID',
  correlationId: 'Correlation ID',
  resourceId: 'Resource ID',
  mcpTool: 'MCP tool',
};
const defaults = {
  source: '',
  result: '',
  category: '',
  surface: '',
  action: '',
  workspace: '',
  credentialId: '',
  correlationId: '',
  resourceId: '',
  mcpTool: '',
  search: '',
};
type Filters = typeof defaults;
type QuickFilterValue = 'all' | 'mcp' | 'rest' | 'failed' | 'denied';

export function getQuickFilterValue(
  category: string,
  source: string,
  surface: string,
  result: string
): QuickFilterValue {
  if (category === 'mcp' && source === 'mcp' && surface === 'mcp') return 'mcp';
  if (source === 'rest' && surface === 'rest_api') return 'rest';
  return result === 'failed' || result === 'denied' ? result : 'all';
}

function options(values: Record<string, string>) {
  return Object.entries(values).map(([value, label]) => ({ value, label }));
}

export default function AuditLogsPage() {
  const { user } = useAuth();
  const { selectedRemoteNode, setTitle } = useContext(AppBarContext);
  const { enabled, project } = useProjects();
  const canView = useCanViewAuditLogs();
  const admin = useIsAdmin();
  const { t, ts } = useI18n();
  const remoteNode = selectedRemoteNode || 'local';
  useEffect(() => {
    setTitle(t('navigation.auditLogs'));
  }, [setTitle, t]);
  if (!canView)
    return (
      <p className="text-muted-foreground">
        {ts('You do not have permission to access this page.')}
      </p>
    );
  if (enabled && !project)
    return <p className="text-muted-foreground">{t('common.loading')}</p>;
  // Remount on every access boundary so rows and open details can never cross scopes.
  return (
    <ScopedAudit
      key={JSON.stringify([remoteNode, enabled, project, user?.id, admin])}
      remoteNode={remoteNode}
      admin={admin}
    />
  );
}

function ScopedAudit({
  remoteNode,
  admin,
}: {
  remoteNode: string;
  admin: boolean;
}) {
  const { t } = useI18n();
  const { enabled, projects, project, selectProject } = useProjects();
  const [global, setGlobal] = useState(false);
  const scopes = selectableProjects(projects)
    .filter((p) => admin || roleAtLeast(p.role, UserRole.manager))
    .map((p) => ({ value: p.name, label: p.displayName || p.name }));
  if (admin) scopes.push({ value: '', label: t('common.global') });
  const selected = enabled && !global ? project : '';
  return (
    <AuditList
      key={selected}
      project={selected}
      remoteNode={remoteNode}
      scope={
        enabled && scopes.length > 1 ? (
          <FieldSelect
            aria-label={t('localAudit.scope')}
            className="max-w-[min(16rem,55vw)]"
            options={scopes}
            value={selected}
            onValueChange={(next) => {
              setGlobal(!next);
              if (next && next !== project) selectProject(next);
            }}
          />
        ) : (
          <span className="text-xs text-muted-foreground break-all">
            {scopes.find((p) => p.value === selected)?.label || selected}
          </span>
        )
      }
    />
  );
}

function AuditList({
  remoteNode,
  project,
  scope,
}: {
  remoteNode: string;
  project: string;
  scope: React.ReactNode;
}) {
  const { ts, t } = useI18n();
  const { tzOffsetInSec, connectionsEnabled } = useConfig();
  const client = useClient();
  const [advanced, setAdvanced] = useState(false);
  const [selected, setSelected] = useState<AuditEntry | null>(null);
  const [page, setPage] = useState<components['schemas']['AuditLogsResponse']>({
    entries: [],
    total: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<
    null | 'denied' | 'loadError' | 'unavailable'
  >(null);
  const [generation, setGeneration] = useState(0);
  const [offset, setOffset] = useState(0);
  const [dates, setDates] = useState<DateFilter>(
    () => auditDates('today', tzOffsetInSec)!
  );
  const [period, setPeriod] = useState('today');
  const [draft, setDraft] = useState(defaults);
  const [filters, setFilters] = useState(defaults);
  const update = (next: Filters) => {
    setFilters(next);
    setOffset(0);
  };
  const change = (partial: Partial<Filters>) => {
    const next = { ...draft, ...partial };
    setDraft(next);
    update(next);
  };
  // Text fields share a debounce and a single page reset.
  useEffect(() => {
    if (draft === filters) return;
    const timer = window.setTimeout(() => {
      setFilters(draft);
      setOffset(0);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [draft, filters]);
  const applyDates = (next: DateFilter) => {
    setDates(next);
    setOffset(0);
  };
  const choosePeriod = (value: string) => {
    setPeriod(value);
    const range = auditDates(value, tzOffsetInSec);
    if (range) applyDates(range);
  };
  const presets = {
    today: ts('Today'),
    hour: t('localAudit.hour'),
    yesterday: ts('Yesterday'),
    last7days: ts('Last 7 days'),
    last30days: ts('Last 30 days'),
    thisWeek: ts('This week'),
    thisMonth: ts('This month'),
    date: ts('Date'),
    month: ts('Month'),
    year: ts('Year'),
    custom: ts('Custom'),
    all: t('localAudit.allTime'),
  };
  const sources = sourceLabels(t);
  const quick = getQuickFilterValue(
    draft.category,
    draft.source,
    draft.surface,
    draft.result
  );
  const count = Object.entries(draft).filter(
    ([key, v]) => !['search', 'result', 'source'].includes(key) && v.trim()
  ).length;
  const quickFilter = (value: QuickFilterValue) => {
    change({
      ...defaults,
      source: value === 'mcp' || value === 'rest' ? value : '',
      category: value === 'mcp' ? 'mcp' : '',
      surface: value === 'mcp' ? 'mcp' : value === 'rest' ? 'rest_api' : '',
      result: value === 'failed' || value === 'denied' ? value : '',
    });
  };
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      setLoading(true);
      try {
        const query = {
          ...Object.fromEntries(
            Object.entries(filters)
              .filter(([, v]) => v.trim())
              .map(([k, v]) => [k, v.trim()])
          ),
          remoteNode,
          limit: PAGE_SIZE,
          offset,
          // Explicit null suppresses the client's implicit current project for global queries.
          project: project || (null as never),
          globalOnly: project ? undefined : true,
          startTime: dates.startTime,
          endTime: dates.endTime,
        };
        const { data: next, response } = await client.GET('/audit', {
          signal,
          params: { query },
        });
        if (signal.aborted) return;
        if (!next) {
          setPage({ entries: [], total: 0 });
          setSelected(null);
          setError(
            response.status === 403 || response.status === 401
              ? 'denied'
              : response.status === 503
                ? 'unavailable'
                : 'loadError'
          );
          return;
        }
        setPage({ entries: next.entries ?? [], total: next.total ?? 0 });
        setError(null);
      } catch {
        if (signal.aborted) return;
        setPage({ entries: [], total: 0 });
        setSelected(null);
        setError('loadError');
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [client, remoteNode, project, filters, offset, dates, generation]);
  const refresh = () => {
    const range = auditDates(dates.period, tzOffsetInSec);
    if (range) setDates(range);
    setGeneration((g) => g + 1);
  };
  const activeFilters =
    Object.values(draft).some((v) => v.trim()) || period !== 'today';
  const reset = () => {
    change(defaults);
    choosePeriod('today');
  };
  const now =
    tzOffsetInSec === undefined
      ? dayjs()
      : dayjs().utcOffset(tzOffsetInSec / 60);
  const filterLabel = count
    ? ts('Filters ({count})', { count })
    : ts('Filters');
  return (
    <section className="@container flex min-w-0 flex-col gap-3 h-full">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-lg font-semibold tracking-tight">
          {t('navigation.auditLogs')}
        </h1>
        {scope}
        <Button
          variant="outline"
          size="icon-sm"
          className="size-7"
          disabled={loading}
          aria-label={ts(
            loading ? 'Refreshing audit logs' : 'Refresh audit logs'
          )}
          onClick={refresh}
        >
          <RefreshCw
            aria-hidden
            className={loading ? 'size-3.5 animate-spin' : 'size-3.5'}
          />
        </Button>
      </header>
      <div className="flex flex-wrap gap-2 items-center">
        <label className="relative min-w-0 grow basis-full @[42rem]:basis-48">
          <Search
            aria-hidden
            className="size-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            className="pl-7 h-7 text-xs"
            autoComplete="off"
            aria-label={t('localAudit.search')}
            placeholder={t('localAudit.search')}
            value={draft.search}
            onChange={(e) => setDraft({ ...draft, search: e.target.value })}
          />
        </label>
        <FieldSelect
          aria-label={ts('Time range')}
          options={options(presets)}
          value={period}
          onValueChange={choosePeriod}
        />
        <FieldSelect
          aria-label={ts('Source')}
          options={options({ '': ts('All Sources'), ...sources })}
          value={draft.source}
          onValueChange={(source) => change({ source })}
        />
        <FieldSelect
          aria-label={ts('Result')}
          options={[
            { value: '', label: ts('All Results') },
            ...options(results).map((o) => ({
              ...o,
              label:
                o.value === 'denied' ? t('localAudit.denied') : ts(o.label),
            })),
          ]}
          value={draft.result}
          onValueChange={(result) => change({ result })}
        />
        <Button
          variant={advanced || count ? 'secondary' : 'outline'}
          size="sm"
          className="h-7 px-2 text-xs"
          aria-expanded={advanced}
          aria-label={filterLabel}
          title={filterLabel}
          onClick={() => setAdvanced(!advanced)}
        >
          <Filter aria-hidden className="size-3.5" />
          {count || null}
        </Button>
        {activeFilters && !advanced && (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            aria-label={ts('Clear all filters')}
            onClick={reset}
          >
            {ts('Clear all')}
          </Button>
        )}
      </div>
      {(period === 'date' ||
        period === 'month' ||
        period === 'year' ||
        period === 'custom') && (
        <CustomDates key={period} period={period} onApply={applyDates} />
      )}
      {advanced && (
        <div className="rounded-md border p-2 space-y-2">
          <div className="flex flex-wrap items-center gap-1">
            {(['all', 'mcp', 'rest', 'failed', 'denied'] as const).map((k) => (
              <Button
                key={k}
                size="sm"
                className="h-7 text-xs px-2"
                aria-pressed={quick === k}
                variant={quick === k ? 'secondary' : 'ghost'}
                aria-label={ts(
                  {
                    all: 'All audit entries',
                    mcp: 'MCP audit entries',
                    rest: 'REST audit entries',
                    failed: 'Failed audit entries',
                    denied: 'Denied audit entries',
                  }[k]
                )}
                onClick={() => quickFilter(k)}
              >
                {ts(
                  {
                    all: 'All',
                    mcp: 'MCP',
                    rest: 'REST',
                    failed: 'Failed',
                    denied: 'Denied',
                  }[k]
                )}
              </Button>
            ))}
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto h-7 text-xs"
              onClick={reset}
              aria-label={ts('Clear all filters')}
            >
              {ts('Clear all')}
            </Button>
          </div>
          <div className="grid gap-2 grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))]">
            <FieldSelect
              className="w-full"
              aria-label={ts('Category')}
              options={options({
                '': 'All Categories',
                ...categories,
                remote_node: t('navigation.remoteNode'),
              })
                .filter((o) => o.value !== 'connection' || connectionsEnabled)
                .map((o) => ({ ...o, label: ts(o.label) }))}
              value={draft.category}
              onValueChange={(category) => change({ category })}
            />
            <FieldSelect
              className="w-full"
              aria-label={ts('Surface')}
              options={options({
                '': ts('All Surfaces'),
                rest_api: 'REST API',
                mcp: 'MCP',
                a2a: 'A2A',
              })}
              value={draft.surface}
              onValueChange={(surface) => change({ surface })}
            />
            {Object.entries(advancedFields).map(([key, label]) => (
              <Input
                key={key}
                autoComplete="off"
                className="h-7 text-xs"
                aria-label={ts(label)}
                placeholder={ts(label)}
                value={draft[key as keyof Filters]}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              />
            ))}
          </div>
        </div>
      )}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {t(`localAudit.${error}`)}
        </p>
      ) : (
        <div
          className="min-h-32 overflow-auto rounded-md border bg-card"
          aria-busy={loading}
        >
          <table className="block w-full text-xs">
            <thead className="sticky top-0 z-10 hidden bg-muted text-muted-foreground @[36rem]:block">
              <tr
                className={`${auditGrid} gap-y-2 border-b py-2 text-left [&_th]:font-medium`}
              >
                <th>{t('localAudit.time')}</th>
                <th>{t('localAudit.actor')}</th>
                <th>{ts('Action')}</th>
                <th>{t('localAudit.target')}</th>
                <th className="hidden @[46rem]:block">{ts('Source')}</th>
                <th>{ts('Result')}</th>
                <th>
                  <span className="sr-only">{t('common.details')}</span>
                </th>
              </tr>
            </thead>
            <tbody className="block divide-y">
              {!page.entries.length ? (
                <tr className="block">
                  <td
                    colSpan={7}
                    className="block py-10 text-center text-muted-foreground"
                  >
                    {ts(
                      loading
                        ? 'Loading audit logs...'
                        : 'No audit log entries found'
                    )}
                  </td>
                </tr>
              ) : (
                page.entries.map((entry) => {
                  const { target, details } = auditMetadata(entry);
                  const stamp =
                    tzOffsetInSec === undefined
                      ? dayjs(entry.timestamp)
                      : dayjs(entry.timestamp).utcOffset(tzOffsetInSec / 60);
                  const actor = entry.username || entry.userId || '—';
                  const label = actionLabel(entry.action, t);
                  const summary = Object.entries(details)
                    .slice(0, 3)
                    .map(([key, value]) => {
                      if (Array.isArray(value))
                        return ts(
                          value.length === 1
                            ? '{key}: {count} item'
                            : '{key}: {count} items',
                          { key, count: value.length }
                        );
                      if (value && typeof value === 'object')
                        return ts('{key}: structured data', { key });
                      return key + ': ' + String(value);
                    })
                    .join(' • ');
                  return (
                    <tr
                      key={entry.id}
                      tabIndex={0}
                      onClick={() => setSelected(entry)}
                      onKeyDown={(ev) => {
                        if (
                          ev.target === ev.currentTarget &&
                          (ev.key === 'Enter' || ev.key === ' ')
                        ) {
                          ev.preventDefault();
                          setSelected(entry);
                        }
                      }}
                      className={`${auditGrid} cursor-pointer gap-y-1 py-2.5 hover:bg-muted/60 focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&_td]:min-w-0 [&_td]:[overflow-wrap:anywhere]`}
                    >
                      <td className="font-mono text-muted-foreground">
                        <time
                          dateTime={entry.timestamp}
                          title={stamp.format('YYYY-MM-DD HH:mm:ss Z')}
                        >
                          {!stamp.isSame(now, 'day') && (
                            <span className="block">
                              {stamp.format('YYYY-MM-DD')}
                            </span>
                          )}
                          {stamp.format('HH:mm:ss')}
                        </time>
                      </td>
                      <td className="font-medium">
                        {actor}
                        {(entry.project || entry.workspace) && (
                          <span className="sr-only">
                            {entry.project || entry.workspace}
                          </span>
                        )}
                      </td>
                      <td
                        className="@max-[36rem]:row-start-2"
                        title={entry.action}
                      >
                        {label}
                      </td>
                      <td className="@max-[36rem]:col-span-2 font-mono">
                        <span className="line-clamp-2">
                          {target || summary || '—'}
                        </span>
                      </td>
                      <td className="hidden text-muted-foreground @[46rem]:block">
                        {entry.source
                          ? Object.prototype.hasOwnProperty.call(
                              sources,
                              entry.source
                            )
                            ? sources[entry.source]
                            : entry.source
                          : '—'}
                      </td>
                      <td className="@max-[36rem]:col-start-3 @max-[36rem]:row-start-1">
                        <AuditResult value={entry.result} />
                      </td>
                      <td className="hidden @[36rem]:block">
                        <button
                          className="cursor-pointer text-muted-foreground"
                          aria-label={t('localAudit.details', {
                            action: label,
                          })}
                          type="button"
                        >
                          <ChevronRight className="size-4" aria-hidden />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}
      {!error && (
        <footer className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="mr-auto" aria-live="polite">
            {page.total > PAGE_SIZE
              ? ts('Showing {start} - {end} of {total} entries', {
                  start: offset + 1,
                  end: offset + page.entries.length,
                  total: page.total,
                })
              : ts('{count} items', { count: page.total })}
          </span>
          <span className="font-mono">{now.format('YYYY-MM-DD · [UTC]Z')}</span>
          {(offset > 0 || page.total > PAGE_SIZE) && (
            <>
              <Button
                size="icon-sm"
                variant="outline"
                aria-label={t('common.previous')}
                disabled={loading || offset === 0}
                onClick={() => setOffset(offset - PAGE_SIZE)}
              >
                <ChevronLeft />
              </Button>
              <Button
                size="icon-sm"
                variant="outline"
                aria-label={t('common.next')}
                disabled={loading || offset + PAGE_SIZE >= page.total}
                onClick={() => setOffset(offset + PAGE_SIZE)}
              >
                <ChevronRight />
              </Button>
            </>
          )}
        </footer>
      )}
      <AuditEntryDetailsDrawer
        entry={selected}
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        onRelated={(correlationId) => {
          setSelected(null);
          change({ ...defaults, correlationId });
          choosePeriod('all');
          setAdvanced(true);
        }}
      />
    </section>
  );
}
