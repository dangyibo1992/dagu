// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Status } from '@/api/v1/schema';
import userEvent from '@/test/userEvent';
import ActivityBars from '../ActivityBars';

it('offers keyboard inspection and activation with one tab stop per strip', async () => {
  const user = userEvent.setup();
  const open = vi.fn();
  const runs = [Status.Success, Status.Failed].map((status, index) => {
    const start = Date.now() - (index + 1) * 3600000;
    return {
      dagRunId: 'run-' + index,
      status,
      startedAt: new Date(start).toISOString(),
      finishedAt: new Date(start + 12000).toISOString(),
    };
  });
  render(
    <ActivityBars activity={{ runs, truncated: false }} onOpenRun={open} />
  );
  const latest = screen.getByRole('button', { name: /Succeeded/ });
  const previous = screen.getByRole('button', { name: /Failed/ });
  await user.tab();
  expect(latest).toHaveFocus();
  expect(previous).toHaveAttribute('tabindex', '-1');
  expect(await screen.findByRole('tooltip')).toHaveTextContent('Succeeded');
  await user.keyboard('{ArrowLeft}');
  expect(previous).toHaveFocus();
  expect(await screen.findByRole('tooltip')).toHaveTextContent('Failed');
  await user.keyboard('{Enter}');
  expect(open).toHaveBeenCalledWith('run-1', expect.anything());
  await user.keyboard('{ArrowRight}');
  expect(latest).toHaveFocus();
});
