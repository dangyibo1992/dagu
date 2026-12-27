// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  Activity,
  ChevronDown,
  LayoutPanelTop,
  PanelRight,
  Terminal,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useI18n } from '@/i18n/I18nProvider';
import { useDock, type WorkspacePreset } from '../dock/DockContext';

const layouts = [
  ['edit', PanelRight, 'Editing layout', 'Canvas and YAML'],
  ['monitor', Activity, 'Monitoring layout', 'Canvas and step timeline'],
  ['debug', Terminal, 'Debugging layout', 'Focus on the failed step and logs'],
] as const;

/** One-off arrangements. Manual resize and panel choices stay available. */
export function WorkspacePresetMenu({
  hasRun,
  onApply,
}: {
  hasRun: boolean;
  onApply: (
    preset: WorkspacePreset,
    arrange: (preset: WorkspacePreset) => void
  ) => void;
}) {
  const { ts } = useI18n();
  const { arrange } = useDock();
  if (!arrange) return null;
  const title = ts('Workspace layout');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          data-testid="ww-presets"
          variant="outline"
          size="xs"
          aria-label={title}
          title={title}
          className="gap-1 px-2"
        >
          <LayoutPanelTop aria-hidden="true" className="size-3.5" />
          <span className="hidden @6xl:inline">{ts('Layout')}</span>
          <ChevronDown aria-hidden="true" className="size-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuLabel>{title}</DropdownMenuLabel>
        {layouts.map(([preset, Icon, label, detail]) => (
          <DropdownMenuItem
            key={preset}
            disabled={!hasRun && preset !== 'edit'}
            data-testid={'ww-preset-' + preset}
            onSelect={() => onApply(preset, arrange)}
            className="gap-3 py-2"
          >
            <Icon className="size-4" aria-hidden="true" />
            <span className="flex flex-col gap-0.5">
              <span className="font-medium">{ts(label)}</span>
              <span className="text-xs text-muted-foreground">
                {ts(detail)}
              </span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
