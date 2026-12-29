// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@/test/userEvent';
import { ResourceRangeMenu, resourceWindow } from '../ResourceRangeMenu';

describe('resource history range', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows only the two quick windows and opens longer ranges from the keyboard', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(
      <ResourceRangeMenu preset={resourceWindow(null)} onChange={onChange} />
    );
    expect(resourceWindow('invalid').id).toBe('15m');
    expect(screen.getAllByRole('button')).toHaveLength(3);
    expect(
      screen.getByRole('button', { name: '15 min', pressed: true })
    ).toBeVisible();
    const more = screen.getByRole('button', { name: 'More' });
    more.focus();
    await user.keyboard('{ArrowDown}');
    const first = await screen.findByRole('menuitemradio', {
      name: 'Last hour',
    });
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(4);
    await waitFor(() => expect(first).toHaveFocus());
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith('1h');
    rerender(
      <ResourceRangeMenu preset={resourceWindow('1h')} onChange={onChange} />
    );
    expect(more).toHaveTextContent('1 hour');
    expect(more).toHaveAttribute('aria-pressed', 'true');
    await user.click(more);
    expect(
      await screen.findByRole('menuitemradio', {
        name: 'Last hour',
        checked: true,
      })
    ).toBeVisible();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(more).toHaveFocus());
    await user.click(screen.getByRole('button', { name: '5 min' }));
    expect(onChange).toHaveBeenLastCalledWith('5m');
  });

  it.each([320, 1280])(
    'returns to the menu and preserves a fixed range down to seconds at %i px',
    async (width) => {
      vi.stubGlobal('innerWidth', width);
      const user = userEvent.setup();
      const onChange = vi.fn();
      const fixed = { from: 1735603801, to: 1735604777 };
      render(
        <ResourceRangeMenu
          preset={resourceWindow(null)}
          fixed={fixed}
          onChange={onChange}
        />
      );
      const trigger = screen.getByRole('button', {
        name: 'Custom',
        pressed: true,
      });
      await user.click(trigger);
      await user.click(
        await screen.findByRole('menuitem', { name: 'Custom range' })
      );
      await user.tab();
      expect(
        screen.getByRole('dialog', { name: 'Custom range' })
      ).toContainElement(document.activeElement as HTMLElement);
      await user.click(screen.getByRole('button', { name: 'Back' }));
      expect(
        await screen.findByRole('menuitem', { name: 'Custom range' })
      ).toHaveFocus();
      await user.keyboard('{Enter}{Escape}');
      await waitFor(() => expect(trigger).toHaveFocus());
      expect(onChange).not.toHaveBeenCalled();
      await user.click(trigger);
      await user.click(
        await screen.findByRole('menuitem', { name: 'Custom range' })
      );
      await user.click(screen.getByRole('button', { name: 'Apply' }));
      expect(onChange).toHaveBeenCalledWith('15m', fixed);
      await waitFor(() => expect(trigger).toHaveFocus());
    }
  );
});
