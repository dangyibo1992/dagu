// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Minus,
  TableProperties,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { components } from '@/api/v1/schema';
import { useI18n } from '@/i18n/I18nProvider';
import { seriesInk } from '@/lib/seriesPalette';
import { isValidSample } from '../metricSample';

type MetricPoint = components['schemas']['MetricPoint'];
type ResourceChartProps = {
  series?: number;
  title: string;
  data: MetricPoint[] | undefined;
  unit?: string;
  isLoading?: boolean;
  error?: string;
  totalBytes?: number;
  usedBytes?: number;
};

function capacity(bytes: number, locale: string) {
  const units = [
    'byte',
    'kilobyte',
    'megabyte',
    'gigabyte',
    'terabyte',
    'petabyte',
  ];
  const exponent =
    bytes >= 1
      ? Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
      : 0;
  return (bytes / 1024 ** exponent).toLocaleString(locale, {
    style: 'unit',
    unit: units[exponent],
    maximumFractionDigits: 1,
  });
}

const PAGE_SIZE = 12;

function SampleTable({
  title,
  samples,
  format,
}: {
  title: string;
  samples: MetricPoint[];
  format: (value: number) => string;
}) {
  const { ts, locale } = useI18n();
  // Freeze the rows while reading so live refreshes cannot move a page.
  const [snapshot] = React.useState(samples);
  const [page, setPage] = React.useState(0);
  const end = snapshot.length - page * PAGE_SIZE;
  const start = Math.max(0, end - PAGE_SIZE);
  const rows = snapshot.slice(start, end).reverse();
  const time = new Intl.DateTimeFormat(locale, {
    dateStyle: 'short',
    timeStyle: 'medium',
  });
  return (
    <>
      <DialogHeader className="pr-6">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          {ts('Snapshot at opening, newest first. Times are local.')}
        </DialogDescription>
      </DialogHeader>
      <div className="min-h-0 overflow-auto rounded-md border">
        <table
          className="w-full text-left text-xs tabular-nums"
          data-testid="resource-sample-table"
          aria-label={title}
        >
          <thead className="sticky top-0 bg-muted text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">
                {ts('Sample time')}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                {title}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map(({ timestamp, value }, index) => (
              <tr key={end - index} className="even:bg-muted/25">
                <td className="px-3 py-1.5">{time.format(timestamp * 1000)}</td>
                <td className="px-3 py-1.5 text-right font-medium">
                  {format(value)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {snapshot.length > PAGE_SIZE && (
        <div className="flex items-center justify-end gap-1">
          <span
            role="status"
            className="mr-auto text-xs tabular-nums text-muted-foreground"
          >
            {snapshot.length - end + 1}–{snapshot.length - start} /{' '}
            {snapshot.length}
          </span>
          <Button
            size="icon-sm"
            variant="outline"
            aria-label={ts('Previous page')}
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <Button
            size="icon-sm"
            variant="outline"
            aria-label={ts('Next page')}
            disabled={start === 0}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
      )}
    </>
  );
}

function ResourceChart({
  series = 0,
  title,
  data,
  unit = '%',
  isLoading,
  error,
  totalBytes,
  usedBytes,
}: ResourceChartProps) {
  const { ts, locale } = useI18n();
  const gradientId = React.useId();
  const { samples, peak, average } = React.useMemo(() => {
    const samples = (data ?? [])
      .filter(isValidSample)
      .sort((a, b) => a.timestamp - b.timestamp);
    const peak = samples.reduce((max, point) => Math.max(max, point.value), 0);
    const average =
      samples.reduce((sum, point) => sum + point.value, 0) /
      Math.max(samples.length, 1);
    return { samples, peak, average };
  }, [data]);
  const omitted = (data?.length ?? 0) - samples.length;
  const latest = samples[samples.length - 1];
  const first = samples[0];
  const delta = latest && first ? latest.value - first.value : 0;
  const Trend =
    Math.abs(delta) < 0.05 ? Minus : delta > 0 ? TrendingUp : TrendingDown;
  const signed = delta.toLocaleString(locale, {
    signDisplay: 'exceptZero',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const change =
    unit === '%' ? ts('{value} pp', { value: signed }) : signed + unit;
  const changeLabel = ts('Change since first sample: {value}', {
    value: change,
  });
  const number = new Intl.NumberFormat(locale, {
    style: unit === '%' ? 'percent' : 'decimal',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const valueText = (value: number) =>
    unit === '%' ? number.format(value / 100) : number.format(value) + unit;
  const timeText = (seconds: number) =>
    new Date(seconds * 1000).toLocaleTimeString(locale, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

  return (
    <section
      data-testid="resource-chart"
      aria-label={title}
      className="min-w-0 overflow-hidden rounded-lg border border-border bg-card p-3"
    >
      <div className="flex min-h-7 items-center justify-between gap-1">
        <h3 className="text-sm font-medium text-foreground [overflow-wrap:anywhere]">
          {title}
        </h3>
        {!isLoading && !error && latest && (
          <Dialog>
            <DialogTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                data-testid="resource-samples"
                aria-label={ts('Inspect {metric} samples', { metric: title })}
                title={ts('Inspect {metric} samples', { metric: title })}
              >
                <TableProperties
                  aria-hidden
                  className="size-4 text-muted-foreground"
                />
              </Button>
            </DialogTrigger>
            <DialogContent className="max-h-[85dvh] max-w-md gap-3 p-4">
              <SampleTable title={title} samples={samples} format={valueText} />
            </DialogContent>
          </Dialog>
        )}
      </div>
      {!isLoading && !error && omitted > 0 && (
        <p className="text-xs text-muted-foreground">
          {ts('Invalid samples omitted: {count}', { count: omitted })}
        </p>
      )}
      {error ? (
        <p className="flex min-h-28 items-center text-xs text-error">
          {ts('Failed to load data')}
        </p>
      ) : isLoading ? (
        <div
          role="status"
          className="mt-2 flex min-h-28 items-center justify-center rounded bg-muted text-xs text-muted-foreground motion-safe:animate-pulse"
        >
          {ts('Loading...')}
        </div>
      ) : !latest || !first ? (
        <p className="flex min-h-28 items-center text-xs text-muted-foreground">
          {ts('No samples yet')}
        </p>
      ) : (
        <>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 tabular-nums">
            <span className="text-2xl font-semibold tracking-tight">
              {valueText(latest.value)}
            </span>
            {first.timestamp !== latest.timestamp && (
              <span
                title={changeLabel}
                className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-1 text-[11px] font-medium"
              >
                <Trend aria-hidden className="size-3.5" />
                <span aria-hidden>{change}</span>
                <span className="sr-only">{changeLabel}</span>
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-x-2 text-xs tabular-nums text-muted-foreground">
            <span>{ts('Average {value}', { value: valueText(average) })}</span>
            <span>{ts('Peak {value}', { value: valueText(peak) })}</span>
          </div>
          <div className="min-h-4 text-xs tabular-nums text-muted-foreground">
            {totalBytes != null &&
              usedBytes != null &&
              Number.isFinite(totalBytes) &&
              Number.isFinite(usedBytes) &&
              totalBytes > 0 &&
              usedBytes >= 0 && (
                <>
                  {capacity(usedBytes, locale)} / {capacity(totalBytes, locale)}
                </>
              )}
          </div>
          <div className={`mt-1 h-16 min-w-0 ${seriesInk(series)}`}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                accessibilityLayer
                aria-label={title}
                data={samples}
                margin={{ top: 5, right: 4, left: 4, bottom: 4 }}
              >
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor="currentColor"
                      stopOpacity={0.13}
                      className="dark:[stop-opacity:0]"
                    />
                    <stop
                      offset="100%"
                      stopColor="currentColor"
                      stopOpacity={0}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="var(--border)"
                />
                <XAxis
                  dataKey="timestamp"
                  type="number"
                  domain={['dataMin', 'dataMax']}
                  hide
                />
                <YAxis hide domain={[0, unit === '%' ? 100 : 'auto']} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--background)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
                    fontSize: 12,
                  }}
                  itemStyle={{ color: 'var(--foreground)' }}
                  labelStyle={{ color: 'var(--muted-foreground)' }}
                  labelFormatter={(seconds) => timeText(Number(seconds))}
                  formatter={(value: number | string) => [
                    valueText(Number(value)),
                    title,
                  ]}
                />
                <Area
                  type="linear"
                  dataKey="value"
                  stroke="currentColor"
                  strokeWidth={1.75}
                  fill={`url(#${gradientId})`}
                  dot={samples.length === 1 ? { r: 2 } : false}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-1 flex flex-wrap justify-between text-[11px] tabular-nums text-muted-foreground">
            {first.timestamp !== latest.timestamp && (
              <span>{timeText(first.timestamp)}</span>
            )}
            <span className="ml-auto">{timeText(latest.timestamp)}</span>
          </div>
        </>
      )}
    </section>
  );
}

export default ResourceChart;
