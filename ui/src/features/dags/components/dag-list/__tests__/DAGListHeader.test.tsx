// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen } from '@testing-library/react';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import DAGListHeader from '../DAGListHeader';

vi.mock('../../common', () => ({
  CreateDAGButton: () => null,
}));

describe('DAGListHeader', () => {
  it('keeps the accessible result count next to the heading, including zero', () => {
    const { rerender } = render(<DAGListHeader resultCount={0} />);
    expect(screen.getByRole('status')).toHaveTextContent('0 workflows');
    rerender(<DAGListHeader resultCount={1} />);
    expect(screen.getByRole('status')).toHaveTextContent('1 workflow');
    rerender(<DAGListHeader />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('labels the definitions list as Workflows', () => {
    render(
      <MemoryRouter>
        <DAGListHeader />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: /^workflows$/i })).toBeVisible();
    expect(
      screen.queryByRole('heading', { name: /dag definitions/i })
    ).toBeNull();
  });
});
