// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { chooseOption } from '@/test/chooseOption';
import userEvent from '@/test/userEvent';
import { FieldSelect } from '../field-select';

const options = [
  { value: '', label: 'All' },
  { value: 0, label: 'Zero', group: 'Available' },
  { value: ':', label: 'Colon', group: 'Available' },
  { value: 'old', label: 'Removed', disabled: true },
];
function Form() {
  const [value, setValue] = useState('');
  return (
    <form aria-label="Filter">
      <FieldSelect
        required
        aria-label="State"
        value={value}
        onValueChange={setValue}
        options={options}
      />
    </form>
  );
}

describe('FieldSelect', () => {
  it('distinguishes empty, numeric and punctuation values in a required form', async () => {
    render(<Form />);
    const trigger = screen.getByRole('combobox', { name: 'State' });
    const form = screen.getByRole('form') as HTMLFormElement;
    expect(form.checkValidity()).toBe(false);
    await chooseOption(trigger, 'Zero');
    expect(trigger).toHaveAttribute('data-value', '0');
    expect(form.checkValidity()).toBe(true);
    await chooseOption(trigger, 'Colon');
    expect(trigger).toHaveTextContent('Colon');
    await chooseOption(trigger, 'All');
    expect(trigger).toHaveAttribute('data-value', '');
    expect(form.checkValidity()).toBe(false);
  });
  it('keeps the value on Escape, labels groups and skips disabled entries', async () => {
    render(<Form />);
    const user = userEvent.setup();
    const trigger = screen.getByRole('combobox');
    trigger.focus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('option', { name: 'Removed' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
    expect(screen.getByRole('group', { name: 'Available' })).toBeVisible();
    await user.keyboard('{End}{Escape}');
    expect(trigger).toHaveTextContent('All');
    expect(trigger).toHaveFocus();
  });
  it('filters long lists, supports keyboard selection and clears the query on close', async () => {
    const user = userEvent.setup();
    const change = vi.fn();
    const items = Array.from({ length: 12 }, (_, value) => ({
      value,
      label: 'Cluster ' + value,
    }));
    render(
      <FieldSelect
        aria-label="Cluster"
        value={0}
        options={items}
        onValueChange={change}
      />
    );
    const trigger = screen.getByRole('combobox');
    await user.click(trigger);
    const search = screen.getByRole('searchbox');
    await user.type(search, 'none');
    expect(screen.getByRole('status')).toHaveTextContent('No matches');
    await user.clear(search);
    await user.type(search, 'cluster 11');
    expect(search).toHaveValue('cluster 11');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await user.keyboard('{ArrowDown}{Enter}');
    expect(change).toHaveBeenCalledWith('11');
    await user.click(trigger);
    expect(screen.getByRole('searchbox')).toHaveValue('');
  });
});
