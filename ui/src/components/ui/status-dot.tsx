// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { HeartPulse, Loader2 } from 'lucide-react';
import { runGlyph, stepGlyph } from '@/lib/statusGlyph';
import type { ReactElement } from 'react';
import { NodeStatus, Status } from '@/api/v1/schema';
import { useI18n } from '@/i18n/I18nProvider';
import { HATCH_PATTERN } from '@/lib/hatchPattern';
import { nodeStatusText, runStatusText } from '@/lib/status-utils';
import { statusTone, statusMarkText, toneClasses } from '@/lib/statusPalette';
import { cn } from '@/lib/utils';
import { Spinner } from './spinner';

interface StatusDotCommon {
  /**
   * With kind 'run': the run runs for ever and has no failed step
   * (runDisplayStatus). The heartbeat icon uses the success token,
   * and its name is "Healthy". `status` stays the API status.
   */
  healthy?: boolean;
  /** Accessible name. The default is the translated text of the status. */
  label?: string;
  /**
   * With kind 'step': the run did not execute the step but reused its outputs
   * from a source run, where the step succeeded ('success', green) or did not
   * ('failed', red). The mark has a hatch in place of the
   * solid fill, and its name says "Reused, succeeded" or "Reused, failed".
   * `status` stays the status of the node.
   */
  reused?: 'success' | 'failed';
  /** With `reused`: the short id of the source run, for the tooltip. */
  reusedFrom?: string;
  /** Hides the mark from assistive technology, when text next to it names the status. */
  decorative?: boolean;
  /** Only for tight history grids where each mark is a data point. */
  compact?: boolean;
  /** Disable the native tooltip if a parent already provides one. */
  showTitle?: boolean;
  className?: string;
}

type StatusValue =
  | { kind: 'run'; status: Status }
  | { kind: 'step'; status: NodeStatus };

export type StatusDotProps = StatusDotCommon & StatusValue;

/** Compact history marks have no spinner, so only those pulse while running. */
function pulses(props: StatusDotProps): boolean {
  return (
    (props.status === Status.Running && !!props.compact) ||
    props.status === NodeStatus.Retrying ||
    props.status === Status.Waiting
  );
}

/** The decorative icon used inside a labelled status, badge or canvas node. */
export function StatusGlyph(
  props: StatusValue & { healthy?: boolean; className?: string }
) {
  const Icon =
    props.kind === 'step'
      ? stepGlyph(props.status)
      : props.healthy
        ? HeartPulse
        : runGlyph(props.status);
  const className = cn('shrink-0 motion-reduce:animate-none', props.className);
  if (Icon === Loader2) return <Spinner className={className} />;
  return <Icon aria-hidden="true" className={className} strokeWidth={2.5} />;
}

/** Named status glyph, with compact data marks for grids and reused outputs. */
export function StatusDot(props: StatusDotProps): ReactElement {
  const {
    status,
    kind,
    label,
    healthy = false,
    decorative = false,
    reused,
    reusedFrom,
    className,
  } = props;
  const { ts } = useI18n();
  const isHealthy = healthy && kind === 'run';
  const reuse = kind === 'step' ? reused : undefined;
  const compact = props.compact || !!reuse;
  const tone = reuse
    ? reuse === 'success'
      ? 'success'
      : 'error'
    : isHealthy
      ? 'success'
      : statusTone(status);
  const text =
    label ??
    ts(
      reuse
        ? reuse === 'success'
          ? 'Reused, succeeded'
          : 'Reused, failed'
        : isHealthy
          ? 'Healthy'
          : kind === 'run'
            ? runStatusText(status as Status)
            : nodeStatusText(status as NodeStatus)
    );
  return (
    <span
      {...(decorative
        ? { 'aria-hidden': true }
        : {
            role: 'img',
            'aria-label': text,
            title:
              props.showTitle === false
                ? undefined
                : reuse && reusedFrom && label === undefined
                  ? ts(
                      reuse === 'success'
                        ? 'Reused from run {id}: succeeded'
                        : 'Reused from run {id}: failed',
                      { id: reusedFrom }
                    )
                  : text,
          })}
      data-testid="status-dot"
      data-status={status}
      data-reused={reuse}
      style={reuse ? { backgroundImage: HATCH_PATTERN } : undefined}
      className={cn(
        'inline-flex shrink-0 items-center justify-center',
        compact
          ? ['h-2 w-2 rounded-sm', toneClasses(tone).dot]
          : [
              'size-3.5',
              isHealthy ? toneClasses('success').text : statusMarkText(tone),
            ],
        !isHealthy && !reuse && pulses(props) && 'motion-safe:animate-pulse',
        className
      )}
    >
      {!compact && <StatusGlyph {...props} className="size-full" />}
    </span>
  );
}
