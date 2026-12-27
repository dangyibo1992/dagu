// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ChevronRight, type LucideIcon } from 'lucide-react';
import { useId, useState, type ReactElement, type ReactNode } from 'react';

export interface SectionProps {
  title: ReactNode;
  icon?: LucideIcon;
  defaultOpen?: boolean;
  /** Number of issues in the section; a badge shows it when it is not 0. */
  count?: number;
  /** A new value opens the section, so that a field in it can take focus. */
  revealKey?: number;
  children: ReactNode;
}

/** Collapsible block of the inspector with a dense header button. */
export function Section({
  title,
  icon: Icon,
  defaultOpen = true,
  count = 0,
  revealKey,
  children,
}: SectionProps): ReactElement {
  const [open, setOpen] = useState(defaultOpen);
  // Opens in the same render, so that the field exists when the caller's
  // effect focuses it.
  const [seenReveal, setSeenReveal] = useState(revealKey);
  if (revealKey !== seenReveal) {
    setSeenReveal(revealKey);
    if (revealKey !== undefined) {
      setOpen(true);
    }
  }
  const bodyId = useId();
  return (
    <section className="min-w-0 border-b border-border">
      <button
        type="button"
        className="group flex min-h-9 w-full items-center gap-2 px-3 py-1 text-left text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-expanded:bg-muted/40"
        aria-expanded={open}
        aria-controls={bodyId}
        data-reveal-key={revealKey}
        onClick={() => setOpen((value) => !value)}
      >
        {Icon && (
          <Icon
            className="size-3.5 shrink-0 text-muted-foreground"
            aria-hidden
          />
        )}
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{title}</span>
        {count > 0 && (
          <span className="rounded border border-border bg-card px-1.5 text-[11px] font-medium tabular-nums">
            {count}
          </span>
        )}
        <ChevronRight
          className="size-3.5 shrink-0 text-muted-foreground group-aria-expanded:rotate-90"
          aria-hidden
        />
      </button>
      <div id={bodyId} hidden={!open} className="min-w-0 space-y-3 p-3">
        {open ? children : null}
      </div>
    </section>
  );
}
