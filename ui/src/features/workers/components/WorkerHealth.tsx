// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Check, Minus, TriangleAlert, Unplug } from 'lucide-react';
import type { WorkerHealthStatus } from '@/api/v1/schema';
import { useI18n } from '@/i18n/I18nProvider';
import { statusMarkText } from '@/lib/statusPalette';

const health = {
  healthy: [Check, 'Healthy', 'success'],
  warning: [TriangleAlert, 'Warning', 'warning'],
  unhealthy: [Unplug, 'Offline', 'error'],
} as const;

function WorkerHealth({
  healthStatus,
  decorative,
}: {
  healthStatus: WorkerHealthStatus;
  decorative?: boolean;
}) {
  const { ts } = useI18n();
  const [Icon, label, tone] =
    health[healthStatus] ?? ([Minus, 'Unknown', 'neutral'] as const);
  return (
    <Icon
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative}
      aria-label={decorative ? undefined : ts(label)}
      className={`size-3.5 shrink-0 ${statusMarkText(tone)}`}
      strokeWidth={2.5}
    />
  );
}

export default WorkerHealth;
