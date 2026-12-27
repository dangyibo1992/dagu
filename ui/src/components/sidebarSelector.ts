// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { cn } from '@/lib/utils';

/** Project, workspace and remote node selectors share the sidebar's icon rail. */
export function sidebarSelectorClass(collapsed: boolean) {
  return cn(
    'h-9 rounded-md text-sm text-sidebar-accent-foreground shadow-none focus-visible:border-sidebar-ring [[data-density=compact]_&]:h-8',
    collapsed
      ? 'w-8 justify-center border-transparent bg-transparent px-0 hover:border-transparent hover:bg-sidebar-hover [&>svg:last-child]:hidden'
      : 'w-full border-sidebar-border bg-sidebar-hover px-2 hover:bg-sidebar-active'
  );
}
