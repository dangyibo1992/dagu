// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { components } from '@/api/v1/schema';

// The header's last sample must be a point that the chart can display.
export function isValidSample({
  value,
  timestamp,
}: components['schemas']['MetricPoint']) {
  return (
    Number.isFinite(value) &&
    value >= 0 &&
    Number.isFinite(timestamp) &&
    timestamp >= 0 &&
    timestamp <= 8.64e12
  );
}
