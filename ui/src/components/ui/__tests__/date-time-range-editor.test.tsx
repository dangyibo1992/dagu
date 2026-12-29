// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import userEvent from '@/test/userEvent';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DateTimeEditor, DateTimeRangeEditor } from '../date-time-range-editor';

const local = (hour: number, minute: number, second = 0) =>
  new Date(2026, 11, 29, hour, minute, second).getTime() / 1000;
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const unit = (name: string) => screen.getByRole('spinbutton', { name });

function renderRange() {
  const onApply = vi.fn();
  const onBack = vi.fn();
  render(
    <DateTimeRangeEditor
      from={local(20, 45)}
      to={local(21, 0)}
      max={local(22, 0)}
      onApply={onApply}
      onBack={onBack}
    />
  );
  return { onApply, onBack };
}

describe('DateTimeRangeEditor', () => {
  it('edits endpoints separately, moves between fields, and applies local timestamps once', async () => {
    const user = userEvent.setup();
    const { onApply } = renderRange();
    expect(screen.getByText('00:15:00')).toBeInTheDocument();
    await user.click(unit('Hours'));
    await user.keyboard('203015');
    expect(unit('Seconds')).toHaveFocus();
    expect(screen.getByText('00:29:45')).toBeInTheDocument();
    await user.click(button(/Range end/));
    await user.click(unit('Seconds'));
    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowDown}');
    await user.click(button('Increase Seconds'));
    expect(button(/Range start/)).toHaveTextContent('20:30:15');
    expect(button(/Range end/)).toHaveTextContent('21:00:02');
    expect(onApply).not.toHaveBeenCalled();
    await user.click(button('Apply'));
    expect(onApply).toHaveBeenCalledExactlyOnceWith(
      local(20, 30, 15),
      local(21, 0, 2)
    );
  });

  it('blocks reversed, invalid, and future ranges even on Enter', () => {
    const { onApply, onBack } = renderRange();
    expect(button('December 30, 2026')).toBeDisabled();
    expect(button('Next month')).toBeDisabled();
    fireEvent.change(unit('Hours'), { target: { value: '21' } });
    expect(button('Apply')).toBeDisabled();
    fireEvent.change(unit('Hours'), { target: { value: '24' } });
    expect(unit('Hours')).toHaveAttribute('aria-invalid', 'true');
    expect(button('Apply')).toBeDisabled();
    fireEvent.change(unit('Hours'), { target: { value: '20' } });
    fireEvent.click(button(/Range end/));
    fireEvent.change(unit('Hours'), { target: { value: '23' } });
    fireEvent.keyDown(unit('Hours'), { key: 'Enter' });
    expect(button('Apply')).toBeDisabled();
    fireEvent.click(button('Back'));
    expect(onBack).toHaveBeenCalledOnce();
    expect(onApply).not.toHaveBeenCalled();
  });
});

describe('DateTimeEditor', () => {
  it('supports bounded days across a leap month with a roving keyboard focus', async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    render(
      <DateTimeEditor
        utc
        mode="date"
        value={Date.UTC(2024, 2, 1) / 1000}
        min={Date.UTC(2024, 1, 29) / 1000}
        onApply={onApply}
      />
    );
    button('March 1, 2024').focus();
    await user.keyboard('{ArrowLeft}');
    const leapDay = button('February 29, 2024');
    await vi.waitFor(() => expect(leapDay).toHaveFocus());
    expect(button('February 28, 2024')).toBeDisabled();
    expect(button('Previous month')).toBeDisabled();
    await user.keyboard('{Enter}');
    expect(onApply).toHaveBeenCalledWith(Date.UTC(2024, 1, 29) / 1000);
  });

  it('returns month starts in the caller’s wall clock', () => {
    const onApply = vi.fn();
    render(
      <DateTimeEditor
        utc
        mode="month"
        value={Date.UTC(2025, 9, 18) / 1000}
        onApply={onApply}
      />
    );
    fireEvent.click(button('Next year'));
    fireEvent.click(button('January 2026'));
    expect(onApply).toHaveBeenCalledWith(Date.UTC(2026, 0, 1) / 1000);
  });

  it('offers minute precision without displaying or retaining hidden seconds', () => {
    const onApply = vi.fn();
    render(
      <DateTimeEditor
        utc
        mode="time"
        showSeconds={false}
        value={Date.UTC(2025, 6, 1, 23, 0, 15) / 1000}
        onApply={onApply}
      />
    );
    expect(
      screen.queryByRole('spinbutton', { name: 'Seconds' })
    ).not.toBeInTheDocument();
    fireEvent.keyDown(unit('Minutes'), { key: 'ArrowDown' });
    fireEvent.keyDown(unit('Minutes'), { key: 'Enter' });
    expect(onApply).toHaveBeenCalledWith(Date.UTC(2025, 6, 1, 23, 59) / 1000);
  });
});
