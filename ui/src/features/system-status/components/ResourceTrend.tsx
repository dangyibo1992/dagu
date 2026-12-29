// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceDot,
  ReferenceLine,
  ReferenceArea,
  ResponsiveContainer,
  XAxis,
  YAxis,
  usePlotArea,
} from 'recharts';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/I18nProvider';
import { seriesInk } from '@/lib/seriesPalette';
import { resourceCurve } from '@/lib/resourceCurve';
import { cn } from '@/lib/utils';
import type { ResourceMetric, SampleRow } from './ResourceDetails';

type Props = {
  metrics: ResourceMetric[];
  metric: number;
  onMetric: (index: number) => void;
  rows: SampleRow[];
  selected: number;
  onSelect: (index: number) => void;
  formats: ((value: number | undefined) => string)[];
  clock: Intl.DateTimeFormat;
  onZoom: (from: number, to: number) => void;
  onReset?: () => void;
};

// The horizontal axis is elapsed time, including gaps in the sample stream.
function nearest(rows: SampleRow[], fraction: number) {
  let lo = 0,
    hi = rows.length - 1;
  const time =
    rows[0]!.timestamp + fraction * (rows[hi]!.timestamp - rows[0]!.timestamp);
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid]!.timestamp < time) lo = mid;
    else hi = mid;
  }
  return time - rows[lo]!.timestamp < rows[hi]!.timestamp - time ? lo : hi;
}

function PlotInput({
  rows,
  onSelect,
  onZoom,
  onHover,
  onDrag,
}: Pick<Props, 'rows' | 'onSelect' | 'onZoom'> & {
  onHover: (index: number | null) => void;
  onDrag: (index: number | null) => void;
}) {
  const plot = usePlotArea();
  const start = React.useRef<number | null>(null);
  const origin = React.useRef(0);
  if (!plot) return null;
  const index = (e: React.PointerEvent<SVGRectElement>) => {
    const bounds = e.currentTarget.getBoundingClientRect();
    return nearest(rows, (e.clientX - bounds.left) / bounds.width);
  };
  const clear = () => {
    start.current = null;
    onDrag(null);
    onHover(null);
  };
  return (
    <rect
      {...plot}
      data-testid="resource-plot"
      fill="transparent"
      className="cursor-crosshair touch-pan-y select-none"
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        origin.current = e.clientX;
        start.current = index(e);
        onHover(start.current);
        onDrag(start.current);
      }}
      onPointerMove={(e) => {
        if (e.isPrimary) onHover(index(e));
      }}
      onPointerLeave={() => {
        if (start.current === null) onHover(null);
      }}
      onPointerCancel={clear}
      onLostPointerCapture={clear}
      onPointerUp={(e) => {
        if (start.current === null || !e.isPrimary) return;
        const end = index(e),
          a = Math.min(start.current, end),
          b = Math.max(start.current, end);
        if (
          Math.abs(e.clientX - origin.current) >= 5 &&
          rows[a]!.timestamp !== rows[b]!.timestamp
        )
          onZoom(a, b);
        else onSelect(end);
        clear();
      }}
    />
  );
}

export function ResourceTrend({
  metrics,
  metric,
  onMetric,
  rows,
  selected,
  onSelect,
  formats,
  clock,
  onZoom,
  onReset,
}: Props) {
  const { ts, locale } = useI18n();
  const [hover, setHover] = React.useState<number | null>(null);
  const [drag, setDrag] = React.useState<number | null>(null);
  const id = React.useId();
  const { points, peak, times } = React.useMemo(() => {
    let peak = -1;
    const points = rows.map(({ timestamp, values }, i) => {
      const value = values[metric];
      if (value != null && (peak < 0 || value > rows[peak]!.values[metric]!))
        peak = i;
      return { timestamp, value };
    });
    const times = Array.from(
      new Set(
        [0, 0.25, 0.5, 0.75, 1].map(
          (fraction) => rows[nearest(rows, fraction)]!.timestamp
        )
      )
    );
    return { points, peak, times };
  }, [rows, metric]);
  const available = React.useMemo(
    () => metrics.map((_, i) => rows.some((row) => row.values[i] != null)),
    [metrics, rows]
  );
  const cursor = points[hover ?? selected]!;
  const unit = metrics[metric]!.unit ?? '%';
  const axis = React.useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        ...(points[points.length - 1]!.timestamp - points[0]!.timestamp >= 86400
          ? { month: '2-digit', day: '2-digit' }
          : { second: '2-digit' }),
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }),
    [points, locale]
  );
  const oneTime = points[0]!.timestamp === points[points.length - 1]!.timestamp;
  const ticks = React.useMemo(
    () => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }),
    [locale]
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        {onReset ? (
          <Button
            data-testid="resource-reset"
            size="xs"
            className="text-foreground"
            onClick={onReset}
          >
            {ts('Full range')}
          </Button>
        ) : (
          <span>{!oneTime && ts('Drag to zoom')}</span>
        )}
        <Button
          data-testid="resource-peak"
          size="xs"
          className="text-foreground"
          disabled={peak < 0}
          onClick={() => onSelect(peak)}
        >
          {ts('Locate peak')}
        </Button>
      </div>
      <div
        className={cn(
          'h-[clamp(10rem,28dvh,15rem)] min-w-0 text-[11px] tabular-nums',
          seriesInk(metric)
        )}
      >
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={points}
            margin={{ top: 10, right: 25, left: 0, bottom: 0 }}
            accessibilityLayer={false}
            aria-label={metrics[metric]!.title}
          >
            <defs>
              <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor="currentColor"
                  stopOpacity={0.13}
                  className="dark:[stop-opacity:0]"
                />
                <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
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
              domain={
                oneTime
                  ? [cursor.timestamp - 1, cursor.timestamp + 1]
                  : ['dataMin', 'dataMax']
              }
              ticks={times}
              allowDecimals={false}
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              minTickGap={16}
              tickFormatter={(s) => axis.format(s * 1000)}
              stroke="var(--muted-foreground)"
            />
            <YAxis
              width={42}
              domain={[0, unit === '%' ? 100 : 'auto']}
              tickLine={false}
              axisLine={false}
              stroke="var(--muted-foreground)"
              tickFormatter={(v) => ticks.format(v) + unit}
            />
            <Area
              type={resourceCurve}
              dataKey="value"
              stroke="currentColor"
              strokeWidth={1.25}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill={`url(#${id})`}
              dot={oneTime ? { r: 2 } : false}
              isAnimationActive={false}
            />
            {drag != null && (
              <ReferenceArea
                x1={points[drag]!.timestamp}
                x2={cursor.timestamp}
                fill="currentColor"
                fillOpacity={0.12}
              />
            )}
            <ReferenceLine
              x={cursor.timestamp}
              stroke="var(--muted-foreground)"
              strokeDasharray="3 3"
            />
            {cursor.value != null && (
              <ReferenceDot
                x={cursor.timestamp}
                y={cursor.value}
                r={4}
                fill="var(--card)"
                stroke="currentColor"
                strokeWidth={1.5}
              />
            )}
            <PlotInput
              rows={rows}
              onHover={setHover}
              onDrag={setDrag}
              onSelect={onSelect}
              onZoom={onZoom}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <div className="flex items-center gap-2 border-t pt-2 text-xs tabular-nums">
        <span className="text-muted-foreground">{ts('Local time')}</span>
        <strong className="mr-auto font-semibold">
          {clock.format(cursor.timestamp * 1000)}
        </strong>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={ts('Previous sample')}
          disabled={selected === 0}
          onClick={() => onSelect(selected - 1)}
        >
          <ChevronLeft aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={ts('Next sample')}
          disabled={selected === rows.length - 1}
          onClick={() => onSelect(selected + 1)}
        >
          <ChevronRight aria-hidden />
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {metrics.map((item, i) => (
          <Button
            key={i}
            data-testid={'resource-metric-' + i}
            aria-pressed={metric === i}
            variant="outline"
            className={cn(
              'h-auto min-w-0 flex-col items-start gap-0.5 whitespace-normal px-3 py-2 text-left shadow-none aria-pressed:border-current aria-pressed:shadow-[inset_0_-2px_currentColor]',
              seriesInk(i)
            )}
            disabled={!available[i]}
            onClick={() => onMetric(i)}
          >
            <span className="text-xs text-muted-foreground">{item.label}</span>{' '}
            <span className="text-lg font-semibold tracking-tight tabular-nums">
              {formats[i]!(rows[hover ?? selected]!.values[i])}
            </span>
          </Button>
        ))}
      </div>
    </>
  );
}
