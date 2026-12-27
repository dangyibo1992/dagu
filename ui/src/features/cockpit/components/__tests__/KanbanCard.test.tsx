// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Status, StatusLabel, TriggerType } from '@/api/v1/schema';
import { loadStaticMessages, translateStatic } from '@/i18n/translateStatic';
import { KanbanCard } from '../KanbanCard';

vi.mock('framer-motion', () => ({
  motion: {
    div: ({
      children,
      ...props
    }: React.ComponentProps<'div'> & Record<string, unknown>) => {
      const divProps = { ...props };
      delete divProps.layoutId;
      delete divProps.layout;
      delete divProps.initial;
      delete divProps.animate;
      delete divProps.exit;
      delete divProps.transition;
      return <div {...divProps}>{children}</div>;
    },
  },
}));

describe('KanbanCard', () => {
  it.each(['en', 'zh-CN', 'ja', 'de', 'fr'] as const)(
    'translates the board controls in %s',
    async (locale) => {
      await loadStaticMessages(locale);
      const artifactLabel = translateStatic(
        locale,
        'View artifacts for {name}',
        { name: 'demo' }
      );
      const count = translateStatic(locale, 'Runs loaded: {count}', {
        count: 8,
      });
      expect(artifactLabel).toContain('demo');
      expect(count).toContain('8');
      if (locale !== 'en') {
        expect(artifactLabel).not.toContain('View artifacts');
        expect(count).not.toContain('Runs loaded');
        expect(translateStatic(locale, 'Hide empty columns')).not.toBe(
          'Hide empty columns'
        );
      }
    }
  );

  it('shows the auto retry label when a retry policy exists', () => {
    render(
      <KanbanCard
        run={{
          dagRunId: 'run-1',
          name: 'retry-dag',
          status: Status.Failed,
          statusLabel: StatusLabel.failed,
          artifactsAvailable: false,
          autoRetryCount: 1,
          autoRetryLimit: 3,
          triggerType: TriggerType.manual,
          queuedAt: '',
          scheduleTime: '',
          startedAt: '2026-03-16T00:00:00Z',
          finishedAt: '2026-03-16T00:01:00Z',
        }}
        onClick={() => {}}
      />
    );

    expect(screen.getByText('run-1')).toBeVisible();
    expect(screen.getByText('1m 0s')).toBeVisible();
    expect(screen.getByText('1/3 auto retries')).toBeInTheDocument();
  });

  it('shows the exhausted label once the retry limit is reached', () => {
    render(
      <KanbanCard
        run={{
          dagRunId: 'run-2',
          name: 'retry-dag',
          status: Status.Failed,
          statusLabel: StatusLabel.failed,
          artifactsAvailable: false,
          autoRetryCount: 3,
          autoRetryLimit: 3,
          triggerType: TriggerType.manual,
          queuedAt: '',
          scheduleTime: '',
          startedAt: '2026-03-16T00:00:00Z',
          finishedAt: '2026-03-16T00:01:00Z',
        }}
        onClick={() => {}}
      />
    );

    expect(screen.getByText('auto retries exhausted')).toBeInTheDocument();
  });

  it('opens artifacts without opening the run details', () => {
    const handleClick = vi.fn();
    const handleArtifactsClick = vi.fn();

    render(
      <KanbanCard
        run={{
          dagRunId: 'run-3',
          name: 'artifact-dag',
          status: Status.Success,
          statusLabel: StatusLabel.succeeded,
          artifactsAvailable: true,
          autoRetryCount: 0,
          triggerType: TriggerType.manual,
          queuedAt: '',
          scheduleTime: '',
          startedAt: '2026-03-16T00:00:00Z',
          finishedAt: '2026-03-16T00:01:00Z',
        }}
        onClick={handleClick}
        onArtifactsClick={handleArtifactsClick}
      />
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'View artifacts for artifact-dag' })
    );

    expect(handleArtifactsClick).toHaveBeenCalledTimes(1);
    expect(handleClick).not.toHaveBeenCalled();
  });
});
