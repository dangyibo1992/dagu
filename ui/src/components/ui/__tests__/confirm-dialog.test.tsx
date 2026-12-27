// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@/test/userEvent';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog, type ConfirmDialogProps } from '../confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../dropdown-menu';

function Host(
  props: Partial<
    Omit<ConfirmDialogProps, 'visible' | 'dismissModal' | 'children'>
  >
) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Opener
      </button>
      <ConfirmDialog
        title="Sure?"
        buttonText="Do it"
        onSubmit={() => setOpen(false)}
        {...props}
        visible={open}
        dismissModal={() => setOpen(false)}
      >
        Body
      </ConfirmDialog>
    </>
  );
}

describe('ConfirmDialog', () => {
  it('focuses the confirm button by default', async () => {
    const user = userEvent.setup();
    render(<Host />);
    await user.click(screen.getByRole('button', { name: 'Opener' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Do it' })).toHaveFocus()
    );
  });

  it('focuses Cancel with initialFocus="cancel"', async () => {
    const user = userEvent.setup();
    render(<Host initialFocus="cancel" />);
    await user.click(screen.getByRole('button', { name: 'Opener' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
    );
  });

  it('focuses Cancel while the confirm button is disabled', async () => {
    const user = userEvent.setup();
    render(<Host submitDisabled />);
    await user.click(screen.getByRole('button', { name: 'Opener' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
    );
  });

  it('gives the focus back to the opener with restoreFocus', async () => {
    const user = userEvent.setup();
    render(<Host initialFocus="cancel" restoreFocus />);
    const opener = screen.getByRole('button', { name: 'Opener' });
    await user.click(opener);
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('runs the secondary action between Cancel and the confirm button', async () => {
    const user = userEvent.setup();
    const onSecondary = vi.fn();
    render(<Host secondary={{ text: 'Maybe', onClick: onSecondary }} />);
    await user.click(screen.getByRole('button', { name: 'Opener' }));
    const dialog = await screen.findByRole('dialog');
    const names = Array.from(dialog.querySelectorAll('button'))
      .map((button) => button.textContent)
      .filter((text) => ['Cancel', 'Maybe', 'Do it'].includes(text ?? ''));
    expect(names).toEqual(['Cancel', 'Maybe', 'Do it']);
    await user.click(screen.getByRole('button', { name: 'Maybe' }));
    expect(onSecondary).toHaveBeenCalledTimes(1);
  });

  it('does not confirm from links or editable text in the body', () => {
    const submit = vi.fn();
    render(
      <ConfirmDialog
        title="Review"
        buttonText="Go"
        visible
        onSubmit={submit}
        dismissModal={vi.fn()}
      >
        <a href="#changes">Changes</a>
        <div role="textbox" contentEditable tabIndex={0} />
      </ConfirmDialog>
    );
    for (const role of ['link', 'textbox']) {
      const field = screen.getByRole(role);
      field.focus();
      expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(true);
    }
    expect(submit).not.toHaveBeenCalled();
  });

  it('ignores repeated and composing Enter, but accepts one deliberate confirmation', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Host onSubmit={onSubmit} />);
    await user.click(screen.getByRole('button', { name: 'Opener' }));
    const confirm = screen.getByRole('button', { name: 'Do it' });
    expect(
      fireEvent.keyDown(confirm, { key: 'Enter', isComposing: true })
    ).toBe(false);
    expect(fireEvent.keyDown(confirm, { key: 'Enter', repeat: true })).toBe(
      false
    );
    expect(onSubmit).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('keeps focus in a busy dialog without dismissing it on Escape', async () => {
    const user = userEvent.setup();
    render(<Host cancelDisabled submitDisabled />);
    await user.click(screen.getByRole('button', { name: 'Opener' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAccessibleDescription('Body');
    expect(dialog).toHaveFocus();
    expect(dialog).toHaveAttribute('aria-busy', 'true');
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeVisible();
  });

  it('preserves custom scrolling layouts without describing the full editor', async () => {
    const user = userEvent.setup();
    render(
      <Host
        contentClassName="max-h-[80dvh] overflow-hidden"
        bodyClassName="min-h-0 overflow-hidden p-0"
        footerClassName="p-3"
      />
    );
    await user.click(screen.getByRole('button', { name: 'Opener' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveClass('max-h-[80dvh]', 'overflow-hidden');
    expect(dialog).not.toHaveClass('overflow-y-auto');
    expect(dialog).toHaveAccessibleDescription('Confirm the requested action.');
    expect(screen.getByText('Body')).toHaveClass('overflow-hidden', 'p-0');
  });

  it('has a ghost Cancel and a py-4 body', async () => {
    const user = userEvent.setup();
    render(<Host />);
    await user.click(screen.getByRole('button', { name: 'Opener' }));
    await screen.findByRole('dialog');
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveClass(
      'bg-transparent'
    );
    expect(screen.getByText('Body')).toHaveClass('py-4');
  });

  // A menu item acts on the keydown of Enter: the dialog that it opens must
  // not take that same key as the confirmation.
  it('does not confirm with the Enter that chose it in a menu', async () => {
    const onSubmit = vi.fn();
    function MenuHost() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <DropdownMenu defaultOpen>
            <DropdownMenuTrigger>More</DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => setOpen(true)}>
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <ConfirmDialog
            title="Sure?"
            buttonText="Do it"
            onSubmit={onSubmit}
            visible={open}
            dismissModal={() => setOpen(false)}
          >
            Body
          </ConfirmDialog>
        </>
      );
    }
    render(<MenuHost />);

    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Delete' }), {
      key: 'Enter',
    });

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
