// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { NodeStatus, Status, type components } from '@/api/v1/schema';
import { opsPermissions } from '@/lib/authSession';
import type { useClient } from '@/hooks/api';
import type { useI18n } from '@/i18n/I18nProvider';

type Run = components['schemas']['DAGRunDetails'];
type Client = ReturnType<typeof useClient>;
type Translate = ReturnType<typeof useI18n>['ts'];

// The restricted operations allowlist permits execution but excludes
// manual approvals and typed human-task decisions.
export function canSubmitReview(canExecute: boolean) {
  return canExecute && !opsPermissions()?.length;
}

export function decisionScope(run?: Run) {
  const digest =
    run?.waitingBundleState === 'none' ? 'none' : run?.waitingBundleDigest;
  return {
    ...(run?.approvalProjectId && { expectedProjectId: run.approvalProjectId }),
    ...(run?.attemptId && { expectedAttemptId: run.attemptId }),
    ...(digest && { expectedBundleDigest: digest }),
  };
}

export function reviewKey(run?: Run) {
  return JSON.stringify([
    run?.workspace,
    run?.project,
    decisionScope(run),
    run?.waitingBundleState,
    run?.definitionHash,
  ]);
}

export function matchingProject(run: Pick<Run, 'project'>, project: string) {
  return (
    !run.project ||
    run.project.toLowerCase() === (project || 'default').toLowerCase()
  );
}

export function cannotResume(run: Run) {
  return (
    run.waitingBundleState === 'missing' ||
    run.waitingBundleState === 'unavailable' ||
    (run.waitingBundleState === 'verified' && !run.waitingBundleDigest)
  );
}

type Target = {
  name: string;
  dagRunId: string;
  subDAGRunId?: string;
  stepName: string;
  iteration: number;
  remoteNode: string;
  project: string;
  run?: Run;
};

export class ReviewUnconfirmed extends Error {}

// The same waiting step can appear in the header, dock and step panel.
const pending = new Set<string>();

export async function submitDecision<T extends { response?: Response }>(
  client: Client,
  target: Target,
  ts: Translate,
  post: () => Promise<T>
): Promise<T> {
  const {
    name,
    dagRunId,
    subDAGRunId,
    stepName,
    iteration,
    remoteNode,
    project,
    run,
  } = target;
  const id = JSON.stringify([
    remoteNode,
    project,
    name,
    dagRunId,
    subDAGRunId,
    stepName,
    iteration,
    reviewKey(run),
  ]);
  if (pending.has(id)) throw new Error(ts('Submitting decision…'));
  pending.add(id);
  try {
    try {
      const result = await post();
      const status = result.response?.status;
      if (status === undefined || (status < 500 && status !== 408))
        return result;
    } catch {
      // A failed transport does not say whether the server saved this action.
    }
    const query = { remoteNode };
    let current: Run | undefined;
    try {
      const { data } = subDAGRunId
        ? await client.GET(
            '/dag-runs/{name}/{dagRunId}/sub-dag-runs/{subDAGRunId}',
            {
              params: { path: { name, dagRunId, subDAGRunId }, query },
              cache: 'no-store',
            }
          )
        : await client.GET('/dag-runs/{name}/{dagRunId}', {
            params: { path: { name, dagRunId }, query },
            cache: 'no-store',
          });
      current = data?.dagRunDetails;
    } catch {
      // Never replay a decision automatically, even when the read also fails.
    }
    if (
      !current ||
      !matchingProject(current, project) ||
      current.dagRunId !== (subDAGRunId || dagRunId)
    ) {
      throw new ReviewUnconfirmed(
        ts(
          'Decision not confirmed. Reload the run before taking any further action.'
        )
      );
    }
    const stillWaiting =
      current.status === Status.Waiting &&
      (!run || reviewKey(run) === reviewKey(current)) &&
      current.nodes.some(
        (node) =>
          node.step.name === stepName &&
          node.status === NodeStatus.Waiting &&
          (node.approvalIteration ?? 0) === iteration
      );
    // A different actor may have decided the same review. Never claim success.
    throw new ReviewUnconfirmed(
      ts(
        stillWaiting
          ? 'The server still shows this review as pending. Refresh before deciding again.'
          : 'The review changed. Check the latest run before taking any further action.'
      )
    );
  } finally {
    pending.delete(id);
  }
}
