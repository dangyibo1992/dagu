// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import StartDAGModal from '../StartDAGModal';

// Renders the real schema form, unlike StartDAGModal.test.tsx, so the
// parameter layout is checked as the dialog shows it.
vi.mock('@/contexts/AuthContext', () => ({
  useIsAdmin: () => true,
}));

// The slot gives the date param its value.
vi.mock('../SlotDatesPreview', () => ({
  SlotDatesPreview: ({
    onParams,
  }: {
    onParams: (values: Record<string, string>) => void;
  }) => {
    React.useEffect(() => onParams({ date: '2026-11-09' }), [onParams]);
    return null;
  },
}));

function renderSchemaParams(
  properties: Record<string, unknown>,
  required: string[] = []
) {
  render(
    <StartDAGModal
      visible={true}
      dismissModal={vi.fn()}
      onSubmit={vi.fn()}
      dag={
        {
          name: 'schema-dag',
          paramSchema: { type: 'object', properties, required },
        } as never
      }
    />
  );
}

describe('StartDAGModal schema parameters', () => {
  it('presents the constraint when a schema parameter fails validation', async () => {
    renderSchemaParams({ batch: { type: 'integer', maximum: 5 } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'batch' }), {
      target: { value: '7' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Enqueue' }));
    expect(await screen.findByText('Must be at most 5')).toBeVisible();
  });

  it('resets one scalar parameter without overwriting other edits', () => {
    renderSchemaParams({
      batch: { type: 'integer', default: 0 },
      notes: { type: 'string' },
    });
    const batch = screen.getByRole('spinbutton', { name: 'batch' });
    const notes = screen.getByRole('textbox', { name: 'notes' });
    fireEvent.change(notes, { target: { value: 'review' } });
    fireEvent.change(batch, { target: { value: '7' } });
    fireEvent.click(
      screen.getByRole('button', { name: 'Reset batch to default' })
    );
    expect(batch).toHaveValue(0);
    expect(notes).toHaveValue('review');
  });

  it('restores the false default of a boolean parameter', () => {
    renderSchemaParams({ dry_run: { type: 'boolean', default: false } });
    const toggle = screen.getByRole('checkbox', { name: 'dry_run' });
    fireEvent.click(toggle);
    expect(toggle).toBeChecked();
    fireEvent.click(
      screen.getByRole('button', { name: 'Reset dry_run to default' })
    );
    expect(toggle).not.toBeChecked();
  });

  it('distinguishes required and optional parameters without adding to their labels', () => {
    renderSchemaParams(
      { region: { type: 'string' }, notes: { type: 'string' } },
      ['region']
    );
    expect(screen.getByText('Required')).toBeVisible();
    expect(screen.getByText('Optional')).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'notes' })).toBeVisible();
  });

  it('labels a titled field by its title, name beside it, description first', () => {
    renderSchemaParams({
      region: {
        type: 'string',
        title: 'AWS region',
        description: 'Region the instances are launched in.',
      },
    });

    // The name joins the accessible name, so params sharing a title differ.
    const input = screen.getByRole('textbox', { name: 'AWS region region' });
    // The description is read before the value is entered.
    const description = screen.getByText(
      'Region the instances are launched in.'
    );
    expect(
      description.compareDocumentPosition(input) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('uses the shared calendar for schema-generated date and time fields', () => {
    renderSchemaParams({
      day: { type: 'string', format: 'date', default: '2026-11-09' },
      clock: { type: 'string', format: 'time', default: '11:20:35Z' },
      start: {
        type: 'string',
        format: 'date-time',
        default: '2026-11-09T03:25:47Z',
      },
    });
    expect(screen.getByRole('textbox', { name: 'day' })).toHaveValue(
      '2026-11-09'
    );
    expect(screen.getByRole('textbox', { name: 'clock' })).toHaveValue(
      '11:20:35'
    );
    expect(
      (screen.getByRole('textbox', { name: 'start' }) as HTMLInputElement).value
    ).toMatch(/:47$/);
    expect(
      screen.getAllByRole('button', { name: 'Open date picker' })
    ).toHaveLength(2);
    expect(
      screen.getByRole('button', { name: 'Open time picker' })
    ).toBeVisible();
  });

  // The slot hint is visible alongside the field's format placeholder.
  it('tells the value a date param takes from the slot', async () => {
    render(
      <StartDAGModal
        visible={true}
        fileName="etl"
        dismissModal={vi.fn()}
        onSubmit={vi.fn()}
        dag={
          {
            name: 'etl',
            dateNames: ['target_day'],
            paramSchema: {
              type: 'object',
              properties: { date: { type: 'string', format: 'date' } },
            },
          } as never
        }
      />
    );

    expect(
      await screen.findByText('Left empty, it takes 2026-11-09 from the slot.')
    ).toBeInTheDocument();
  });

  it('names a radio group by its label', () => {
    renderSchemaParams({
      region: {
        type: 'string',
        title: 'AWS region',
        enum: ['us-east-1', 'us-west-2'],
      },
    });

    expect(
      screen.getByRole('radiogroup', { name: 'AWS region region' })
    ).toBeInTheDocument();
  });

  it('lets a double-click select a param name for copying', () => {
    renderSchemaParams({
      region: { type: 'string', title: 'AWS region' },
      notes: { type: 'string' },
    });

    // A cancelled mousedown with detail > 1 blocks the word selection.
    for (const name of ['region', 'notes']) {
      expect(fireEvent.mouseDown(screen.getByText(name), { detail: 2 })).toBe(
        true
      );
    }
  });

  it('labels a titled boolean by its title, name, then description', () => {
    renderSchemaParams({
      dry_run: {
        type: 'boolean',
        title: 'Dry run',
        description: 'Log the actions without launching anything.',
      },
    });

    const checkbox = screen.getByRole('checkbox', { name: 'Dry run dry_run' });
    const description = screen.getByText(
      'Log the actions without launching anything.'
    );
    expect(
      screen.getByText('Dry run').compareDocumentPosition(description) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(checkbox).toHaveAccessibleDescription(
      'Log the actions without launching anything.'
    );
  });

  it('marks a boolean that fails validation invalid', async () => {
    renderSchemaParams({ confirm: { type: 'boolean', title: 'Confirm' } }, [
      'confirm',
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Enqueue' }));

    await waitFor(() =>
      expect(
        screen.getByRole('checkbox', { name: 'Confirm confirm' })
      ).toHaveAttribute('aria-invalid', 'true')
    );
  });
});
