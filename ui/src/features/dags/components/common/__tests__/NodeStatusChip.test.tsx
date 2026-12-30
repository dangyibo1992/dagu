// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NodeStatus } from '@/api/v1/schema';
import NodeStatusChip from '../NodeStatusChip';

describe('NodeStatusChip', () => {
  it.each([
    [NodeStatus.Running, 'animate-spin'],
    [NodeStatus.Waiting, 'lucide-hourglass'],
    [NodeStatus.Retrying, 'lucide-rotate-cw'],
    [NodeStatus.Skipped, 'lucide-skip-forward'],
    [NodeStatus.NotStarted, 'lucide-minus'],
  ])('uses the shared decorative status shape for %i', (status, glyph) => {
    const { container } = render(
      <NodeStatusChip status={status}>{NodeStatus[status]}</NodeStatusChip>
    );
    const icon = container.querySelector('svg');
    expect(icon).toHaveClass(glyph);
    expect(icon).toHaveAttribute('aria-hidden', 'true');
    if (status === NodeStatus.Running) {
      expect(icon).toHaveClass('motion-reduce:animate-none');
    } else {
      expect(icon).not.toHaveClass('animate-spin');
    }
  });
});
