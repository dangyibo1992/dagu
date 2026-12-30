// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  Ban,
  Check,
  Clock3,
  Hourglass,
  Loader2,
  Minus,
  RotateCw,
  SkipForward,
  Square,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react';
import { NodeStatus, Status } from '@/api/v1/schema';

// A run and a step share the same wire values except for 5, which means
// queued for a run and skipped for a step. Retrying is a step-only state.
const shared = {
  [Status.NotStarted]: Minus,
  [Status.Running]: Loader2,
  [Status.Success]: Check,
  [Status.Failed]: X,
  [Status.Aborted]: Square,
  [Status.PartialSuccess]: TriangleAlert,
  [Status.Waiting]: Hourglass,
  [Status.Rejected]: Ban,
};
const runs: Record<Status, LucideIcon> = {
  ...shared,
  [Status.Queued]: Clock3,
};
const steps: Record<NodeStatus, LucideIcon> = {
  ...shared,
  [NodeStatus.Skipped]: SkipForward,
  [NodeStatus.Retrying]: RotateCw,
};

export function runGlyph(status: Status): LucideIcon {
  return runs[status] ?? Minus;
}

export function stepGlyph(status: NodeStatus): LucideIcon {
  return steps[status] ?? Minus;
}
