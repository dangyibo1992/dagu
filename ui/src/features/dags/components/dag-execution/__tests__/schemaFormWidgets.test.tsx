// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { WidgetProps } from '@rjsf/utils';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { schemaFormWidgets } from '../schemaFormWidgets';

const TextareaWidget = schemaFormWidgets.TextareaWidget as ComponentType<
  Partial<WidgetProps>
>;

describe('schemaFormWidgets', () => {
  it.each<[string, string, string, string]>([
    ['TimeWidget', '09:12:30+03:00', '09:30:15', '09:30:15+03:00'],
    ['TimeWidget', '09:12Z', '09:30:00', '09:30:00Z'],
    ['DateWidget', '2028-02-01', '2028-02-29', '2028-02-29'],
    [
      'DateTimeWidget',
      '2026-12-01T03:00:00Z',
      '2026-12-02 15:45:05',
      new Date(2026, 11, 2, 15, 45, 5).toISOString(),
    ],
  ])(
    'round trips %s and clears its optional value',
    (name, value, edited, expected) => {
      const Widget = schemaFormWidgets[name] as ComponentType<
        Partial<WidgetProps>
      >;
      const change = vi.fn();
      render(
        <Widget
          id="root_date"
          value={value}
          onChange={change}
          schema={{ type: 'string' }}
          onBlur={vi.fn()}
          onFocus={vi.fn()}
        />
      );
      const input = screen.getByRole('textbox');
      fireEvent.change(input, { target: { value: edited } });
      expect(change).toHaveBeenCalledWith(expected);
      fireEvent.change(input, { target: { value: '' } });
      expect(change).toHaveBeenLastCalledWith(undefined);
    }
  );

  it('renders schema textarea widgets at one-line height by default', () => {
    render(
      <TextareaWidget
        id="root_message"
        htmlName="message"
        schema={{ type: 'string' }}
        value=""
        required={false}
        disabled={false}
        readonly={false}
        autofocus={false}
        options={{ emptyValue: undefined }}
        onChange={vi.fn()}
        onBlur={vi.fn()}
        onFocus={vi.fn()}
      />
    );

    const textarea = screen.getByRole('textbox');

    expect(textarea).toHaveAttribute('rows', '1');
    expect(textarea).toHaveClass('min-h-9');
    expect(textarea).not.toHaveClass('min-h-16');
  });

  it('auto-grows schema textarea widgets on input', () => {
    render(
      <TextareaWidget
        id="root_message"
        htmlName="message"
        schema={{ type: 'string' }}
        value=""
        required={false}
        disabled={false}
        readonly={false}
        autofocus={false}
        options={{ emptyValue: undefined, rows: 1 }}
        onChange={vi.fn()}
        onBlur={vi.fn()}
        onFocus={vi.fn()}
      />
    );

    const textarea = screen.getByRole('textbox');
    Object.defineProperty(textarea, 'scrollHeight', {
      configurable: true,
      value: 180,
    });

    fireEvent.input(textarea, { target: { value: 'line 1\nline 2' } });

    expect(textarea.style.height).toBe('150px');
    expect(textarea.style.overflowY).toBe('auto');
  });
});
