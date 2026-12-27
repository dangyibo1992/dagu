// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeStatus, Stream } from '@/api/v1/schema';
import { UserPreferencesProvider } from '@/contexts/UserPreference';
import StepLog from '../StepLog';
import { indexStepLogSignals } from '../stepLogSignals';

type Log = { content: string; lineCount: number; totalLines: number };

// A response keeps its identity across renders, as SWR's does. A stream with
// no entry is still loading: no data, no error.
const api = vi.hoisted(() => ({
  logs: {} as Record<string, unknown>,
  errors: {} as Record<string, Error>,
  streams: [] as string[],
}));

vi.mock('@/contexts/ConfigContext', () => ({
  useConfig: () => ({ apiURL: '/api/v1' }),
}));
vi.mock('@/contexts/RemoteNodeContext', () => ({
  useRemoteNode: () => 'local',
}));
vi.mock('@/hooks/useStepLogSSE', () => ({
  useStepLogSSE: () => ({
    data: null,
    isConnected: false,
    isConnecting: false,
    shouldUseFallback: true,
    error: null,
  }),
}));
vi.mock('@/hooks/api', () => ({
  useQuery: (
    _path: string,
    init: { params: { query: { stream: string } } } | null
  ) => {
    if (!init) {
      return { data: undefined, isLoading: false, mutate: vi.fn() };
    }
    const { stream } = init.params.query;
    api.streams.push(stream);
    const data = api.logs[stream];
    const error = api.errors[stream];
    return {
      data,
      error,
      isLoading: data === undefined && !error,
      mutate: () => Promise.resolve(undefined),
    };
  },
}));

function log(prefix: string): Log {
  return {
    content: `${prefix} line 1\n${prefix} line 2\n`,
    lineCount: 2,
    totalLines: 2,
  };
}

const props = {
  dagName: 'example',
  dagRunId: 'run-1',
  stepName: 'build',
  status: NodeStatus.Success,
};

function renderLog(extra: Partial<React.ComponentProps<typeof StepLog>> = {}) {
  return render(<StepLog {...props} {...extra} />, {
    wrapper: UserPreferencesProvider,
  });
}

const switchTo = (stream: 'stdout' | 'stderr') =>
  fireEvent.click(screen.getByRole('button', { name: stream }));

beforeEach(() => {
  api.logs = { stdout: log('out'), stderr: log('err') };
  api.errors = {};
  api.streams = [];
});

// The viewer must not flash when the reader switches streams: the previous
// content and the toolbar stay in the document while the other stream loads.
describe('StepLog stream switch', () => {
  it('keeps the previous stream shown while the new one is pending', () => {
    delete api.logs.stderr;
    renderLog();
    expect(screen.getByText('out line 1')).toBeInTheDocument();
    const region = screen.getByRole('region', { name: 'Step output' });

    switchTo('stderr');

    expect(api.streams[api.streams.length - 1]).toBe('stderr');
    expect(screen.getByRole('region', { name: 'Step output' })).toBe(region);
    expect(screen.getByText('out line 1')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Stream' })).toBeVisible();
    expect(screen.queryByText('No output recorded.')).toBeNull();
  });

  it('swaps in the new stream when it arrives, in the same viewer', () => {
    delete api.logs.stderr;
    const view = renderLog();
    const region = screen.getByRole('region', { name: 'Step output' });
    switchTo('stderr');

    api.logs.stderr = log('err');
    view.rerender(<StepLog {...props} />);

    expect(screen.getByText('err line 1')).toBeInTheDocument();
    expect(screen.queryByText('out line 1')).toBeNull();
    expect(screen.getByRole('region', { name: 'Step output' })).toBe(region);
  });

  it('keeps the previous stream when the caller owns the stream', () => {
    delete api.logs.stderr;
    const view = renderLog({
      stream: Stream.stdout,
      followTail: true,
    });
    expect(screen.getByText('out line 1')).toBeInTheDocument();

    view.rerender(
      <StepLog {...props} stream={Stream.stderr} followTail={true} />
    );

    expect(screen.getByText('out line 1')).toBeInTheDocument();
  });

  it('shows no content of the previous stream once the new one fails', () => {
    delete api.logs.stderr;
    const view = renderLog();
    switchTo('stderr');

    api.errors.stderr = new Error('log file not found');
    view.rerender(<StepLog {...props} />);

    expect(screen.queryByText('out line 1')).toBeNull();
    expect(screen.getByText('No output recorded.')).toBeInTheDocument();
  });

  // A pause while the new stream loads freezes the new stream once it comes,
  // never the content of the previous one that stands in for it.
  it('shows the new stream after a pause while it loads', () => {
    delete api.logs.stderr;
    const view = renderLog();
    switchTo('stderr');
    fireEvent.focus(screen.getByPlaceholderText('Search in loaded lines...'));

    api.logs.stderr = log('err');
    view.rerender(<StepLog {...props} />);
    expect(screen.getByText('err line 1')).toBeInTheDocument();
    expect(screen.queryByText('out line 1')).toBeNull();

    api.logs.stderr = log('later');
    view.rerender(<StepLog {...props} />);
    expect(screen.getByText('err line 1')).toBeInTheDocument();
  });

  it('ends the search of the previous stream', () => {
    renderLog();
    const search = screen.getByPlaceholderText('Search in loaded lines...');
    fireEvent.change(search, { target: { value: 'line 2' } });
    expect(screen.getByText('1/1')).toBeInTheDocument();

    switchTo('stderr');

    expect(
      screen.getByPlaceholderText('Search in loaded lines...')
    ).toHaveValue('');
  });
});

describe('StepLog navigation', () => {
  it('recognizes localized level tags and skips non-errors and embedded identifiers', () => {
    const result = indexStepLogSignals([
      '错误：未找到',
      '【警告】重试',
      '[エラー] 入力',
      'severity=警告',
      'Fehler: Abbruch',
      'Warnung: Timeout',
      'Erreur : saisie',
      'Avertissement : arrêt',
      '2026-10-02 12:13:14 ERROR request',
      'no error found',
      '0 warnings',
      'error_count=0',
      'level=debug WARNING is a sample',
      'failed_check=0',
    ]);
    expect(result.counts).toEqual({ error: 5, warning: 4 });
  });

  it('navigates error and warning markers in the loaded tail without hiding context', () => {
    api.logs.stdout = {
      content: [
        'INFO preparing',
        '[ERROR] build timeout',
        '  at line 18',
        'level=warn retry',
        '\x1b[31mFATAL\x1b[0m deploy timeout',
        '{"level":"info","message":"no error found"}',
        '{"level":"warning","message":"failed earlier"}',
      ].join('\n'),
      lineCount: 7,
      totalLines: 1247,
      hasMore: true,
    };
    renderLog();
    const output = screen.getByRole('region', { name: 'Step output' });
    const current = () => output.querySelector('[aria-current="true"]');
    const errors = screen.getByRole('button', {
      name: 'Error markers in loaded lines (2/7)',
    });
    const warnings = screen.getByRole('button', {
      name: 'Warning markers in loaded lines (2/7)',
    });
    const search = screen.getByPlaceholderText('Search in loaded lines...');
    fireEvent.click(errors);
    expect(current()).toHaveTextContent('1242[ERROR] build timeout');
    expect(screen.getByText('at line 18')).toBeVisible();
    expect(screen.getByText('1/2')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Next match (Enter)' }));
    expect(current()).toHaveTextContent('FATAL');
    fireEvent.click(warnings);
    expect(current()).toHaveTextContent('level=warn retry');
    expect(errors).toHaveAttribute('aria-pressed', 'false');
    fireEvent.change(search, { target: { value: 'timeout' } });
    expect(screen.getByText('No matches')).toBeVisible();
    expect(current()).toBeNull();
    fireEvent.click(warnings);
    expect(search).toHaveValue('timeout');
    expect(screen.getByText('1/2')).toBeVisible();
    fireEvent.click(errors);
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(errors).toHaveAttribute('aria-pressed', 'false');
    expect(current()).toBeNull();
    expect(output.querySelectorAll('[data-line-number]')).toHaveLength(7);
  });

  it('pins the loaded markers until following resumes and resets on a stream switch', () => {
    api.logs.stdout = log('ERROR');
    const view = renderLog({ status: NodeStatus.Running });
    fireEvent.click(screen.getByTestId('step-log-error'));
    api.logs.stdout = log('WARN');
    view.rerender(<StepLog {...props} status={NodeStatus.Running} />);
    expect(screen.getByTestId('step-log-error')).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.queryByTestId('step-log-warning')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to live' }));
    expect(screen.queryByTestId('step-log-error')).toBeNull();
    fireEvent.click(screen.getByTestId('step-log-warning'));
    delete api.logs.stderr;
    switchTo('stderr');
    expect(screen.queryByTestId('step-log-signals')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Next match (Enter)' })
    ).toBeNull();
    api.logs.stderr = log('WARNING');
    view.rerender(<StepLog {...props} status={NodeStatus.Running} />);
    expect(screen.getByTestId('step-log-warning')).toHaveAttribute(
      'aria-pressed',
      'false'
    );
  });

  it('marks matches in reading order and keeps keyboard navigation inside search', () => {
    renderLog();
    const search = screen.getByRole('textbox', {
      name: 'Search in loaded lines...',
    });
    const current = () =>
      screen
        .getByRole('region', { name: 'Step output' })
        .querySelector('[aria-current="true"]');

    fireEvent.change(search, { target: { value: 'LINE' } });
    expect(current()).toHaveAttribute('data-log-index', '0');
    expect(screen.getByText('1/2')).toBeVisible();
    fireEvent.keyDown(search, { key: 'Enter', isComposing: true });
    expect(current()).toHaveAttribute('data-log-index', '0');
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(current()).toHaveAttribute('data-log-index', '1');
    expect(screen.getByText('2/2')).toBeVisible();
    fireEvent.keyDown(search, { key: 'Enter', shiftKey: true });
    expect(current()).toHaveAttribute('data-log-index', '0');
    fireEvent.click(screen.getByTestId('log-order'));
    expect(current()).toHaveAttribute('data-log-index', '1');
    fireEvent.click(screen.getByRole('button', { name: 'Next match (Enter)' }));
    expect(current()).toHaveAttribute('data-log-index', '0');
    expect(fireEvent.keyDown(search, { key: 'Escape' })).toBe(false);
    expect(search).toHaveValue('');
    expect(current()).toBeNull();
    expect(fireEvent.keyDown(search, { key: 'Escape' })).toBe(true);
  });

  it('returns a finished step to its latest lines without offering a live stream', () => {
    renderLog({ status: NodeStatus.Failed });
    fireEvent.focus(screen.getByPlaceholderText('Search in loaded lines...'));
    fireEvent.click(screen.getByRole('button', { name: 'Show latest lines' }));
    expect(screen.queryByRole('button', { name: 'Back to live' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'LIVE' })).toBeNull();
  });

  it('announces new output while paused even when the tail repeats', () => {
    const view = renderLog({ status: NodeStatus.Running });
    const live = screen.getByRole('button', { name: 'LIVE' });
    expect(live).toHaveAttribute('aria-pressed', 'true');
    fireEvent.focus(screen.getByPlaceholderText('Search in loaded lines...'));
    const resume = screen.getByRole('button', { name: 'Back to live' });
    expect(screen.queryByText('New output available')).toBeNull();
    api.logs.stdout = { ...log('out'), totalLines: 3, hasMore: true };
    view.rerender(<StepLog {...props} status={NodeStatus.Running} />);
    expect(screen.getByText('New output available')).toBeInTheDocument();
    fireEvent.click(resume);
    expect(screen.queryByText('New output available')).toBeNull();
    expect(screen.getByText('3')).toBeVisible();
    fireEvent.click(live);
    expect(live).toHaveAttribute('aria-pressed', 'false');
  });

  it('offers reload on a read error without retaining previous output', () => {
    delete api.logs.stderr;
    api.errors.stderr = new Error('read denied');
    renderLog();
    switchTo('stderr');
    expect(screen.getByRole('alert')).toHaveTextContent('read denied');
    expect(screen.getByTitle('Reload logs')).toBeVisible();
    expect(screen.queryByText('out line 1')).toBeNull();
  });
});
