import React, { useMemo } from 'react';
import { components } from '@/api/v1/schema';
import dayjs from '@/lib/dayjs';
import { KanbanFilters, useDateKanbanData } from '../hooks/useDateKanbanData';
import { KanbanBoard } from './KanbanBoard';
import { useI18n } from '@/i18n/I18nProvider';
import { CalendarDays } from 'lucide-react';
import { I18nText } from '@/i18n/I18nText';

type DAGRunSummary = components['schemas']['DAGRunSummary'];

interface Props {
  date: string;
  hideEmpty?: boolean;
  todayStr: string;
  /**
   * Explicit filters for a saved view. When omitted, the Kanban data falls
   * back to the global AppBar workspace selection (Cockpit behavior).
   */
  filters?: KanbanFilters;
  onCardClick: (run: DAGRunSummary, event?: React.MouseEvent) => void;
  onArtifactsClick: (run: DAGRunSummary) => void;
}

export function DateKanbanSection({
  date,
  todayStr,
  hideEmpty,
  filters,
  onCardClick,
  onArtifactsClick,
}: Props): React.ReactElement {
  const { locale, ts } = useI18n();
  const yesterdayStr = useMemo(
    () => dayjs(todayStr).subtract(1, 'day').format('YYYY-MM-DD'),
    [todayStr]
  );
  const isToday = date === todayStr;
  const isLive = isToday || date === yesterdayStr;
  const { columns, error, isLoading, isEmpty, retry } = useDateKanbanData(
    date,
    isToday,
    isLive,
    filters
  );

  const loaded = Object.values(columns).reduce(
    (total, column) => total + column.runs.length,
    0
  );
  const label = isToday
    ? ts('Today')
    : date === yesterdayStr
      ? ts('Yesterday')
      : null;
  return (
    <div className="min-w-0 shrink-0">
      <div className="flex flex-wrap items-center gap-2 px-1 pb-2">
        <h2 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
          <CalendarDays
            aria-hidden="true"
            className="size-4 text-muted-foreground"
          />
          {label}
          <time
            dateTime={date}
            className="text-xs font-medium tabular-nums text-muted-foreground"
          >
            {date} {dayjs(date).locale(locale.toLowerCase()).format('ddd')}
          </time>
        </h2>
        {loaded > 0 && (
          <span className="ml-auto text-xs tabular-nums text-muted-foreground">
            {ts('Runs loaded: {count}', { count: loaded })}
          </span>
        )}
      </div>
      {isLoading ? (
        <div className="px-1 py-3 text-xs text-muted-foreground">
          <I18nText text={'Loading runs...'} />
        </div>
      ) : error ? (
        <div className="px-1 py-3 flex items-center gap-3 text-xs">
          <span className="text-destructive">
            {error.message || <I18nText text={'Failed to load runs'} />}
          </span>
          <button
            type="button"
            onClick={() => void retry()}
            className="rounded border border-border px-2 py-1 text-muted-foreground hover:text-foreground"
          >
            <I18nText text={'Retry'} />
          </button>
        </div>
      ) : isEmpty ? (
        <div className="rounded-lg border border-dashed px-3 py-3 text-center text-xs text-muted-foreground">
          <I18nText text={'No runs'} />
        </div>
      ) : (
        <KanbanBoard
          columns={columns}
          hideEmpty={hideEmpty}
          onCardClick={onCardClick}
          onArtifactsClick={onArtifactsClick}
        />
      )}
    </div>
  );
}
