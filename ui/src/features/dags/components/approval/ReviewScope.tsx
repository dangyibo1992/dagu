// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Status, type components } from '@/api/v1/schema';
import { useRequestProject } from '@/contexts/ProjectContext';
import { useRemoteNode } from '@/contexts/RemoteNodeContext';
import { useI18n } from '@/i18n/I18nProvider';
import { cannotResume } from './reviewDecision';

type Run = components['schemas']['DAGRunDetails'];

export function ReviewScope({
  run,
  iteration,
}: {
  run: Run;
  iteration?: number;
}) {
  const { ts, t } = useI18n();
  const project = useRequestProject();
  const remoteNode = useRemoteNode();
  const blocked = cannotResume(run);
  const fields = [
    [ts('Project'), project || run.project || ts('Default')],
    [ts('Workspace'), run.workspace || t('common.defaultWorkspace')],
    [
      ts('Review environment'),
      [remoteNode, run.profileName].filter(Boolean).join(' / '),
    ],
    [
      ts('Status'),
      run.status === Status.Waiting ? ts('Waiting') : ts('Review paused'),
    ],
    [ts('Iteration'), iteration === undefined ? '' : String(iteration)],
    [ts('Attempt'), run.attemptId],
    [
      ts('Reviewed files'),
      blocked
        ? ts('Not verified')
        : run.waitingBundleState === 'verified'
          ? ts('Files verified')
          : run.waitingBundleState === 'none'
            ? ts('No snapshot required')
            : ts('Unknown'),
    ],
    ['Git', run.gitCommit],
  ] as const;
  const details = [
    [ts('Project'), run.approvalProjectId],
    [ts('Definition'), run.definitionId],
    ['YAML', run.definitionHash],
    [ts('Reviewed files'), run.waitingBundleDigest],
  ] as const;
  return (
    <div
      data-testid="review-scope"
      className="min-w-0 space-y-1.5 text-xs [overflow-wrap:anywhere]"
    >
      <dl className="flex flex-wrap gap-x-4 gap-y-1">
        {fields.map(
          ([key, value]) =>
            value && (
              <div
                key={key}
                className="flex min-w-0 flex-wrap items-baseline gap-x-1.5"
              >
                <dt className="text-muted-foreground">{key}</dt>
                <dd className="min-w-0 font-medium">
                  <bdi>{value}</bdi>
                </dd>
              </div>
            )
        )}
      </dl>
      {details.some(([, value]) => value) && (
        <details>
          <summary className="cursor-pointer font-medium">
            {ts('Review identifiers')}
          </summary>
          <dl className="mt-1 grid gap-1 rounded border bg-muted/40 p-2">
            {details.map(
              ([key, value]) =>
                value && (
                  <div key={key}>
                    <dt className="text-muted-foreground">{key}</dt>
                    <dd className="select-all font-mono">{value}</dd>
                  </div>
                )
            )}
          </dl>
        </details>
      )}
      {blocked && (
        <p role="alert" className="rounded border border-dashed p-2">
          {ts(
            'The snapshot is missing or could not be verified. Restore the reviewed files or start a new run for approval.'
          )}
        </p>
      )}
    </div>
  );
}
