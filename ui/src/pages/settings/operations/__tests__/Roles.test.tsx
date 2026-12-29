// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { chooseOption } from '@/test/chooseOption';
import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Roles, validateRoles } from '../Roles';
import { RoleGrants, validateGrants } from '../RoleGrants';

const custom = [
  { id: 'custom-1', name: 'Reader', permissions: ['view'] },
  { id: 'custom-2', name: 'Ops', permissions: ['execute'] },
];
const value = JSON.stringify(custom);
const used = new Set(['custom-1']);
const grants = JSON.stringify([
  { kind: 'group', name: 'Support', role: 'custom-1' },
  { kind: 'user', name: 'Jane', role: 'operator' },
]);

describe('Custom roles', () => {
  it('checks built-in names, byte limits and duplicate names like the server', () => {
    expect(validateRoles(value)).toBeNull();
    expect(validateRoles('[]')).toBeNull();
    for (const name of [' Viewer ', 'reader ', '云'.repeat(43)]) {
      expect(
        validateRoles(JSON.stringify([custom[0], { ...custom[1], name }]))
      ).toBeTruthy();
    }
  });

  it('retains hidden rows and avoids implicit form submission while searching', async () => {
    const user = userEvent.setup();
    const submit = vi.fn();
    const onChange = vi.fn();
    render(
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Roles value={value} used={used} onChange={onChange} />
      </form>
    );
    expect(
      screen.getAllByRole('button', { name: 'Remove role' })[0]
    ).toBeDisabled();
    const scope = screen.getByRole('combobox', {
      name: 'Filter by assignment',
    });
    await chooseOption(scope, 'Assigned (1)');
    expect(screen.queryByDisplayValue('Ops')).toBeNull();
    expect(screen.getByDisplayValue('Reader')).toBeVisible();
    await chooseOption(scope, 'All (2)');
    await user.type(screen.getByRole('searchbox'), 'ops{Enter}');
    expect(submit).not.toHaveBeenCalled();
    expect(screen.queryByDisplayValue('Reader')).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: 'Delete DAGs' }));
    expect(JSON.parse(onChange.mock.calls[0]![0])).toEqual([
      custom[0],
      { ...custom[1], permissions: ['execute', 'delete'] },
    ]);
  });

  it('confirms the selected unassigned role and invalidates a stale removal', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(
      <Roles value={value} used={used} onChange={onChange} />
    );
    const remove = () =>
      user.click(screen.getAllByRole('button', { name: 'Remove role' })[1]!);
    await remove();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Ops');
    await user.keyboard('{Enter}');
    expect(onChange).not.toHaveBeenCalled();
    await remove();
    rerender(
      <Roles value={value} used={new Set(['custom-2'])} onChange={onChange} />
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('makes newly added roles visible when filtering', async () => {
    const user = userEvent.setup();
    function Draft() {
      const [draft, setDraft] = useState(value);
      return <Roles value={draft} used={used} onChange={setDraft} />;
    }
    render(<Draft />);
    await user.type(screen.getByRole('searchbox'), 'not found');
    await user.click(screen.getByRole('button', { name: 'Create role' }));
    expect(screen.getByRole('textbox', { name: 'Role name 3' })).toHaveFocus();
  });
});

describe('Role assignments', () => {
  it('keeps exact subject and group semantics and rejects invalid types', () => {
    expect(validateGrants(grants)).toBeNull();
    expect(
      validateGrants('[{"kind":"other","name":"Jane","role":"operator"}]')
    ).toBeTruthy();
    expect(
      validateGrants('[{"kind":"user","name":" Jane","role":"admin"}]')
    ).toBeTruthy();
  });

  it('can pick a custom role and clear it without changing the principal', async () => {
    const onChange = vi.fn();
    render(
      <RoleGrants
        value={grants}
        custom={custom}
        disabled={false}
        onChange={onChange}
      />
    );
    const role = screen.getByRole('combobox', { name: 'Role 2' });
    await chooseOption(role, 'Ops');
    expect(JSON.parse(onChange.mock.calls[0]![0])[1]).toEqual({
      kind: 'user',
      name: 'Jane',
      role: 'custom-2',
    });
    await chooseOption(role, 'Select role');
    expect(JSON.parse(onChange.mock.calls[1]![0])[1]).toEqual({
      kind: 'user',
      name: 'Jane',
      role: '',
    });
  });

  it('clears privileges when the principal type changes and shows the role scope', async () => {
    const onChange = vi.fn();
    render(
      <RoleGrants
        value={grants}
        custom={custom}
        disabled={false}
        onChange={onChange}
      />
    );
    expect(screen.getByText('View DAGs and history')).toBeVisible();
    await chooseOption(screen.getByLabelText('Principal type 1'), 'User');
    expect(JSON.parse(onChange.mock.calls[0]![0])[0]).toEqual({
      kind: 'user',
      name: '',
      role: '',
    });
  });

  it('only removes the reviewed rule, without changing other assignments', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <RoleGrants
        value={grants}
        custom={custom}
        disabled={false}
        onChange={onChange}
      />
    );
    await user.click(screen.getByLabelText('Remove rule 2'));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Jane');
    expect(onChange).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(JSON.parse(onChange.mock.calls[0]![0])).toEqual([
      JSON.parse(grants)[0],
    ]);
  });
});
