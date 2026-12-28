// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { CalendarDayStatus } from '@/api/v1/schema';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CalendarYearView } from '../CalendarYearView';

const preview2027 = {
  errors: [],
  warnings: [],
  year: 2027,
  today: '2027-01-04',
  days: [
    { date: '2027-01-01', status: CalendarDayStatus.holiday, changed: false },
  ],
  changes: { weekdaysAdded: [], weekdaysRemoved: [], dates: [] },
};

describe('CalendarYearView', () => {
  it('extends selections across months in either direction', () => {
    const onPick = vi.fn();
    const days = ['2027-01-31', '2027-02-01', '2027-02-02'].map((date) => ({
      date,
      status: CalendarDayStatus.business,
      changed: false,
    }));
    render(
      <CalendarYearView
        preview={{ ...preview2027, days }}
        year={2027}
        failed={false}
        onPick={onPick}
        onRetry={vi.fn()}
        onYearChange={vi.fn()}
        locale="en"
      />
    );
    fireEvent.click(screen.getByTitle(/2027-02-02/));
    expect(onPick).toHaveBeenLastCalledWith('2027-02-02', '2027-02-02');
    fireEvent.click(screen.getByTitle(/2027-01-31/), { shiftKey: true });
    expect(onPick).toHaveBeenLastCalledWith('2027-01-31', '2027-02-02');
    fireEvent.click(screen.getByTitle(/2027-02-01/));
    expect(onPick).toHaveBeenLastCalledWith('2027-02-01', '2027-02-01');
  });

  // The dates of the previous year must not appear under the next one
  // while it loads or when it fails.
  it('shows only the dates of the year it names', () => {
    const onRetry = vi.fn();
    render(
      <CalendarYearView
        preview={preview2027}
        year={2028}
        failed
        onRetry={onRetry}
        onYearChange={vi.fn()}
        locale="en"
      />
    );

    expect(screen.queryByRole('group', { name: 'January' })).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent(
      "Couldn't preview the calendar."
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('shows the year it names as loading', () => {
    render(
      <CalendarYearView
        preview={preview2027}
        year={2028}
        failed={false}
        onRetry={vi.fn()}
        onYearChange={vi.fn()}
        locale="en"
      />
    );

    expect(screen.queryByRole('group', { name: 'January' })).toBeNull();
    expect(screen.getByText('Loading 2028...')).toBeInTheDocument();
  });
});
