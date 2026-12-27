import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/I18nProvider';
import { Columns3 } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useCockpitState } from '@/features/cockpit/hooks/useCockpitState';
import { CockpitToolbar } from '@/features/cockpit/components/CockpitToolbar';
import { DateKanbanList } from '@/features/cockpit/components/DateKanbanList';
import { ServiceDAGStrip } from '@/features/service-dags/components/ServiceDAGStrip';
import { AppBarContext } from '@/contexts/AppBarContext';

export default function CockpitPage(): React.ReactElement {
  const { t, ts } = useI18n();
  const [hideEmpty, setHideEmpty] = useState(false);
  const { setTitle } = React.useContext(AppBarContext);
  const [isTemplateSelectorOpen, setIsTemplateSelectorOpen] = useState(false);
  const { selectedWorkspace, workspaceKey } = useCockpitState();

  useEffect(() => {
    setTitle(t('navigation.cockpit'));
  }, [setTitle, t]);

  const suspendBackgroundLoading = isTemplateSelectorOpen;

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <CockpitToolbar
          selectedWorkspace={selectedWorkspace}
          onTemplateSelectorOpenChange={setIsTemplateSelectorOpen}
        />
        <Button
          type="button"
          className="mb-2 hidden md:inline-flex"
          size="sm"
          variant={hideEmpty ? 'secondary' : 'outline'}
          aria-pressed={hideEmpty}
          onClick={() => setHideEmpty((value) => !value)}
        >
          <Columns3 aria-hidden="true" />
          {ts('Hide empty columns')}
        </Button>
      </div>
      <ServiceDAGStrip bounded className="px-2 pb-3" />
      <DateKanbanList
        selectedWorkspace={selectedWorkspace}
        workspaceKey={workspaceKey}
        hideEmpty={hideEmpty}
        suspendLoadMore={suspendBackgroundLoading}
      />
    </div>
  );
}
