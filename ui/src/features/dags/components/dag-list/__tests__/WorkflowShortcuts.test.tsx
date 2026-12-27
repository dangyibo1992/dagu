// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { components } from '@/api/v1/schema';
import {
  WorkflowFavorite,
  WorkflowShortcutMenu,
  WorkflowShortcutsProvider,
  useRecordWorkflowVisit,
} from '../WorkflowShortcuts';
import { MemoryRouter } from 'react-router-dom';

const example = {
  fileName: 'one.yaml',
  dag: { name: 'One' },
} as components['schemas']['DAGFile'];
function Visit() {
  const visit = useRecordWorkflowVisit();
  return <button onClick={() => visit?.(example.fileName)}>Visit</button>;
}

function view(key: string, hasAccess = true) {
  return (
    <MemoryRouter>
      <WorkflowShortcutsProvider
        key={key}
        storageKey={key}
        workflows={hasAccess ? [example] : []}
      >
        <WorkflowShortcutMenu />
        {hasAccess && <WorkflowFavorite dag={example} />}
        <Visit />
      </WorkflowShortcutsProvider>
    </MemoryRouter>
  );
}

afterEach(() => localStorage.clear());

it('restores personal favorites and recent visits only in their original scope', () => {
  const { rerender } = render(view('scope1'));
  fireEvent.click(screen.getByRole('button', { name: 'Add One to favorites' }));
  fireEvent.click(screen.getByText('Visit'));
  fireEvent.click(screen.getByText('Visit'));
  expect(JSON.parse(localStorage.getItem('scope1')!)).toEqual({
    favorites: ['one.yaml'],
    recent: ['one.yaml'],
  });
  rerender(view('scope2'));
  expect(
    screen.getByRole('button', { name: 'Add One to favorites' })
  ).toHaveAttribute('aria-pressed', 'false');
  rerender(view('scope1'));
  fireEvent.click(
    screen.getByRole('button', { name: 'Remove One from favorites' })
  );
  expect(JSON.parse(localStorage.getItem('scope1')!)).toEqual({
    favorites: [],
    recent: ['one.yaml'],
  });
});

it('never renders an entry from storage without a matching authorized row', async () => {
  localStorage.setItem(
    'scope',
    JSON.stringify({ favorites: ['secret.yaml'], recent: ['secret.yaml'] })
  );
  render(view('scope', false));
  fireEvent.keyDown(
    screen.getByRole('button', { name: 'Favorites and recently opened' }),
    { key: 'Enter' }
  );
  expect(await screen.findByRole('menu')).not.toHaveTextContent('secret');
  expect(screen.queryByRole('menuitem')).toBeNull();
});
