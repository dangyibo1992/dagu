// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { components } from '@/api/v1/schema';

/** A configured step can still be waiting for its first report. Older servers sent only the revision. */
export function hasStepProgress(
  node: components['schemas']['Node'] | undefined
) {
  return !!(node?.progressEnabled || node?.progressRevision);
}
