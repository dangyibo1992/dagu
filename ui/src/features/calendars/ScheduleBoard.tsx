// SPDX-License-Identifier: GPL-3.0-or-later
import { useRef, useEffect, useMemo, useState, useContext } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  ArrowUpRight,
  CalendarDays,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { ToggleGroup, ToggleButton } from '@/components/ui/toggle-group';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useConfig } from '@/contexts/ConfigContext';
import { useProjectQuery } from '@/contexts/ProjectContext';
import { useClient, useQuery } from '@/hooks/api';
import { useI18n } from '@/i18n/I18nProvider';
import { projectLink } from '@/lib/project';
import { workspaceSelectionQuery } from '@/lib/workspace';
import { buildDAGRunPageURL } from '@/features/dag-runs/lib/dagRunUrls';
import { cn } from '@/lib/utils';
import { statusLabelText } from '@/lib/status-utils';
import dayjs from '@/lib/dayjs';
import {
  dagPath,
  useScopedRemoteNode,
  useFollowAppBarRemoteNode,
} from './navigation';
import {
  type Entry,
  type State,
  states,
  exception,
  rangeOf,
  dayLabels,
  loadSchedule,
  type Scope,
} from './schedule';

const WEEK_LIMIT = 10;
const DAY_PAGE = 20;
const tones: Record<State, string> = {
  planned: 'bg-slate-400',
  excluded: 'bg-indigo-400',
  running: 'bg-sky-500',
  waiting: 'bg-amber-500',
  success: 'bg-emerald-500',
  failed: 'bg-red-500',
  expired: 'bg-orange-600',
  missed: 'bg-fuchsia-500',
  other: 'bg-stone-500',
};
const selectClass =
  'h-8 min-w-0 max-w-48 rounded-md border bg-background px-2 text-xs';
type Filters = { text: string; status: string; tag: string; only: boolean };
const empty = { text: '', status: '', tag: '', only: false };
function match(event: Entry, f: Filters) {
  return (
    (!f.only || exception(event)) &&
    (!f.status || f.status === event.state) &&
    (!f.tag || event.tags.includes(f.tag)) &&
    event.name.toLowerCase().includes(f.text.trim().toLowerCase())
  );
}
function FiltersBar({
  filters: f,
  set,
  tags,
}: {
  filters: Filters;
  set: (f: Filters) => void;
  tags: string[];
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        type="search"
        className="h-8 w-48 max-w-full text-sm"
        aria-label={t('schedule.search')}
        placeholder={t('schedule.search')}
        value={f.text}
        onChange={(e) => set({ ...f, text: e.target.value })}
      />
      <select
        className={selectClass}
        aria-label={t('schedule.all')}
        value={f.status}
        onChange={(e) => set({ ...f, status: e.target.value, only: false })}
      >
        <option value="">{t('schedule.all')}</option>
        {states.map((s) => (
          <option key={s} value={s}>
            {t(`schedule.${s}`)}
          </option>
        ))}
      </select>
      <select
        className={selectClass}
        aria-label={t('schedule.tags')}
        value={f.tag}
        onChange={(e) => set({ ...f, tag: e.target.value })}
      >
        <option value="">{t('schedule.tags')}</option>
        {tags.map((tag) => (
          <option key={tag}>{tag}</option>
        ))}
      </select>
      <label className="flex cursor-pointer items-center gap-2 text-xs">
        <input
          type="checkbox"
          checked={f.only}
          onChange={(e) => set({ ...f, status: '', only: e.target.checked })}
        />
        {t('schedule.only')}
      </label>
    </div>
  );
}

function Summary({ rows }: { rows: Entry[] }) {
  const { t } = useI18n();
  const flows = new Set(rows.map((e) => JSON.stringify([e.name, e.workspace])))
    .size;
  const counts = states
    .map((state) => ({
      state,
      n: rows.filter((e) => e.state === state).length,
    }))
    .filter((x) => x.n);
  return (
    <div className="space-y-2 text-xs tabular-nums">
      <div className="text-muted-foreground">
        <strong className="text-foreground">{rows.length}</strong>{' '}
        {t('schedule.runs')} · {flows} {t('schedule.flows')}
      </div>
      <div className="flex h-1.5 overflow-hidden rounded-full">
        {counts.map(({ state, n }) => (
          <span
            key={state}
            className={tones[state]}
            style={{ width: (n / rows.length) * 100 + '%' }}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-2 gap-y-1">
        {counts.map(({ state, n }) => (
          <span
            key={state}
            title={t(`schedule.${state}`)}
            className="inline-flex items-center gap-1"
          >
            <span className={cn('size-2 rounded-full', tones[state])} />
            <span
              className={
                state === 'excluded' ? 'text-muted-foreground' : 'sr-only'
              }
            >
              {t(`schedule.${state}`)}
            </span>
            {n}
          </span>
        ))}
      </div>
    </div>
  );
}
function href(e: Entry, scope: Scope) {
  const { remoteNode, project } = scope;
  return e.run
    ? projectLink(
        buildDAGRunPageURL({
          rootDAGRunName: e.name,
          rootDAGRunId: e.run.dagRunId,
          remoteNode,
          workspace: e.workspace || scope.workspace,
          fileName: e.file,
        }),
        project ?? ''
      )
    : dagPath(e.file, remoteNode, { workspace: e.workspace, project });
}
function Timeline({
  rows,
  scope,
  lazy = false,
}: {
  rows: Timed[];
  scope: Scope;
  lazy?: boolean;
}) {
  const { t, ts } = useI18n();
  const size = lazy ? DAY_PAGE : 60;
  const [limit, setLimit] = useState(size);
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = sentinel.current;
    if (
      !lazy ||
      !target ||
      limit >= rows.length ||
      typeof IntersectionObserver === 'undefined'
    )
      return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          observer.disconnect();
          setLimit((n) => Math.max(n, limit + size));
        }
      },
      { root: target.closest('[data-day-scroll]'), rootMargin: '0px 0px 96px' }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [lazy, limit, rows.length, size]);

  if (!rows.length)
    return (
      <p className="py-5 text-sm text-muted-foreground">
        {t('schedule.empty')}
      </p>
    );
  return (
    <div className="divide-y">
      {rows.slice(0, limit).map((e, i) => (
        <Link
          key={i}
          to={href(e, scope)}
          className="flex items-center gap-3 rounded-sm px-2 py-3 text-sm hover:bg-muted"
        >
          <time className="font-mono text-xs">{e.clock}</time>
          <span
            className={cn('size-2 shrink-0 rounded-full', tones[e.state])}
          />
          <div className="min-w-0 flex-1">
            <div className="break-all font-medium">{e.name}</div>
            <div className="text-xs text-muted-foreground">
              {[
                e.workspace,
                e.state === 'excluded'
                  ? null
                  : e.run?.triggerType === 'manual'
                    ? t('schedule.manual')
                    : !e.run || e.run.triggerType === 'scheduler'
                      ? t('schedule.scheduled')
                      : e.run.triggerType,
                e.run && e.state !== 'expired'
                  ? ts(statusLabelText(e.run.statusLabel))
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
          </div>
          <span className="text-xs">{t(`schedule.${e.state}`)}</span>
          <ArrowUpRight className="size-3 shrink-0" />
        </Link>
      ))}
      {limit < rows.length && (
        <div ref={sentinel} className="flex items-center justify-center p-2">
          <Button variant="ghost" onClick={() => setLimit(limit + size)}>
            {t('schedule.more')} · {limit} / {rows.length}
          </Button>
        </div>
      )}
    </div>
  );
}
type Timed = Entry & { clock: string };
type View = 'month' | 'week' | 'agenda';
export function ScheduleBoard({ children }: { children: React.ReactNode }) {
  const [params, setParams] = useSearchParams();
  const { t } = useI18n();
  const context = useContext(AppBarContext);
  useFollowAppBarRemoteNode();
  const remoteNode = useScopedRemoteNode();
  const { project } = useProjectQuery();
  const { workspace } = workspaceSelectionQuery(context.workspaceSelection);
  useEffect(() => context.setTitle('Calendars'), [context]);
  const tab = params.get('view');
  const view =
    tab === 'manage' || tab === 'agenda' || tab === 'week' ? tab : 'month';
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <CalendarDays className="size-5 text-primary" />
          {t('schedule.detail')}
        </h1>
        <ToggleGroup className="flex-wrap">
          {(['month', 'week', 'agenda', 'manage'] as const).map((v) => (
            <ToggleButton
              key={v}
              value={v}
              groupValue={view}
              onClick={() => {
                const next = new URLSearchParams(params);
                next.set('view', v);
                setParams(next);
              }}
            >
              {t(`schedule.${v}`)}
            </ToggleButton>
          ))}
        </ToggleGroup>
      </div>
      {view === 'manage' ? (
        children
      ) : (
        <Board
          key={JSON.stringify([remoteNode, workspace, project])}
          view={view}
          scope={{ remoteNode, workspace, project }}
        />
      )}
    </div>
  );
}

function byDate(events: Entry[], tz: string) {
  const result = new Map<string, Timed[]>();
  const format = new Intl.DateTimeFormat('sv-SE', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  for (const e of events) {
    const value = format.format(e.at * 1000);
    const date = value.slice(0, 10);
    const rows = result.get(date) ?? [];
    rows.push({ ...e, clock: value.slice(-5) });
    result.set(date, rows);
  }
  return result;
}

function Board({ scope, view }: { scope: Scope; view: View }) {
  const { remoteNode, workspace, project } = scope;
  const { t, locale } = useI18n();
  const config = useConfig();
  const tz = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('en', {
        timeZone: config.tz || 'UTC',
      }).resolvedOptions().timeZone;
    } catch {
      return 'UTC';
    }
  }, [config.tz]);
  const client = useClient();
  const [tick, refresh] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) refresh((x) => x + 1);
    }, 60000);
    return () => clearInterval(timer);
  }, []);
  const today = dayjs().tz(tz).format('YYYY-MM-DD');
  const [anchor, move] = useState(today);
  const week = view === 'week';
  const { dates, from, until } = rangeOf(anchor, week, tz, view === 'month');
  const [filters, setFilters] = useState<Filters>(empty);
  const [focus, setFocus] = useState('');
  const [local, setLocal] = useState<Filters>(empty);
  const [selected, setSelected] = useState<string>();
  const calendars = useQuery('/calendars', {
    params: { query: { remoteNode } },
  });
  const files =
    calendars.data?.calendars.filter((c) => !c.builtin && !c.error) ?? [];
  const marker =
    selected ??
    files.find((c) => c.name === 'cn-standard')?.name ??
    (files.length === 1 ? files[0]?.name : '') ??
    '';
  const [labels, setLabels] = useState<Awaited<ReturnType<typeof dayLabels>>>();
  const [labelError, setLabelError] = useState(false);
  const years = [...new Set(dates.map((d) => d.slice(0, 4)))].join(',');
  useEffect(() => {
    const ctrl = new AbortController();
    setLabels(undefined);
    setLabelError(false);
    dayLabels(
      client,
      remoteNode,
      marker,
      years.split(',').map(Number),
      ctrl.signal
    )
      .then((v) => {
        if (!ctrl.signal.aborted) setLabels(v);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setLabelError(true);
      });
    return () => ctrl.abort();
  }, [client, remoteNode, marker, years, tick]);
  const [data, setData] = useState<
    Awaited<ReturnType<typeof loadSchedule>> & { from: number; until: number }
  >();
  const [error, setError] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    setError(false);
    loadSchedule(
      client,
      { remoteNode, project, workspace },
      from,
      until,
      ctrl.signal
    )
      .then((v) => {
        if (!ctrl.signal.aborted) setData({ ...v, from, until });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setError(true);
      });
    return () => ctrl.abort();
  }, [client, remoteNode, project, workspace, from, until, tick]);
  const current =
    data?.from === from && data.until === until ? data : undefined;
  const tags = useMemo(
    () => [...new Set(current?.events.flatMap((e) => e.tags))].sort(),
    [current]
  );
  const allRows = useMemo(
    () => byDate(current?.events ?? [], tz),
    [current, tz]
  );
  // If a dense period reached the server cap, narrow the query on demand.
  const [detail, setDetail] = useState<{
    date: string;
    rows: Timed[];
    partial: boolean;
  }>();
  const narrow = !!current?.partial && !!focus;
  useEffect(() => {
    if (!narrow) return;
    const ctrl = new AbortController();
    const lo = dayjs.tz(focus, tz).unix();
    const hi = dayjs
      .tz(dayjs.utc(focus).add(1, 'day').format('YYYY-MM-DD'), tz)
      .unix();
    loadSchedule(
      client,
      { remoteNode, project, workspace },
      lo,
      hi,
      ctrl.signal
    )
      .then(({ events, partial }) => {
        if (!ctrl.signal.aborted)
          setDetail({
            date: focus,
            rows: byDate(events, tz).get(focus) ?? [],
            partial,
          });
      })
      .catch(() => {
        if (!ctrl.signal.aborted)
          setDetail({
            date: focus,
            rows: allRows.get(focus) ?? [],
            partial: true,
          });
      });
    return () => ctrl.abort();
  }, [narrow, focus, allRows, client, remoteNode, project, workspace, tz]);
  const grouped = useMemo(() => {
    const filtered = new Map<string, Timed[]>();
    for (const [date, rows] of allRows) {
      const matching = rows.filter((e) => match(e, filters));
      if (matching.length) filtered.set(date, matching);
    }
    return filtered;
  }, [allRows, filters]);
  const at = (date: string, opts: Intl.DateTimeFormatOptions) =>
    new Date(date + 'T00:00:00Z').toLocaleDateString(locale, {
      ...opts,
      timeZone: 'UTC',
    });
  const title = (date: string) =>
    at(date, { month: 'short', day: 'numeric', weekday: 'short' });
  const start = dates[0]!;
  const dateFormat = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  const end = dates[dates.length - 1]!;
  const weekTitle =
    dateFormat.format(new Date(start)) +
    ' – ' +
    dateFormat.format(new Date(end));
  function step(i: number) {
    move(
      dayjs
        .utc(anchor)
        .add(i, week ? 'week' : 'month')
        .format('YYYY-MM-DD')
    );
  }
  function open(date: string) {
    setDetail(undefined);
    setFocus(date);
    setLocal(filters);
  }
  function label(date: string) {
    const d = labels?.get(date);
    if (d?.status === 'extraBusinessDay')
      return (
        <span className="text-xs text-primary">{t('schedule.extra')}</span>
      );
    if (d?.status === 'holiday')
      return (
        <span className="truncate text-xs text-destructive">
          {d.holidayName || t('schedule.holiday')}
        </span>
      );
    return null;
  }
  const pending = narrow && detail?.date !== focus;
  const drawer = ((narrow ? detail?.rows : allRows.get(focus)) ?? []).filter(
    (e) => match(e, local)
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1">
          <Button size="sm" variant="outline" onClick={() => move(today)}>
            {t('schedule.today')}
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t('schedule.back')}
            onClick={() => step(-1)}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <strong className="text-sm">
            {week ? weekTitle : at(anchor, { month: 'long', year: 'numeric' })}
          </strong>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t('schedule.next')}
            onClick={() => step(1)}
          >
            <ChevronRight className="size-4" />
          </Button>
          <span className="text-xs text-muted-foreground">{tz}</span>
          <Button
            size="icon-sm"
            aria-label={t('schedule.refresh')}
            variant="ghost"
            onClick={() => refresh(tick + 1)}
          >
            <RefreshCw className="size-3.5" />
          </Button>
        </div>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          {t('schedule.overlay')}
          <select
            className={selectClass}
            value={marker}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value="">{t('schedule.off')}</option>
            {files.map((c) => (
              <option key={c.name}>{c.name}</option>
            ))}
          </select>
        </label>
      </div>
      <FiltersBar filters={filters} set={setFilters} tags={tags} />
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {states.map((s) => (
          <span className="inline-flex items-center gap-1.5" key={s}>
            <span className={cn('size-2 rounded-full', tones[s])} />
            {t(`schedule.${s}`)}
          </span>
        ))}
      </div>
      {(calendars.error || labelError) && (
        <p role="alert">{t('schedule.markerError')}</p>
      )}
      {current?.partial && (
        <p role="alert" className="text-sm text-amber-600">
          {t('schedule.partial')}
        </p>
      )}
      {error ? (
        <div role="alert">
          {t('schedule.error')}{' '}
          <Button onClick={() => refresh(tick + 1)}>
            {t('schedule.retry')}
          </Button>
        </div>
      ) : !current ? (
        <div role="status" className="h-56 animate-pulse rounded-xl bg-muted" />
      ) : view === 'agenda' ? (
        <div className="divide-y rounded-xl border bg-card px-4">
          {!grouped.size && (
            <p className="p-6 text-center">{t('schedule.empty')}</p>
          )}
          {dates.map((d) => {
            const rows = grouped.get(d);
            return (
              rows && (
                <section
                  key={d}
                  className="grid gap-2 py-3 sm:grid-cols-[10rem_1fr]"
                >
                  <button
                    onClick={() => open(d)}
                    className="flex items-center gap-2 self-start py-3 text-sm font-semibold hover:underline"
                  >
                    {title(d)} {label(d)}
                  </button>
                  <Timeline rows={rows} scope={scope} />
                </section>
              )
            );
          })}
        </div>
      ) : (
        <div className="shrink-0 overflow-x-auto rounded-xl border bg-card">
          <div
            className={cn(
              'grid grid-cols-7 gap-px bg-border',
              week ? 'min-w-[945px]' : 'min-w-[805px]'
            )}
          >
            {Array.from({ length: 7 }, (_, i) => (
              <div
                key={i}
                className={cn(
                  'bg-muted py-2 text-center text-xs font-medium',
                  i >= 5 ? 'text-destructive' : 'text-muted-foreground'
                )}
              >
                {at('2024-01-0' + (i + 1), { weekday: 'short' })}
              </div>
            ))}
            {dates.map((d) => {
              const outside = !week && d.slice(0, 7) !== anchor.slice(0, 7);
              const boundary = d.endsWith('-01') || d === start;
              const rows = grouped.get(d) ?? [];
              const status = labels?.get(d)?.status;
              const red = status
                ? status === 'nonBusiness' || status === 'holiday'
                : [0, 6].includes(dayjs.utc(d).day());
              return (
                <div
                  key={d}
                  className={cn(
                    'min-w-0 bg-card transition-colors',

                    today === d && 'bg-card ring-1 ring-inset ring-primary/70'
                  )}
                >
                  <button
                    type="button"
                    aria-label={
                      week
                        ? title(d)
                        : title(d) +
                          ' · ' +
                          rows.length +
                          ' ' +
                          t('schedule.runs')
                    }
                    data-date={d}
                    aria-current={today === d ? 'date' : undefined}
                    onClick={() => open(d)}
                    className={cn(
                      'flex w-full flex-col gap-2 p-2.5 text-left transition-colors hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary',
                      week
                        ? 'min-h-11 justify-center border-b border-border/60'
                        : 'min-h-28'
                    )}
                  >
                    <div className="flex w-full flex-wrap items-center justify-between gap-1">
                      <div className="flex items-center gap-1">
                        {(week || boundary || outside) && (
                          <span className="text-xs font-medium text-muted-foreground">
                            {at(d, { month: 'short' })}
                          </span>
                        )}
                        <span
                          className={cn(
                            'grid size-6 shrink-0 place-items-center rounded-full text-sm font-medium',
                            red && 'text-destructive',
                            today === d && 'bg-primary text-primary-foreground'
                          )}
                        >
                          {Number(d.slice(-2))}
                        </span>
                      </div>
                      {label(d)}
                    </div>
                    {!week && rows.length > 0 && <Summary rows={rows} />}
                  </button>
                  {week && (
                    <div className="space-y-1.5 p-1.5">
                      {rows.slice(0, WEEK_LIMIT).map((e, i) => (
                        <Link
                          key={i}
                          title={
                            e.clock +
                            ' · ' +
                            e.name +
                            ' · ' +
                            t(`schedule.${e.state}`)
                          }
                          className="group relative block overflow-hidden rounded-md border border-border/60 bg-muted/40 py-1.5 pl-2.5 pr-1.5 text-xs transition-colors hover:border-primary/40 hover:bg-primary/5"
                          to={href(e, scope)}
                        >
                          <div className="flex items-center gap-1 font-mono font-semibold tabular-nums">
                            <span
                              className={cn(
                                'absolute inset-y-0 left-0 w-0.5',
                                tones[e.state]
                              )}
                            />
                            {e.clock}
                          </div>
                          <div className="mt-0.5 truncate text-muted-foreground group-hover:text-foreground">
                            {e.name}
                          </div>
                          {e.state === 'excluded' && (
                            <div className="mt-1 text-[11px] leading-tight text-indigo-600 dark:text-indigo-300">
                              {t('schedule.excluded')}
                            </div>
                          )}
                        </Link>
                      ))}
                      {rows.length > WEEK_LIMIT && (
                        <button
                          className="w-full rounded-md p-2 text-xs font-medium text-primary hover:bg-primary/10"
                          onClick={() => open(d)}
                        >
                          +{rows.length - WEEK_LIMIT} {t('schedule.more')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      <p className="pb-4 text-xs text-muted-foreground">{t('schedule.hint')}</p>
      <Dialog
        open={!!focus}
        onOpenChange={(v) => {
          if (!v) setFocus('');
        }}
      >
        {focus && (
          <DialogContent className="left-auto right-0 top-0 flex h-dvh max-h-dvh max-w-xl translate-x-0 translate-y-0 flex-col overflow-hidden sm:rounded-none">
            <DialogTitle>
              {title(focus)} {label(focus)}
            </DialogTitle>
            <DialogDescription>
              {focus} · {tz} ·{' '}
              <span aria-live="polite">
                {drawer.length} {t('schedule.runs')}
              </span>
            </DialogDescription>
            <FiltersBar filters={local} set={setLocal} tags={tags} />
            <div
              data-day-scroll
              key={JSON.stringify([focus, local])}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
            >
              {pending ? (
                <div
                  role="status"
                  className="h-32 animate-pulse rounded-md bg-muted"
                />
              ) : (
                <>
                  {narrow && detail?.partial && (
                    <p role="alert" className="text-xs text-amber-600">
                      {t('schedule.partial')}
                    </p>
                  )}
                  <Timeline lazy rows={drawer} scope={scope} />
                </>
              )}
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
