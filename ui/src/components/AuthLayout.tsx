// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { ReactNode } from 'react';
import { DaguMark } from '@/components/DaguMark';
import { LanguageSelector } from '@/components/LanguageSelector';
import { useConfig } from '@/contexts/ConfigContext';

type AuthLayoutProps = {
  subtitle: ReactNode;
  children: ReactNode;
};

/** Centered card layout shared by the sign-in and first-run setup pages. */
export function AuthLayout({ subtitle, children }: AuthLayoutProps) {
  const config = useConfig();

  return (
    <main className="flex min-h-dvh flex-col items-center bg-background px-3 py-5 sm:px-4">
      <div className="my-auto w-full max-w-sm rounded-xl border bg-card text-card-foreground shadow-sm">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-5">
          <h1 className="flex min-w-0 items-center gap-2 text-base font-semibold tracking-tight">
            <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-foreground text-background">
              <DaguMark className="size-5" />
            </span>
            <bdi className="[overflow-wrap:anywhere]">
              {config.title || 'Dagu'}
            </bdi>
          </h1>
          <LanguageSelector />
        </header>
        <div className="space-y-4 p-4 sm:p-5">
          <h2 className="text-lg font-semibold leading-snug tracking-tight">
            {subtitle}
          </h2>
          {children}
        </div>
      </div>
    </main>
  );
}
