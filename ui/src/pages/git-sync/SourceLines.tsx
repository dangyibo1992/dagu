// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { useState, useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { GitCommitHorizontal } from 'lucide-react';
import type { components } from '@/api/v1/schema';
import { useI18n } from '@/i18n/I18nProvider';

type History = components['schemas']['SyncLineHistory'];
type Anchor = { index: number; left: number; top: number; above: boolean };

// One overlay per preview, independent of the number of lines.
function HoverLines({
  children,
  history,
}: {
  children: ReactNode;
  history: History;
}) {
  const { locale, ts } = useI18n();
  const [anchor, setAnchor] = useState<Anchor>();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const current = useRef<number | undefined>(undefined);
  useEffect(() => {
    const hide = () => {
      clearTimeout(timer.current);
      current.current = undefined;
      setAnchor(undefined);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener('keydown', key);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, []);
  const commit = anchor && history.commits[history.lines[anchor.index] ?? -1];
  return (
    <div
      onMouseOver={(event) => {
        const row = (event.target as Element).closest('tr');
        if (!row) return;
        const index = row.sectionRowIndex;
        if (current.current === index) return;
        clearTimeout(timer.current);
        current.current = index;
        setAnchor(undefined);
        if (
          !history.commits[history.lines[index] ?? -1] ||
          !row.cells[1]?.textContent?.trim()
        )
          return;
        const { top, bottom } = row.getBoundingClientRect();
        const above = top > window.innerHeight - 160;
        const left = Math.max(
          8,
          Math.min(event.clientX + 10, window.innerWidth - 368)
        );
        const y = above ? window.innerHeight - top + 6 : bottom + 6;
        timer.current = setTimeout(
          () => setAnchor({ index, left, top: y, above }),
          280
        );
      }}
      onMouseLeave={() => {
        clearTimeout(timer.current);
        current.current = undefined;
        setAnchor(undefined);
      }}
    >
      {children}
      {anchor &&
        commit &&
        createPortal(
          <div
            role="tooltip"
            style={{
              left: anchor.left,
              ...(anchor.above ? { bottom: anchor.top } : { top: anchor.top }),
            }}
            className="pointer-events-none fixed z-[9999] w-[352px] max-w-[calc(100vw-16px)] rounded-lg border bg-popover px-3 py-2.5 text-xs text-popover-foreground shadow-lg"
          >
            <div className="flex items-center gap-2">
              <strong className="truncate">{commit.author}</strong>
              <time
                className="ml-auto shrink-0 text-muted-foreground"
                dateTime={commit.committedAt}
              >
                {new Date(commit.committedAt).toLocaleString(locale)}
              </time>
            </div>
            <p className="my-1.5 line-clamp-3 break-words leading-5">
              {commit.subject}
            </p>
            <div className="flex items-center gap-1.5 text-muted-foreground">
              <GitCommitHorizontal size={14} />
              <code>{commit.hash.slice(0, 8)}</code>
              <span className="ml-auto">
                {ts('Line {number}', { number: anchor.index + 1 })}
              </span>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

export function SourceLines({
  lines,
  history,
}: {
  lines: ReactNode[];
  history?: History;
}) {
  const table = (
    <table className="w-full border-collapse font-mono text-xs leading-5">
      <tbody>
        {lines.map((line, index) => (
          <tr className="hover:bg-muted/60" key={index}>
            <td className="w-10 select-none border-r bg-muted/30 px-2 text-right align-top text-[11px] tabular-nums text-muted-foreground sm:w-12">
              {index + 1}
            </td>
            <td className="whitespace-pre-wrap px-3 [overflow-wrap:anywhere]">
              {line}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return history && history.lines.length === lines.length ? (
    <HoverLines history={history}>{table}</HoverLines>
  ) : (
    table
  );
}
