// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  BackfillOnFailure,
  BackfillRerun,
  BackfillSlotState,
  BackfillStatus,
} from '@/api/v1/schema';
import { BackfillProgress } from '../BackfillProgress';

const backfill = {
  id: 'bf123456',
  dag: 'etl',
  status: BackfillStatus.running,
  submittedAt: '2026-11-01T00:00:00Z',
  rerun: BackfillRerun.none,
  maxConcurrency: 1,
  onFailure: BackfillOnFailure.stop,
  slotCount: 3,
  counts: { succeeded: 2, running: 1 },
};

describe('BackfillProgress', () => {
  it('distinguishes waiting, skipped and unexecuted slots', () => {
    render(
      <BackfillProgress
        backfill={{
          ...backfill,
          counts: { waiting: 1, skipped: 1, [BackfillSlotState.not_run]: 1 },
        }}
      />
    );
    const legend = screen.getByRole('list', { name: 'Slot states' });
    expect(legend.querySelector('.lucide-hourglass')).toBeInTheDocument();
    expect(legend.querySelector('.lucide-skip-forward')).toBeInTheDocument();
    expect(legend.querySelector('.lucide-minus')).toBeInTheDocument();
  });

  // The state that the slot list shows can run out as the backfill goes on;
  // its button stays, so that the filter can be cleared.
  it('keeps the selected state in the legend at zero', () => {
    const onSelect = vi.fn();
    render(
      <BackfillProgress
        backfill={backfill}
        selected={BackfillSlotState.pending}
        onSelect={onSelect}
      />
    );

    const running = screen.getByRole('button', { name: /1\s*Running/ });
    expect(running.querySelector('svg')).toHaveClass(
      'motion-safe:animate-spin'
    );
    const pending = screen.getByRole('button', { name: /0\s*Pending/ });
    expect(pending).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(pending);
    expect(onSelect).toHaveBeenCalledWith(null);
  });
});
