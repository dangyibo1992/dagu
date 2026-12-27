import React, { useMemo } from 'react';
import { components, ViewColumn } from '@/api/v1/schema';
import { useIsMobile } from '@/hooks/useIsMobile';
import {
  normalizeViewColumns,
  VIEW_COLUMN_LABELS,
} from '@/features/views/viewColumns';
import { KanbanColumn } from './KanbanColumn';
import { MobileKanbanBoard } from './MobileKanbanBoard';
import type { KanbanColumns } from '../hooks/useDateKanbanData';

type DAGRunSummary = components['schemas']['DAGRunSummary'];

interface Props {
  columns: KanbanColumns;
  hideEmpty?: boolean;
  onCardClick: (run: DAGRunSummary, event?: React.MouseEvent) => void;
  onArtifactsClick: (run: DAGRunSummary) => void;
  visibleColumns?: readonly ViewColumn[];
}

export function KanbanBoard({
  columns,
  onCardClick,
  onArtifactsClick,
  visibleColumns,
  hideEmpty = false,
}: Props): React.ReactElement {
  const isMobile = useIsMobile();
  const columnOrder = useMemo(
    () => normalizeViewColumns(visibleColumns),
    [visibleColumns]
  );

  if (isMobile) {
    return (
      <MobileKanbanBoard
        columns={columns}
        visibleColumns={columnOrder}
        onCardClick={onCardClick}
        onArtifactsClick={onArtifactsClick}
      />
    );
  }

  // Keep incomplete columns visible so loading, errors and retry controls
  // never disappear with the empty states.
  const shown = hideEmpty
    ? columnOrder.filter((key) => {
        const column = columns[key];
        return (
          column.runs.length ||
          column.hasMore ||
          column.error ||
          column.loadMoreError ||
          column.isInitialLoading ||
          column.isLoadingMore
        );
      })
    : columnOrder;
  return (
    <div className="flex gap-2 min-h-0 overflow-x-auto px-0.5 pb-1 max-h-[50vh] [&>section]:min-w-[180px] [&>section]:max-w-[420px]">
      {shown.map((column) => (
        <KanbanColumn
          key={column}
          title={VIEW_COLUMN_LABELS[column]}
          column={columns[column]}
          onCardClick={onCardClick}
          onArtifactsClick={onArtifactsClick}
        />
      ))}
    </div>
  );
}
