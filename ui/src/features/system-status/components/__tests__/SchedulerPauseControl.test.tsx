// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@/test/userEvent';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserPreferencesProvider } from '@/contexts/UserPreference';
import { I18nProvider } from '@/i18n/I18nProvider';
import { useIsAdmin } from '@/contexts/AuthContext';
import { useSchedulerPause } from '@/hooks/useSchedulerPause';
import SchedulerPauseControl from '../SchedulerPauseControl';

vi.mock('@/hooks/useSchedulerPause', () => ({
  useSchedulerPause: vi.fn(),
}));

vi.mock('@/contexts/AuthContext', () => ({
  useIsAdmin: vi.fn(),
}));

const showError = vi.fn();
vi.mock('@/components/ui/error-modal', () => ({
  useErrorModal: () => ({ showError }),
}));

const useSchedulerPauseMock = vi.mocked(useSchedulerPause);
const useIsAdminMock = vi.mocked(useIsAdmin);

function pauseState(paused: boolean, setPaused = vi.fn()) {
  return {
    paused,
    pausedBy: undefined,
    pausedAt: undefined,
    reason: undefined,
    error: undefined,
    isLoading: false,
    mutate: vi.fn(),
    setPaused,
  } as never;
}

function Control() {
  return (
    <UserPreferencesProvider>
      <I18nProvider>
        <SchedulerPauseControl />
      </I18nProvider>
    </UserPreferencesProvider>
  );
}

function renderControl() {
  return render(<Control />);
}

describe('SchedulerPauseControl', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useIsAdminMock.mockReturnValue(true);
  });

  it('is hidden from non-admins', () => {
    useIsAdminMock.mockReturnValue(false);
    useSchedulerPauseMock.mockReturnValue(pauseState(false));

    const { container } = renderControl();

    expect(container).toBeEmptyDOMElement();
  });

  // Pausing drops queued scheduled runs and discards catch-up windows, so the
  // confirmation has to say so before the operator commits.
  it('warns about dropped runs before pausing', async () => {
    const setPaused = vi.fn().mockResolvedValue(undefined);
    useSchedulerPauseMock.mockReturnValue(pauseState(false, setPaused));

    renderControl();
    await userEvent.click(screen.getByRole('button', { name: /pause/i }));

    expect(
      screen.getByText(/Queued scheduled runs are dropped/i)
    ).toBeInTheDocument();
    expect(setPaused).not.toHaveBeenCalled();
  });

  it('requires a new confirmation if another administrator pauses first', async () => {
    const setPaused = vi.fn();
    useSchedulerPauseMock.mockReturnValue(pauseState(false, setPaused));
    const { rerender } = renderControl();
    await userEvent.click(screen.getByRole('button', { name: /pause/i }));
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    useSchedulerPauseMock.mockReturnValue(pauseState(true, setPaused));
    rerender(<Control />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('scheduler-toggle')).toHaveTextContent(
      'Resume scheduling'
    );
    expect(setPaused).not.toHaveBeenCalled();
  });

  it('disables scheduling actions while the state is unavailable', () => {
    useSchedulerPauseMock.mockReturnValue({
      paused: false,
      isLoading: true,
    } as ReturnType<typeof useSchedulerPause>);
    renderControl();
    expect(screen.getByTestId('scheduler-toggle')).toBeDisabled();
  });

  it('resumes when already paused', async () => {
    const setPaused = vi.fn().mockResolvedValue(undefined);
    useSchedulerPauseMock.mockReturnValue(pauseState(true, setPaused));

    renderControl();
    await userEvent.click(screen.getByRole('button', { name: /resume/i }));
    const resumeButtons = screen.getAllByRole('button', { name: /^resume$/i });
    await userEvent.click(resumeButtons[resumeButtons.length - 1]!);

    await waitFor(() => expect(setPaused).toHaveBeenCalledWith(false));
  });
});
