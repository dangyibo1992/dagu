// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { BackfillStatus } from '@/api/v1/schema';
import { StatusChip, type StatusChipProps } from '@/components/ui/status-chip';
import { BACKFILL_STATUS_LOOK } from '../lib/backfillState';

/** A backfill's status, in the colors of run statuses. */
export function BackfillStatusChip({
  status,
  size = 'sm',
}: {
  status: BackfillStatus;
  size?: StatusChipProps['size'];
}) {
  const look = BACKFILL_STATUS_LOOK[status];
  return (
    <StatusChip status={look.status} size={size}>
      {look.label}
    </StatusChip>
  );
}
