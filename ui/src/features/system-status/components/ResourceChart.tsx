// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import React from 'react';
import { Maximize2, Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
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
import { resourceCurve } from '@/lib/resourceCurve';
import { seriesInk } from '@/lib/seriesPalette';
import {
  ResourceDetails,
  type ResourceMetric,
  metricFormat,
} from './ResourceDetails';
import type { History, HistoryReader } from '../useResourceHistory';
import { isValidSample } from '../metricSample';

type MetricPoint = components['schemas']['MetricPoint'];
type ResourceChartProps = {
  series?: number;
  metrics?: ResourceMetric[];
  readHistory?: HistoryReader;
  history?: History;
  syncId?: string;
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

function ResourceChart({
  series = 0,
  readHistory,
  history,
  metrics,
  syncId,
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
  const [readout, setReadout] = React.useState<HTMLDivElement | null>(null);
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
  const valueText = React.useMemo(
    () => metricFormat(locale, unit),
    [locale, unit]
  );
  const multiDay =
    first &&
    latest &&
    new Date(first.timestamp * 1000).toDateString() !==
      new Date(latest.timestamp * 1000).toDateString();
  const time = React.useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        month: multiDay ? '2-digit' : undefined,
        day: multiDay ? '2-digit' : undefined,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      }),
    [locale, multiDay]
  );
  const timeText = (seconds: number) => time.format(seconds * 1000);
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
                aria-label={ts('View {metric} details', { metric: title })}
                title={ts('View {metric} details', { metric: title })}
              >
                <Maximize2
                  aria-hidden
                  className="size-4 text-muted-foreground"
                />
              </Button>
            </DialogTrigger>
            <DialogContent className="max-h-[92dvh] max-w-4xl gap-3 p-3 sm:p-5">
              <ResourceDetails
                readHistory={readHistory}
                history={history}
                series={metrics ? series : 0}
                metrics={
                  metrics ?? [{ title, label: title, data: samples, unit }]
                }
              />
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
          <div className="relative mt-0.5 tabular-nums">
            <div className="flex flex-wrap items-center gap-x-2">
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
            <div
              ref={setReadout}
              className="pointer-events-none absolute inset-0"
            />
          </div>
          <div className="flex flex-wrap gap-x-2 text-xs tabular-nums text-muted-foreground">
            <span>
              {ts('Average {value}', {
                value: valueText(history?.averages?.[series] ?? average),
              })}
            </span>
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
                syncId={syncId}
                syncMethod="value"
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
                  portal={readout ?? undefined}
                  isAnimationActive={false}
                  cursor={{
                    stroke: 'var(--muted-foreground)',
                    strokeDasharray: '3 3',
                  }}
                  content={({ active, payload }) => {
                    const point = payload?.[0]?.payload as
                      | MetricPoint
                      | undefined;
                    if (!active || !point) return null;
                    return (
                      <div
                        className="flex items-center gap-2 bg-card"
                        data-testid="resource-cursor"
                      >
                        <span className="text-2xl font-semibold tracking-tight">
                          {valueText(point.value)}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {timeText(point.timestamp)}
                        </span>
                      </div>
                    );
                  }}
                />
                <Area
                  type={resourceCurve}
                  dataKey="value"
                  stroke="currentColor"
                  strokeWidth={1.25}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  activeDot={{
                    r: 3,
                    fill: 'var(--card)',
                    stroke: 'currentColor',
                    strokeWidth: 1.5,
                  }}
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
