// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  useUserPreferences,
  workflowColumns,
  type WorkflowColumn,
} from '@/contexts/UserPreference';
import { useI18n } from '@/i18n/I18nProvider';

const labels: Record<WorkflowColumn, string> = {
  LastRun: 'Last Run',
  Activity: 'Activity',
  Schedule: 'Schedule',
  Webhook: 'Webhook',
};

export function WorkflowDisplayOptions({
  showWebhooks,
  showActivity,
}: {
  showWebhooks: boolean;
  showActivity: boolean;
}) {
  const { ts } = useI18n();
  const { preferences, updatePreference } = useUserPreferences();
  const hidden = preferences.hiddenWorkflowColumns;
  const columns = workflowColumns.filter(
    (id) =>
      (id !== 'Webhook' || showWebhooks) && (id !== 'Activity' || showActivity)
  );
  const title = ts('Display options');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          type="button"
          aria-label={title}
          title={title}
          className="hidden size-9 shrink-0 p-0 md:inline-flex"
        >
          <Settings2 className="size-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuLabel>{ts('Density')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={preferences.density}
          onValueChange={(value) => {
            if (value === 'standard' || value === 'compact')
              updatePreference('density', value);
          }}
        >
          <DropdownMenuRadioItem value="standard">
            {ts('Standard')}
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="compact">
            {ts('Compact')}
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{ts('Columns')}</DropdownMenuLabel>
        {columns.map((column) => (
          <DropdownMenuCheckboxItem
            key={column}
            checked={!hidden.includes(column)}
            onSelect={(event) => event.preventDefault()}
            onCheckedChange={(checked) =>
              updatePreference(
                'hiddenWorkflowColumns',
                checked
                  ? hidden.filter((id) => id !== column)
                  : [...hidden, column]
              )
            }
          >
            {ts(labels[column])}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={!columns.some((id) => hidden.includes(id))}
          onSelect={() =>
            updatePreference(
              'hiddenWorkflowColumns',
              hidden.filter((id) => !columns.includes(id))
            )
          }
        >
          {ts('Show all columns')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
