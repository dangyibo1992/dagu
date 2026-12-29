// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { components } from '@/api/v1/schema';
import { Button } from '@/components/ui/button';
import { Tab, Tabs } from '@/components/ui/tabs';
import {
  DialogHeader,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { useI18n } from '@/i18n/I18nProvider';
import { seriesInk } from '@/lib/seriesPalette';
import { cn } from '@/lib/utils';
import { isValidSample } from '../metricSample';
import type { History, HistoryReader } from '../useResourceHistory';
import { ResourceTrend } from './ResourceTrend';

export type ResourceMetric = {
  title: string;
  label: string;
  unit?: string;
  data: components['schemas']['MetricPoint'][] | undefined;
};

export function metricFormat(locale: string, unit = '%') {
  const number = new Intl.NumberFormat(locale, {
    style: unit === '%' ? 'percent' : 'decimal',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return (value: number | undefined) =>
    value == null
      ? '—'
      : unit === '%'
        ? number.format(value / 100)
        : number.format(value) + unit;
}

export type SampleRow = { timestamp: number; values: (number | undefined)[] };

// Align by timestamp, keeping repeated samples within one second in arrival order.
function snapshot(metrics: ResourceMetric[]) {
  const times = new Map<number, SampleRow[]>();
  metrics.forEach(({ data }, metric) => {
    const occurrences = new Map<number, number>();
    for (const point of data ?? []) {
      if (!Number.isFinite(point.timestamp)) continue;
      const { timestamp, value } = point;
      const index = occurrences.get(timestamp) ?? 0;
      occurrences.set(timestamp, index + 1);
      if (!isValidSample(point)) continue;
      const group = times.get(timestamp) ?? [];
      const row = group[index] ?? { timestamp, values: [] };
      row.values[metric] = value;
      group[index] = row;
      times.set(timestamp, group);
    }
  });
  return Array.from(times.values())
    .flat()
    .sort((a, b) => a.timestamp - b.timestamp);
}

const PAGE_SIZE = 12;
export function ResourceDetails({
  series,
  metrics,
  history,
  readHistory,
}: {
  series: number;
  metrics: ResourceMetric[];
  history?: History;
  readHistory?: HistoryReader;
}) {
  const { ts, locale } = useI18n();
  // Hold one snapshot for both views until the dialog closes.
  const [all] = React.useState(() => snapshot(metrics));
  const [metric, setMetric] = React.useState(series);
  const [rows, setRows] = React.useState(all);
  const [selected, select] = React.useState(() => {
    let index = all.length - 1;
    while (index > 0 && all[index]!.values[series] == null) index--;
    return index;
  });
  const [initial] = React.useState(() => ({
    count: history?.sampleCount ?? all.length,
    width: history?.bucketSeconds ?? 0,
  }));
  const [info, setInfo] = React.useState(initial);
  const [rawPage, setRawPage] = React.useState<SampleRow[]>();
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState('');
  const request = React.useRef<AbortController | null>(null);
  React.useEffect(() => () => request.current?.abort(), []);
  const [page, setPage] = React.useState(0);
  const [table, setTable] = React.useState(false);
  const tabs = React.useRef<HTMLDivElement>(null);
  const formats = metrics.map((m) => metricFormat(locale, m.unit));
  const clock = new Intl.DateTimeFormat(locale, {
    timeStyle: 'medium',
    hourCycle: 'h23',
  });
  const dateTime = new Intl.DateTimeFormat(locale, {
    dateStyle: 'short',
    timeStyle: 'medium',
    hourCycle: 'h23',
  });
  const start = rows[0]!.timestamp * 1000;
  const end = rows[rows.length - 1]!.timestamp * 1000;
  const range =
    dateTime.format(start) +
    (start === end
      ? ''
      : ' – ' +
        (new Date(start).toDateString() === new Date(end).toDateString()
          ? clock
          : dateTime
        ).format(end));
  const title = metrics[metric]!.title;
  const multiDay =
    new Date(start).toDateString() !== new Date(end).toDateString();
  const total = info.count;
  const last = total - page * PAGE_SIZE;
  const first = Math.max(0, last - PAGE_SIZE);
  const paged = Boolean(info.width && readHistory);
  const visibleRows = rawPage ?? rows.slice(first, last);
  const fullIndex = (i: number) => last - 1 - i;
  const active = (i: number, row: SampleRow) =>
    rawPage
      ? row.timestamp === rows[selected]!.timestamp
      : fullIndex(i) === selected;
  const cancel = () => {
    request.current?.abort();
    setPending(false);
    setError('');
  };
  async function load(
    query: Parameters<HistoryReader>[0],
    apply: (points: SampleRow[], data: History) => void
  ) {
    if (!readHistory) return;
    cancel();
    const control = new AbortController();
    request.current = control;
    setPending(true);
    try {
      const data = await readHistory(query, control.signal);
      if (control.signal.aborted) return;
      const points = snapshot(
        (['cpu', 'memory', 'disk', 'load'] as const).map((key, i) => ({
          ...metrics[i]!,
          data: data[key],
        }))
      );
      if (!points.length) {
        setError(ts('This interval is no longer available.'));
        return;
      }
      apply(points, data);
    } catch {
      if (!control.signal.aborted) setError(ts('Failed to load data'));
    } finally {
      if (!control.signal.aborted) setPending(false);
    }
  }
  function samples(next?: number) {
    if (!paged) {
      setPage(next ?? Math.floor((rows.length - 1 - selected) / PAGE_SIZE));
      setTable(true);
      return;
    }
    void load(
      {
        view: 'samples',
        from: start / 1000,
        to: end / 1000,
        limit: PAGE_SIZE,
        offset: next == null ? undefined : next * PAGE_SIZE,
        anchor: next == null ? rows[selected]!.timestamp : undefined,
      },
      (points, data) => {
        setPage(Math.floor((data.pageOffset ?? 0) / PAGE_SIZE));
        setRawPage(points);
        setInfo({ ...info, count: data.sampleCount ?? points.length });
        setTable(true);
      }
    );
  }
  function trend(from: number, to: number, at: number) {
    void load({ view: 'trend', from, to }, (points, data) => {
      setInfo({
        count: data.sampleCount ?? points.length,
        width: data.bucketSeconds ?? 0,
      });
      setRows(points);
      const index = points.findIndex((row) => row.timestamp >= at);
      select(index < 0 ? points.length - 1 : index);
      setRawPage(undefined);
      if (table) tabs.current?.querySelector('button')?.focus();
      setTable(false);
    });
  }
  function showTrend(i: number, row: SampleRow) {
    cancel();
    const index = rawPage
      ? rows.findIndex((p) => p.timestamp === row.timestamp)
      : fullIndex(i);
    // A raw sample between retained extrema needs its own full-resolution window.
    if (index < 0) {
      trend(
        Math.max(start / 1000, row.timestamp - 450),
        Math.min(end / 1000, row.timestamp + 450),
        row.timestamp
      );
      return;
    }
    select(index);
    setTable(false);
    tabs.current?.querySelector('button')?.focus();
  }
  return (
    <>
      <DialogHeader className="gap-1 pr-8 text-left">
        <DialogTitle className="text-base">{title}</DialogTitle>
        <DialogDescription className="text-xs tabular-nums">
          {range} ·{' '}
          {total === 1
            ? ts('1 sample')
            : ts('{count} samples', { count: total })}
          {!table && info.width > 0 && (
            <> · {ts('Extrema per {seconds}s', { seconds: info.width })}</>
          )}
        </DialogDescription>
      </DialogHeader>
      <div ref={tabs} className="grid">
        <Tabs className="gap-4">
          <Tab
            data-testid="resource-trend-tab"
            isActive={!table}
            aria-pressed={!table}
            className="h-9 px-1 text-xs focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => {
              cancel();
              setTable(false);
            }}
          >
            {ts('Trend')}
          </Tab>
          <Tab
            data-testid="resource-details-tab"
            isActive={table}
            aria-pressed={table}
            className="h-9 px-1 text-xs focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => {
              if (!table) samples();
            }}
          >
            {ts('Sample details')}
          </Tab>
        </Tabs>
      </div>
      {pending && (
        <span className="text-xs text-muted-foreground" role="status">
          {ts('Loading...')}
        </span>
      )}
      {error && (
        <span className="text-xs text-error" role="alert">
          {error}
        </span>
      )}
      {table ? (
        <>
          <p className="text-xs text-muted-foreground">
            {ts('Snapshot at opening, newest first. Times are local.')}
          </p>
          <div className="min-h-0 overflow-auto">
            <table
              className="w-full text-left text-xs tabular-nums max-sm:text-[11px]"
              data-testid="resource-sample-table"
              aria-label={title}
            >
              <thead className="sticky top-0 bg-card text-muted-foreground">
                <tr className="border-b">
                  <th scope="col" className="px-0.5 py-2 font-medium sm:px-3">
                    {ts('Sample time')}
                  </th>
                  {metrics.map((m, i) => (
                    <th
                      key={i}
                      scope="col"
                      className={cn(
                        'px-0.5 py-2 text-right font-medium [overflow-wrap:anywhere] sm:px-3',
                        i === metric && seriesInk(i)
                      )}
                    >
                      {m.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {visibleRows
                  .slice()
                  .reverse()
                  .map((row, i) => {
                    const index = fullIndex(i);
                    return (
                      <tr
                        key={index}
                        aria-current={active(i, row)}
                        className={cn(
                          'hover:bg-muted/50',
                          active(i, row) &&
                            'bg-muted font-semibold shadow-[inset_2px_0_currentColor]'
                        )}
                      >
                        <td className="pl-1 sm:px-3">
                          <button
                            className="cursor-pointer whitespace-nowrap py-2 underline decoration-muted-foreground/40 underline-offset-4 hover:decoration-current"
                            title={dateTime.format(row.timestamp * 1000)}
                            onClick={() => showTrend(i, row)}
                          >
                            {(multiDay ? dateTime : clock).format(
                              row.timestamp * 1000
                            )}
                          </button>
                        </td>
                        {formats.map((format, j) => (
                          <td key={j} className="px-0.5 text-right sm:px-3">
                            {format(row.values[j])}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
          {total > PAGE_SIZE && (
            <div className="flex items-center justify-end gap-1">
              <span
                role="status"
                className="mr-auto text-xs tabular-nums text-muted-foreground"
              >
                {total - last + 1}–{total - first} / {total}
              </span>
              <Button
                size="icon-sm"
                variant="outline"
                aria-label={ts('Previous page')}
                disabled={page === 0}
                onClick={() => samples(page - 1)}
              >
                <ChevronLeft aria-hidden />
              </Button>
              <Button
                size="icon-sm"
                variant="outline"
                aria-label={ts('Next page')}
                disabled={first === 0}
                onClick={() => samples(page + 1)}
              >
                <ChevronRight aria-hidden />
              </Button>
            </div>
          )}
        </>
      ) : (
        <ResourceTrend
          key={start + '-' + end}
          metrics={metrics}
          metric={metric}
          onMetric={setMetric}
          rows={rows}
          selected={selected}
          onSelect={select}
          formats={formats}
          clock={multiDay ? dateTime : clock}
          onZoom={(a, b) => {
            if (paged) {
              trend(
                rows[a]!.timestamp,
                rows[b]!.timestamp,
                rows[selected]!.timestamp
              );
              return;
            }
            setInfo({ count: b - a + 1, width: 0 });
            setRawPage(undefined);
            setRows(rows.slice(a, b + 1));
            select(Math.max(0, Math.min(selected - a, b - a)));
          }}
          onReset={
            rows === all
              ? undefined
              : () => {
                  cancel();
                  setRawPage(undefined);
                  setInfo(initial);
                  const index = all.findIndex(
                    (row) => row.timestamp >= rows[selected]!.timestamp
                  );
                  select(index < 0 ? all.length - 1 : index);
                  setRows(all);
                }
          }
        />
      )}
    </>
  );
}
