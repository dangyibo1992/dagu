// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Status } from '@/api/v1/schema';
import { StatusDot } from '@/components/ui/status-dot';

export function RunStatusDot({ status }: { status: Status }) {
  return <StatusDot kind="run" status={status} />;
}
