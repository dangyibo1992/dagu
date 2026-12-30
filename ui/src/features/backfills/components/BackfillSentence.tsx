// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { StatusDot } from '@/components/ui/status-dot';
import { Link } from 'react-router-dom';
import { BackfillStatus } from '@/api/v1/schema';
import { useI18n } from '@/i18n/I18nProvider';
import { formatRoughDurationMs } from '@/lib/formatDuration';
import { runPath } from '../lib/backfillLinks';
import {
  type Backfill,
  BACKFILL_STATUS_LOOK,
  summarizeBackfill,
} from '../lib/backfillState';

/**
 * Where a backfill stands in one sentence, with about how long a running
 * one has left, and why an open one makes no progress when something holds
 * it, linked to the run that blocks it.
 */
export function BackfillSentence({
  backfill,
  remoteNode,
}: {
  backfill: Backfill;
  /** The node of the backfill, which its links keep. */
  remoteNode: string;
}) {
  const { ts } = useI18n();
  const summary = summarizeBackfill(backfill);
  const why =
    backfill.status === BackfillStatus.waiting_for_scheduler
      ? ts('No scheduler is running, so the backfill queues no run.')
      : backfill.waiting;
  return (
    <div className="flex flex-col gap-0.5">
      <p className="flex items-center gap-2 text-sm font-medium">
        <StatusDot
          kind="run"
          status={BACKFILL_STATUS_LOOK[backfill.status].status}
          decorative
          className="size-4"
        />
        {ts(summary.message, summary.values)}
        {backfill.status === BackfillStatus.running &&
          !!backfill.secondsLeft && (
            <span className="font-normal text-muted-foreground">
              {ts('about {left} left', {
                left: formatRoughDurationMs(backfill.secondsLeft * 1000),
              })}
            </span>
          )}
      </p>
      {why && (
        <p className="pl-6 text-xs text-muted-foreground">
          {backfill.waitingRunId ? (
            <Link
              to={runPath(backfill.dag, backfill.waitingRunId, remoteNode)}
              className="underline-offset-2 hover:underline"
            >
              {why}
            </Link>
          ) : (
            why
          )}
        </p>
      )}
    </div>
  );
}
