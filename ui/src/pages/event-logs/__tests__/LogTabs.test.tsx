// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { UserPreferencesProvider } from '@/contexts/UserPreference';
import { I18nProvider } from '@/i18n/I18nProvider';
import { LogTabs } from '../LogTabs';

const access = vi.hoisted(() => ({ events: true, audit: true }));
vi.mock('@/contexts/AuthContext', () => ({
  useCanViewAuditLogs: () => access.audit,
  useCanViewEventLogs: () => access.events,
}));

function showTabs(events: boolean, audit: boolean) {
  access.events = events;
  access.audit = audit;
  render(
    <UserPreferencesProvider>
      <I18nProvider>
        <MemoryRouter initialEntries={['/audit-logs']}>
          <LogTabs>
            <p>Audit page</p>
          </LogTabs>
        </MemoryRouter>
      </I18nProvider>
    </UserPreferencesProvider>
  );
}

describe('LogTabs', () => {
  it('links accessible logs and marks the open one', () => {
    showTabs(true, true);
    const tabs = within(screen.getByRole('navigation', { name: 'Logs' }));
    expect(tabs.getByRole('link', { name: 'Events' })).toHaveAttribute(
      'href',
      '/event-logs'
    );
    expect(tabs.getByRole('link', { name: 'Events' })).not.toHaveAttribute(
      'aria-current'
    );
    expect(tabs.getByRole('link', { name: 'Audit Logs' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(tabs.getByRole('link', { name: 'Action history' })).toHaveAttribute(
      'href',
      '/event-logs?view=actions'
    );
    expect(screen.getByText('Audit page')).toBeVisible();
  });
  it('only shows audit when the project manager lacks system event access', () => {
    showTabs(false, true);
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Audit Logs' })).toHaveAttribute(
      'href',
      '/audit-logs'
    );
  });
  it('omits the audit link without access', () => {
    showTabs(true, false);
    expect(screen.queryByRole('link', { name: /Audit Logs/ })).toBeNull();
  });
});
