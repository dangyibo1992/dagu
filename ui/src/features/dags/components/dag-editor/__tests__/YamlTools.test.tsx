// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { copyText } from '@/lib/clipboard';
import { formatAbsoluteTime } from '@/lib/dagRunTiming';
import userEvent from '@/test/userEvent';
import { DraftRecoveryCard } from '../DraftRecoveryCard';
import { YamlTools } from '../YamlTools';

vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn() }));

describe('YamlTools', () => {
  it('copies the runnable parallel example or just the helper without editing the file', async () => {
    const user = userEvent.setup();
    const edit = vi.fn();
    const submit = vi.fn();
    vi.mocked(copyText).mockResolvedValue(true);
    render(
      <form onSubmit={submit}>
        <YamlTools fixCount={0} canFormat onFixAll={edit} onFormat={edit} />
      </form>
    );
    const trigger = screen.getByRole('button', {
      name: 'Step progress example',
    });
    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: 'Copy full YAML' }));
    const example = readFileSync(
      resolve(
        __dirname,
        '../../../../../../../examples/step-progress/parallel.yaml'
      ),
      'utf8'
    ).replace(/\r\n/g, '\n');
    expect(copyText).toHaveBeenLastCalledWith(example);
    expect(screen.getByRole('button', { name: 'Copied' })).toBeVisible();
    await user.click(
      screen.getByRole('button', { name: 'Copy Python helper' })
    );
    const helper = vi.mocked(copyText).mock.calls.slice(-1)[0]?.[0];
    expect(helper).toContain('def phase(name, total):');
    expect(helper).toContain('file=sys.stderr, flush=True');
    expect(helper).not.toContain('ThreadPoolExecutor');
    expect(helper).not.toContain('steps:');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(edit).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it('shows the complete YAML for manual copying if clipboard access fails', async () => {
    const user = userEvent.setup();
    vi.mocked(copyText).mockResolvedValue(false);
    render(
      <YamlTools
        scope="step"
        fixCount={0}
        canFormat
        onFixAll={vi.fn()}
        onFormat={vi.fn()}
      />
    );
    await user.click(
      screen.getByRole('button', { name: 'Step progress example' })
    );
    await user.click(screen.getByRole('button', { name: 'Copy full YAML' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Copy failed');
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelector('details')).toHaveAttribute('open');
    expect(dialog.querySelector('details pre')?.textContent).toBe(
      vi.mocked(copyText).mock.calls.slice(-1)[0]?.[0]
    );
  });

  it('applies the quick fixes when some exist', () => {
    const onFixAll = vi.fn();
    render(
      <YamlTools
        fixCount={2}
        canFormat
        onFixAll={onFixAll}
        onFormat={vi.fn()}
      />
    );
    const wand = screen.getByRole('button', { name: 'Apply all quick fixes' });
    expect(wand).toBeEnabled();
    expect(wand).toHaveAttribute('title', 'Apply all quick fixes');
    fireEvent.click(wand);
    expect(onFixAll).toHaveBeenCalledOnce();
  });

  it('turns the wand off, with a title, when no fix exists', () => {
    render(
      <YamlTools fixCount={0} canFormat onFixAll={vi.fn()} onFormat={vi.fn()} />
    );
    const wand = screen.getByRole('button', { name: 'Apply all quick fixes' });
    expect(wand).toBeDisabled();
    expect(wand).toHaveAttribute('title', 'No quick fix to apply');
  });

  it('formats on request, and not a text that does not parse', () => {
    const onFormat = vi.fn();
    const { rerender } = render(
      <YamlTools
        fixCount={0}
        canFormat
        onFixAll={vi.fn()}
        onFormat={onFormat}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Format YAML' }));
    expect(onFormat).toHaveBeenCalledOnce();

    rerender(
      <YamlTools
        fixCount={0}
        canFormat={false}
        onFixAll={vi.fn()}
        onFormat={onFormat}
      />
    );
    const format = screen.getByRole('button', { name: 'Format YAML' });
    expect(format).toBeDisabled();
    expect(format).toHaveAttribute(
      'title',
      expect.stringContaining('Fix the YAML syntax error')
    );
  });
});

describe('YamlTools of a step', () => {
  it('has the two buttons of the file, with the labels of the step', () => {
    const onFixAll = vi.fn();
    const onFormat = vi.fn();
    render(
      <YamlTools
        scope="step"
        fixCount={1}
        canFormat
        onFixAll={onFixAll}
        onFormat={onFormat}
      />
    );
    const wand = screen.getByRole('button', {
      name: 'Apply quick fixes to this step',
    });
    const format = screen.getByRole('button', { name: 'Format this step' });
    expect(wand).toBeEnabled();
    // Same size as the buttons of the whole file.
    expect(wand.className).toContain('h-7 w-7');
    expect(format.className).toContain('h-7 w-7');
    fireEvent.click(wand);
    fireEvent.click(format);
    expect(onFixAll).toHaveBeenCalledOnce();
    expect(onFormat).toHaveBeenCalledOnce();
  });

  it('keeps both buttons, off, with the reason, when there is nothing to do', () => {
    render(
      <YamlTools
        scope="step"
        fixCount={0}
        canFormat={false}
        formatOffReason="Select a step first"
        onFixAll={vi.fn()}
        onFormat={vi.fn()}
      />
    );
    const wand = screen.getByRole('button', {
      name: 'Apply quick fixes to this step',
    });
    expect(wand).toBeDisabled();
    expect(wand).toHaveAttribute('title', 'No quick fix');
    const format = screen.getByRole('button', { name: 'Format this step' });
    expect(format).toBeDisabled();
    expect(format).toHaveAttribute('title', 'Select a step first');
  });
});

describe('DraftRecoveryCard', () => {
  it('offers the draft with Restore and Discard', () => {
    const onRestore = vi.fn();
    const onDiscard = vi.fn();
    render(
      <DraftRecoveryCard
        savedAt={Date.UTC(2026, 0, 2)}
        onRestore={onRestore}
        onDiscard={onDiscard}
      />
    );
    const card = screen.getByRole('status', { name: 'Unsaved draft' });
    expect(card).toHaveTextContent('Restore unsaved draft from');
    expect(card).toHaveTextContent(
      `from ${formatAbsoluteTime(Date.UTC(2026, 0, 2))}?`
    );
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onRestore).toHaveBeenCalledOnce();
    expect(onDiscard).toHaveBeenCalledOnce();
  });
});
