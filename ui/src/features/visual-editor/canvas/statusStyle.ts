// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { NodeStatus } from '@/api/v1/schema';
import { statusTone, type StatusTone } from '@/lib/statusPalette';

interface CanvasColor {
  border: string;
  stroke: string;
}

// Literal classes so the compiler can discover each theme-aware outline.
const CANVAS_COLOR: Record<StatusTone, CanvasColor> = {
  success: {
    border: 'border-[var(--graph-success)] dark:border-[var(--graph-success)]',
    stroke: 'stroke-[var(--graph-success)]',
  },
  error: {
    border: 'border-[var(--graph-error)] dark:border-[var(--graph-error)]',
    stroke: 'stroke-[var(--graph-error)]',
  },
  running: {
    border: 'border-[var(--graph-running)] dark:border-[var(--graph-running)]',
    stroke: 'stroke-[var(--graph-running)]',
  },
  warning: {
    border: 'border-[var(--graph-warning)] dark:border-[var(--graph-warning)]',
    stroke: 'stroke-[var(--graph-warning)]',
  },
  aborted: {
    border: 'border-[var(--graph-aborted)] dark:border-[var(--graph-aborted)]',
    stroke: 'stroke-[var(--graph-aborted)]',
  },
  neutral: {
    border: 'border-[var(--graph-neutral)] dark:border-[var(--graph-neutral)]',
    stroke: 'stroke-[var(--graph-neutral)]',
  },
};

function canvasColor(status: NodeStatus): CanvasColor {
  return CANVAS_COLOR[statusTone(status)];
}

/**
 * Border classes for the card of a node with this run status: the colour of
 * the status on the line of the card itself, in both themes, with the width
 * of the plain border. The line and the card contour are one.
 */
export function statusBorderClass(status: NodeStatus): string {
  return canvasColor(status).border;
}

/** A running step keeps its outline legible at low zoom. Other states use
 * just one semantic border, leaving the card surface neutral. */
export function statusCardClass(status: NodeStatus): string {
  const border = statusBorderClass(status);
  return status === NodeStatus.Running
    ? border + ' ring-1 ring-[var(--graph-running)]'
    : border;
}

/**
 * The dash of an edge that leaves a step of this status: a failed step dashes
 * its edges, so that the path of a failure reads apart from a success.
 */
export function statusDashArray(status: NodeStatus): string | undefined {
  return statusTone(status) === 'error' ? '5 4' : undefined;
}

/** Stroke classes for the outline of a node that is not a card. */
export function statusStrokeClass(status: NodeStatus): string {
  return canvasColor(status).stroke;
}

/**
 * The run status that tints an edge: the one of its source step, except for
 * an edge into a target that was skipped or did not start, which stays
 * neutral. Undefined without a run, and into a step that is not in the run,
 * such as one added since.
 */
export function edgeTintStatus(
  source: NodeStatus | undefined,
  target: NodeStatus | undefined
): NodeStatus | undefined {
  if (source === undefined || target === undefined) return undefined;
  if (target === NodeStatus.Skipped || target === NodeStatus.NotStarted) {
    return NodeStatus.Skipped;
  }
  return source;
}
