import React from 'react';
import { RefreshButton } from '@/components/ui/refresh-button';
import Title from '@/components/ui/title';
import { useI18n } from '@/i18n/I18nProvider';
import { I18nText } from '@/i18n/I18nText';
import { CreateDAGButton } from '../common';
import { WorkflowShortcutMenu } from './WorkflowShortcuts';

interface DAGListHeaderProps {
  onRefresh?: () => void | Promise<void>;
  resultCount?: number;
}

const DAGListHeader: React.FC<DAGListHeaderProps> = ({
  onRefresh,
  resultCount,
}) => {
  const { ts } = useI18n();
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <Title className="text-[20px] leading-7">
          <I18nText text="Workflows" />
        </Title>
        {resultCount !== undefined && (
          <span
            role="status"
            className="rounded-md border border-border bg-muted px-1.5 py-0.5 text-xs font-medium tabular-nums text-muted-foreground"
          >
            <span aria-hidden="true">{resultCount.toLocaleString()}</span>
            <span className="sr-only">
              {ts(
                resultCount === 1 ? '{count} workflow' : '{count} workflows',
                {
                  count: resultCount.toLocaleString(),
                }
              )}
            </span>
          </span>
        )}
      </div>
      <div className="ml-auto flex items-center gap-2">
        <WorkflowShortcutMenu />
        {onRefresh && <RefreshButton onRefresh={onRefresh} />}
        <CreateDAGButton />
      </div>
    </div>
  );
};

export default DAGListHeader;
