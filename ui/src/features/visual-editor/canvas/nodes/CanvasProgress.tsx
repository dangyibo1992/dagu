// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect, useRef, useState } from 'react';
import { NodeStatus, type components } from '@/api/v1/schema';
import {
  useStepProgress,
  type StepProgressTarget,
} from '@/features/dags/hooks/useStepProgress';
import { usePageVisible } from '@/hooks/usePageVisible';
import { useI18n } from '@/i18n/I18nProvider';
import type { CanvasNode, StepRunState } from '../../contracts';

type Phase = components['schemas']['StepPhase'];
const statuses = {
  running: 'Running',
  success: 'Succeeded',
  failed: 'Failed',
  skipped: 'Skipped',
  interrupted: 'Interrupted',
  canceled: 'Canceled',
} satisfies Record<Phase['status'], string>;

function ProgressLine({
  target,
  run,
}: {
  target: StepProgressTarget;
  run: StepRunState;
}) {
  const { ts } = useI18n();
  const { history } = useStepProgress(target, run);
  if (!history?.phases.length) return null;
  const { phases, truncated } = history;
  const current = phases.find((p) => p.status === 'running');
  const parallel = phases.length > 1 && phases.some((p) => p.id);
  const row =
    'flex h-3.5 min-w-0 w-full items-center gap-1.5 text-[10px] leading-none tabular-nums text-muted-foreground';
  if (!parallel && current) {
    const { name, total, current: count } = current;
    const determinate = total !== undefined && total > 0 && count !== undefined;
    const percent = determinate ? Math.round((count / total) * 100) : null;
    return (
      <span
        data-testid="ve-node-progress"
        className={row}
        title={determinate ? name + ' · ' + count + '/' + total : name}
      >
        <bdi className={determinate ? 'max-w-[45%] truncate' : 'truncate'}>
          {name}
        </bdi>
        {percent !== null && (
          <>
            <span
              role="progressbar"
              aria-label={name}
              aria-valuenow={count}
              aria-valuemin={0}
              aria-valuemax={total}
              className="h-1 min-w-4 flex-1 overflow-hidden rounded-full bg-border"
            >
              <span
                className="block h-full rounded-full bg-foreground"
                style={{ width: percent + '%' }}
              />
            </span>
            <span className="text-foreground">{percent}%</span>
          </>
        )}
      </span>
    );
  }
  if (!parallel) return null;
  const counts = new Map<Phase['status'], number>();
  for (const phase of phases)
    counts.set(phase.status, (counts.get(phase.status) ?? 0) + 1);
  const summary = Object.entries(statuses)
    .flatMap(([status, label]) => {
      const count = counts.get(status as Phase['status']);
      return count ? [ts(label) + ' ' + count] : [];
    })
    .join(' · ');
  return (
    <span
      data-testid="ve-node-progress"
      className={row}
      title={
        truncated ? summary + ' · ' + ts('Some phases were omitted.') : summary
      }
    >
      <span className="truncate">{summary}</span>
      {truncated && <span aria-label={ts('Some phases were omitted.')}>…</span>}
    </span>
  );
}

// Wait for the card to enter the visible part of the canvas. The anchor has no
// height, so a hidden or unreachable progress source leaves the layout intact.
function VisibleProgress({
  target,
  run,
}: {
  target: StepProgressTarget;
  run: StepRunState;
}) {
  const marker = useRef<HTMLSpanElement>(null);
  const visible = usePageVisible();
  const [inView, setInView] = useState(
    () => typeof IntersectionObserver === 'undefined'
  );
  useEffect(() => {
    const card = marker.current?.parentElement;
    if (!card || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) =>
      setInView(!!entry?.isIntersecting)
    );
    observer.observe(card);
    return () => observer.disconnect();
  }, []);
  return (
    <>
      <span aria-hidden="true" className="hidden" ref={marker} />
      {visible && inView && <ProgressLine target={target} run={run} />}
    </>
  );
}

export function CanvasProgress({ node }: { node: Pick<CanvasNode, 'run'> }) {
  const run = node.run;
  if (run?.status !== NodeStatus.Running || !run.progress?.revision)
    return null;
  return <VisibleProgress target={run.progress} run={run} />;
}
