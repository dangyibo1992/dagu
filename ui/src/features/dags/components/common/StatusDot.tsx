import { Status } from '@/api/v1/schema';
import { useI18n } from '@/i18n/I18nProvider';
import { StatusDot as StatusMark } from '@/components/ui/status-dot';
import { statusLabelText } from '@/lib/status-utils';
import React from 'react';

type Props = {
  status: Status;
  statusLabel?: string;
};

export function StatusDot({ status, statusLabel }: Props): React.JSX.Element {
  const { ts } = useI18n();
  return (
    <StatusMark
      kind="run"
      status={status}
      label={statusLabel ? ts(statusLabelText(statusLabel)) : undefined}
    />
  );
}
