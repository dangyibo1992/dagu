// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ProjectState, UserRole } from '@/api/v1/schema';
import { ProjectAccessEditor } from '../ProjectAccessEditor';

const projects = ['ops-us', 'ops-gb', 'audit', 'billing', 'sales', 'web'].map(
  (name) => ({
    name,
    displayName: name.startsWith('ops-') ? 'Ops' : name,
    state: ProjectState.active,
    role: UserRole.admin,
    createdAt: '2026-01-01T00:00:00Z',
  })
);

const value = {
  role: null,
  grants: [{ project: 'unlisted', role: UserRole.operator }],
};

describe('ProjectAccessEditor', () => {
  it('filters by name while preserving hidden grants and distinguishing identical display names', () => {
    const onChange = vi.fn();
    const submit = vi.fn();
    render(
      <form onSubmit={submit}>
        <ProjectAccessEditor
          value={value}
          onChange={onChange}
          projects={projects}
        />
      </form>
    );
    expect(screen.getByRole('checkbox', { name: 'unlisted' })).toBeChecked();
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'OPS-US' } });
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false);
    expect(submit).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ops (ops-us)' }));
    expect(onChange).toHaveBeenCalledWith({
      role: null,
      grants: [{ project: 'ops-us', role: UserRole.viewer }, ...value.grants],
    });
    fireEvent.change(input, { target: { value: 'zzzzz' } });
    expect(screen.getByText('No projects match this search.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('checkbox', { name: 'unlisted' })).toBeChecked();
    expect(
      screen.getByRole('checkbox', { name: 'Ops (ops-gb)' })
    ).not.toBeChecked();
    expect(input).toHaveFocus();
  });

  it('keeps assigned roles read-only when grant editing is disabled', () => {
    render(
      <ProjectAccessEditor
        value={value}
        onChange={vi.fn()}
        projects={projects}
        grantsDisabled
      />
    );
    expect(screen.getByRole('checkbox', { name: 'unlisted' })).toBeDisabled();
    expect(
      screen.getByRole('combobox', { name: 'unlisted Project roles' })
    ).toBeDisabled();
    expect(
      screen.getByRole('combobox', { name: 'audit Project roles' })
    ).toHaveTextContent('No project role');
  });
});
