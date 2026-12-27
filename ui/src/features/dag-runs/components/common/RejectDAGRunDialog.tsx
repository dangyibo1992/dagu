// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Ban, X } from 'lucide-react';
import type { components } from '@/api/v1/schema';
import { useRequestProject } from '@/contexts/ProjectContext';
import { ReviewScope } from '@/features/dags/components/approval/ReviewScope';
import {
  decisionScope,
  reviewKey,
  matchingProject,
  submitDecision,
} from '@/features/dags/components/approval/reviewDecision';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useErrorModal } from '@/components/ui/error-modal';
import { useSimpleToast } from '@/components/ui/simple-toast';
import { useRemoteNode } from '@/contexts/RemoteNodeContext';
import { useClient } from '@/hooks/api';
import { useI18n } from '@/i18n/I18nProvider';
import { I18nText } from '@/i18n/I18nText';
import { I18nProps } from '@/i18n/I18nProps';

type Props = {
  open: boolean;
  run?: components['schemas']['DAGRunDetails'];
  onOpenChange: (open: boolean) => void;
  /** The name and the ID of the root run, for a step of a sub-run. */
  dagName: string;
  dagRunId: string;
  /** The sub-run that holds the step, when the step is not in the root run. */
  subDAGRunId?: string;
  stepName: string;
  iteration: number;
  onSettled: () => void;
};

export function RejectDAGRunDialog({
  open,
  run,
  onOpenChange,
  dagName,
  dagRunId,
  subDAGRunId,
  stepName,
  iteration,
  onSettled,
}: Props) {
  const { ts } = useI18n();
  const client = useClient();
  const remoteNode = useRemoteNode();
  const { showError } = useErrorModal();
  const { showToast } = useSimpleToast();
  const [pending, setPending] = useState(false);
  const project = useRequestProject();
  const [reason, setReason] = useState('');
  // A live refresh can replace the first waiting step while the dialog is open.
  const scope = JSON.stringify([
    project,
    remoteNode,
    dagName,
    dagRunId,
    subDAGRunId,
    reviewKey(run),
  ]);
  const target = { open, stepName, iteration, scope };
  const [opened, setOpened] = useState(target);
  if (opened.open !== open) {
    setOpened(target);
  }

  const stale =
    scope !== opened.scope || (run && !matchingProject(run, project));
  const handleOpenChange = (nextOpen: boolean) => {
    if (pending) return;
    if (!nextOpen) {
      setReason('');
    }
    onOpenChange(nextOpen);
  };

  const reject = async () => {
    const rejectionReason = reason.trim() ? reason : undefined;
    if (pending || stale) return;
    setPending(true);
    try {
      const { stepName, iteration } = opened;
      const query = {
        remoteNode,
        expectedIteration: iteration,
        ...decisionScope(run),
      };
      const body = { reason: rejectionReason };
      const { error } = await submitDecision(
        client,
        {
          name: dagName,
          dagRunId,
          subDAGRunId,
          stepName,
          iteration,
          remoteNode,
          project,
          run,
        },
        ts,
        () =>
          subDAGRunId
            ? client.POST(
                '/dag-runs/{name}/{dagRunId}/sub-dag-runs/{subDAGRunId}/steps/{stepName}/reject',
                {
                  params: {
                    path: { name: dagName, dagRunId, subDAGRunId, stepName },
                    query,
                  },
                  body,
                }
              )
            : client.POST(
                '/dag-runs/{name}/{dagRunId}/steps/{stepName}/reject',
                {
                  params: {
                    path: { name: dagName, dagRunId, stepName },
                    query,
                  },
                  body,
                }
              )
      );

      if (error) {
        showError(
          ts('Failed to reject DAG run'),
          error.message || ts('Failed to reject DAG run')
        );
      } else {
        showToast(ts('DAG run rejected'));
      }
    } catch (error) {
      showError(
        ts('Failed to reject DAG run'),
        error instanceof Error ? error.message : ts('Network request failed')
      );
    } finally {
      setPending(false);
      setReason('');
      onOpenChange(false);
      onSettled();
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        hideCloseButton={pending}
        data-testid="approval-reject-dialog"
        className="max-h-[90dvh] w-[calc(100%-1rem)] gap-3 overflow-y-auto rounded-lg p-4 sm:max-w-[480px] [overflow-wrap:anywhere]"
      >
        <DialogHeader>
          <DialogTitle>
            <I18nText text={'Reject run'} />
          </DialogTitle>
          <DialogDescription className="text-xs">
            {ts('Rejecting this step rejects the run.')}
          </DialogDescription>
        </DialogHeader>
        <div className="min-w-0 space-y-1.5 rounded-md border bg-muted/40 px-3 py-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span className="font-medium">{dagName}</span>
            <code className="text-muted-foreground">{dagRunId}</code>
            {subDAGRunId && (
              <code className="text-muted-foreground">{subDAGRunId}</code>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold">{opened.stepName}</span>
            {opened.iteration > 0 && (
              <span className="text-xs text-muted-foreground">
                {ts('Iteration')} {opened.iteration}
              </span>
            )}
          </div>
        </div>
        {run && !stale && <ReviewScope run={run} />}
        {stale && (
          <p role="alert">
            {ts(
              'The review changed. Check the latest run before taking any further action.'
            )}
          </p>
        )}
        <div className="min-w-0">
          <label
            htmlFor="rejection-reason"
            className="mb-1 block text-xs font-medium"
          >
            <I18nText text={'Rejection reason (optional)'} />
          </label>
          <I18nProps>
            <textarea
              id="rejection-reason"
              className="w-full px-3 py-1 text-sm border border-border rounded bg-background focus:outline-none focus:border-ring resize-none"
              placeholder="Reason (optional)..."
              disabled={pending || stale}
              rows={3}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </I18nProps>
        </div>
        <DialogFooter>
          <Button
            disabled={pending}
            variant="ghost"
            size="sm"
            onClick={() => handleOpenChange(false)}
          >
            <X className="h-4 w-4" /> <I18nText text={'Cancel'} />
          </Button>
          <Button
            variant="default"
            className="bg-foreground text-background hover:bg-foreground/90"
            size="sm"
            disabled={pending || stale}
            onClick={() => void reject()}
          >
            <Ban className="h-4 w-4" /> <I18nText text={'Reject'} />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
