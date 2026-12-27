// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  CalendarRange,
  Hash,
  Tag,
  Workflow,
  X,
  type LucideIcon,
} from 'lucide-react';
import { RunBackfillFilter } from '@/api/v1/schema';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/I18nProvider';

export type RunFilterKey =
  | 'name'
  | 'dagRunId'
  | 'status'
  | 'labels'
  | 'backfill';

interface Props {
  name: string;
  dagRunId: string;
  labels: string[];
  status?: string;
  backfill: RunBackfillFilter;
  from?: string;
  to?: string;
  timezone: string;
  canResetRange: boolean;
  onResetRange(): void;
  onRemove(key: RunFilterKey, value?: string): void;
}

function FilterChip({
  text,
  icon: Icon,
  remove,
  onClick,
}: {
  text: string;
  icon?: LucideIcon;
  remove: string;
  onClick(): void;
}) {
  return (
    <Button
      variant="outline"
      type="button"
      size="xs"
      onClick={onClick}
      className="h-auto min-h-7 min-w-0 max-w-full gap-1.5 px-2 text-xs font-normal shadow-none"
      aria-label={remove}
      title={remove}
    >
      {Icon && <Icon aria-hidden />}
      <span className="truncate">{text}</span>
      <X aria-hidden className="text-muted-foreground" />
    </Button>
  );
}

// All values here are from the active query. A draft in an input must not
// become a removable filter before Search submits it.
export function AppliedRunFilters({
  name,
  dagRunId,
  status,
  labels,
  backfill,
  from,
  to,
  timezone,
  canResetRange,
  onResetRange,
  onRemove,
}: Props) {
  const { ts } = useI18n();
  const start = from?.replace('T', ' ');
  const end = to?.replace('T', ' ');
  const range =
    start && end
      ? start + ' → ' + end
      : start
        ? ts('From') + ' ' + start
        : end
          ? ts('To') + ' ' + end
          : ts('Any date');
  const zone = timezone || ts('Local Timezone');
  const clear = (label: string) => ts('Remove {label}', { label });
  const backfillText =
    backfill === RunBackfillFilter.only
      ? ts('Backfill runs only')
      : ts('Without backfills');
  return (
    <div
      data-testid="applied-run-filters"
      role="group"
      aria-label={ts('Applied filters')}
      className="flex min-w-0 flex-wrap items-center gap-1.5 border-t border-border pt-2 text-xs"
    >
      <div className="mr-1 flex min-w-0 max-w-full items-center gap-1.5 text-muted-foreground">
        <CalendarRange aria-hidden className="size-3.5 shrink-0" />
        <span className="min-w-0 tabular-nums [overflow-wrap:anywhere]">
          {range} {zone}
        </span>
        {canResetRange && (
          <Button
            variant="ghost"
            type="button"
            size="icon-sm"
            aria-label={ts('Reset range to today')}
            title={ts('Reset range to today')}
            className="size-6 shrink-0"
            onClick={onResetRange}
          >
            <X aria-hidden />
          </Button>
        )}
      </div>
      {name && (
        <FilterChip
          text={name}
          icon={Workflow}
          remove={clear(ts('Workflow') + ' ' + name)}
          onClick={() => onRemove('name')}
        />
      )}
      {dagRunId && (
        <FilterChip
          text={dagRunId}
          icon={Hash}
          remove={clear(ts('Run ID') + ' ' + dagRunId)}
          onClick={() => onRemove('dagRunId')}
        />
      )}
      {status && (
        <FilterChip
          text={status}
          remove={clear(ts('Status') + ' ' + status)}
          onClick={() => onRemove('status')}
        />
      )}
      {backfill !== RunBackfillFilter.all && (
        <FilterChip
          text={backfillText}
          remove={clear(backfillText)}
          onClick={() => onRemove('backfill')}
        />
      )}
      {Array.from(new Set(labels)).map((label) => (
        <FilterChip
          key={label}
          text={label}
          icon={Tag}
          remove={clear(label)}
          onClick={() => onRemove('labels', label)}
        />
      ))}
    </div>
  );
}
