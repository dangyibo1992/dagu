// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@/test/userEvent';
import { describe, expect, it } from 'vitest';
import { ScriptBadge } from '../script-dialog';

describe('ScriptBadge', () => {
  it('opens from the keyboard and lets the reader scroll the script', async () => {
    const user = userEvent.setup();
    render(<ScriptBadge script="echo test" />);
    const button = screen.getByRole('button');
    button.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toContainElement(
      document.activeElement as HTMLElement
    );
    expect(document.activeElement).toHaveClass('overflow-auto');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('previews the first line and opens the full script', () => {
    render(
      <ScriptBadge
        script={'\n  echo "start"\n  make build\n  make test\n'}
        stepName="build"
      />
    );

    expect(screen.getByText('echo "start"')).toBeVisible();
    expect(screen.getByText('+2 lines')).toBeVisible();

    fireEvent.click(screen.getByRole('button'));

    expect(screen.getByRole('dialog')).toHaveTextContent('make test');
  });
});
