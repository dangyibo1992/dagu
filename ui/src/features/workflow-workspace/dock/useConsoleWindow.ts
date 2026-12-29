// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Entry } from './consoleSession';

// Virtualize by measured height. A long line is one searchable entry even
// when it spans many visual rows. Measurements expire with their entries.
export function useConsoleWindow(
  lines: Entry[],
  wrap: boolean,
  follow: boolean,
  query: string,
  errors: boolean
) {
  const viewport = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [size, setSize] = useState({ width: 800, height: 600 });
  const narrow = size.width < 540;
  const estimate = narrow ? 44 : 22;
  const measured = useMemo(
    () => new WeakMap<Entry, number>(),
    [size.width, wrap]
  );
  const [version, bump] = useState(0);
  const offsets = useMemo(() => {
    const result = [0];
    let height = 0;
    for (const line of lines) {
      height += measured.get(line) ?? estimate;
      result.push(height);
    }
    return result;
  }, [lines, estimate, measured, version]);

  const indexAt = (position: number) => {
    let low = 0,
      high = lines.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (offsets[mid + 1]! <= position) low = mid + 1;
      else high = mid;
    }
    return low;
  };
  const start = Math.max(0, indexAt(top) - 8);
  const end = Math.min(lines.length, indexAt(top + size.height) + 9);
  const height = offsets[lines.length]!;

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth && el.clientHeight)
        setSize({ width: el.clientWidth, height: el.clientHeight });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el || !wrap) return;
    let changed = false,
      delta = 0;
    for (const element of el.querySelectorAll<HTMLElement>(
      '[data-line-index]'
    )) {
      const index = Number(element.dataset.lineIndex);
      const line = lines[index];
      const actual = element.offsetHeight;
      if (!actual || !line) continue;
      const previous = measured.get(line) ?? estimate;
      if (previous === actual) continue;
      measured.set(line, actual);
      if (offsets[index + 1]! <= el.scrollTop) delta += actual - previous;
      changed = true;
    }
    if (changed) {
      if (!follow && delta) el.scrollTop += delta;
      bump((n) => n + 1);
    }
  }, [lines, start, end, wrap, measured, estimate, offsets, follow]);

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    if (follow) el.scrollTop = el.scrollHeight;
    setTop(el.scrollTop);
  }, [follow, size, height, lines.length, version]);

  useLayoutEffect(() => {
    if ((query || errors) && viewport.current) {
      viewport.current.scrollTop = 0;
      setTop(0);
    }
  }, [query, errors]);

  return {
    viewport,
    setTop,
    narrow,
    start,
    visible: lines.slice(start, end),
    height,
    paddingTop: offsets[start],
  };
}
