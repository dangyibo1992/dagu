// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DateTimeField, PeriodField } from '../date-time-field';

describe('DateTimeField', () => {
  it('selects a bounded day immediately from the anchored picker', () => {
    const change = vi.fn();
    render(
      <DateTimeField
        mode="date"
        value="2026-12-24"
        min="2026-12-21"
        max="2026-12-27"
        onChange={change}
      />
    );
    const input = screen.getByRole('textbox');
    fireEvent.keyDown(input, { altKey: true, key: 'ArrowDown' });
    expect(
      screen.getByRole('dialog', { name: 'Open date picker' })
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'December 20, 2026' })
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'December 28, 2026' })
    ).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'December 27, 2026' }));
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
    expect(change).toHaveBeenCalledWith('2026-12-27');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('selects a month without introducing a day into the filter', () => {
    const change = vi.fn();
    render(<PeriodField period="month" value="2026-04" onChange={change} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open date picker' }));
    fireEvent.click(screen.getByRole('button', { name: 'August 2026' }));
    expect(change).toHaveBeenCalledWith('2026-08');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens from the field, allows clearing and leaves the other field accessible', () => {
    const change = vi.fn();
    render(
      <>
        <DateTimeField
          aria-label="Start"
          mode="date"
          value="2026-04-01"
          onChange={change}
        />
        <DateTimeField
          aria-label="End"
          mode="date"
          value=""
          onChange={change}
        />
      </>
    );
    fireEvent.click(screen.getByLabelText('Start'));
    expect(screen.getByRole('dialog')).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'End' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(change).toHaveBeenCalledExactlyOnceWith('');
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByLabelText('End'));
    expect(
      screen.queryByRole('button', { name: 'Clear selection' })
    ).toBeNull();
    expect(screen.queryByRole('button', { pressed: true })).toBeNull();
  });

  it('keeps cron edits at minute precision and cancels a draft on Escape', () => {
    const change = vi.fn();
    render(<DateTimeField mode="time" value="19:32" onChange={change} />);
    const trigger = screen.getByRole('button', { name: 'Open time picker' });
    fireEvent.click(trigger);
    expect(screen.getAllByRole('spinbutton')).toHaveLength(2);
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Minutes' }), {
      target: { value: '48' },
    });
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(change).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(trigger);
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Hours' }), {
      target: { value: '23' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(change).toHaveBeenCalledWith('23:32');
  });

  it('blocks invalid required edits from submitting an older value', () => {
    const change = vi.fn();
    render(
      <DateTimeField required value="2028-01-10T00:00" onChange={change} />
    );
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '2027-02-29T00:00' } });
    fireEvent.blur(input);
    expect(input).toBeInvalid();
    expect(change).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '2028-02-29 00:00' } });
    expect(input).toBeValid();
    expect(change).toHaveBeenCalledWith('2028-02-29T00:00');
  });

  it('preserves wall clock seconds, including in a local DST gap', () => {
    const change = vi.fn();
    render(
      <DateTimeField
        value="2026-03-08T02:10:23"
        showSeconds
        onChange={change}
      />
    );
    const input = screen.getByRole('textbox') as HTMLInputElement;
    input.setSelectionRange(18, 18);
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(change).toHaveBeenCalledWith('2026-03-08T02:10:24');
    fireEvent.change(input, { target: { value: '2026-03-08 02:56:33' } });
    expect(change).toHaveBeenCalledWith('2026-03-08T02:56:33');
    fireEvent.click(screen.getByRole('button', { name: 'Open date picker' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(change).toHaveBeenLastCalledWith('2026-03-08T02:10:23');
  });
});
