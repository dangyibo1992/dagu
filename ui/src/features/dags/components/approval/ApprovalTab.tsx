// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Ban, Check, RotateCcw } from 'lucide-react';
import React, { useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { useRemoteNode } from '@/contexts/RemoteNodeContext';
import { useRequestProject } from '@/contexts/ProjectContext';
import { getManualActionState } from '@/features/dag-runs/lib/manualActionState';
import { RejectDAGRunDialog } from '@/features/dag-runs/components/common/RejectDAGRunDialog';
import { useClient } from '@/hooks/api';
import { components, Stream } from '../../../../api/v1/schema';
import { InlineLogViewer } from '../common/InlineLogViewer';
import PushBackHistory from '../common/PushBackHistory';
import { StepReviewModal } from '../dag-execution/StepReviewModal';
import { I18nText } from '@/i18n/I18nText';

type DAGRunDetails = components['schemas']['DAGRunDetails'];
type NodeData = components['schemas']['Node'];

interface ApprovalTabProps {
  dagRun: DAGRunDetails;
  dagName: string;
  /** Shows only the card of this step. */
  stepName?: string;
  /**
   * The host is a padded panel: the cards have no frame, and a line apart
   * from the next one.
   */
  bare?: boolean;
  /** Refresh after a decision, or after closing a refused review. */
  onChanged?: () => void;
}

function ApprovalCard({
  node,
  dagRun,
  dagName,
  bare,
  onAction,
}: {
  node: NodeData;
  dagRun: DAGRunDetails;
  dagName: string;
  bare?: boolean;
  onAction: (node: NodeData, action: 'approve' | 'retry' | 'reject') => void;
}) {
  const step = node.step;
  const prompt = step.approval?.prompt || step.description;
  const iteration = node?.approvalIteration || 0;

  return (
    <div
      className={
        bare
          ? 'space-y-3 border-b border-border pb-4 last:border-b-0 last:pb-0'
          : 'bg-surface border border-border rounded-lg p-4 space-y-3'
      }
    >
      {/* Header + Action buttons */}
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold">{step.name}</span>
            {iteration > 0 && (
              <span className="text-xs font-normal text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                <I18nText text={'Iteration'} /> {iteration}
              </span>
            )}
          </div>
          {prompt && (
            <div className="text-base whitespace-pre-wrap">{prompt}</div>
          )}
        </div>
        <div className="flex shrink-0 gap-2">
          <Button
            size="sm"
            variant="outline"
            className="text-destructive hover:text-destructive"
            onClick={() => onAction(node, 'reject')}
          >
            <Ban className="h-4 w-4" />
            <I18nText text={'Reject'} />
          </Button>
          {step.approval && (
            <Button
              size="sm"
              variant="default"
              onClick={() => onAction(node, 'retry')}
            >
              <RotateCcw className="h-4 w-4" />
              <I18nText text={'Retry'} />
            </Button>
          )}
          <Button
            size="sm"
            variant="primary"
            onClick={() => onAction(node, 'approve')}
          >
            <Check className="h-4 w-4" />
            <I18nText text={'Approve'} />
          </Button>
        </div>
      </div>

      {node.pushBackHistory && node.pushBackHistory.length > 0 && (
        <PushBackHistory history={node.pushBackHistory} />
      )}

      {/* Step Output */}
      <div>
        <div className="text-xs font-medium text-muted-foreground mb-1">
          <I18nText text={'Step Output'} />
        </div>
        <div className="max-h-[400px] overflow-y-auto rounded border border-border">
          <InlineLogViewer
            dagName={dagName}
            dagRunId={dagRun.dagRunId}
            stepName={step.name}
            stream={node.stdout ? Stream.stdout : Stream.stderr}
            dagRun={dagRun}
          />
        </div>
      </div>
    </div>
  );
}

export function ApprovalTab(props: ApprovalTabProps) {
  const { dagRun, dagName, stepName } = props;
  const key = JSON.stringify([
    useRequestProject(),
    useRemoteNode(),
    dagName,
    dagRun.rootDAGRunName,
    dagRun.rootDAGRunId,
    dagRun.dagRunId,
    stepName,
  ]);
  // Discard a review on navigation, but keep it through a live status refresh.
  return <RunApprovalTab key={key} {...props} />;
}

function RunApprovalTab({
  dagRun,
  dagName,
  stepName,
  bare,
  onChanged,
}: ApprovalTabProps) {
  const client = useClient();
  const remoteNode = useRemoteNode();

  const [reviewState, setReviewState] = useState<{
    node: NodeData;
    action: 'approve' | 'retry';
  } | null>(null);
  const [rejectNode, setRejectNode] = useState<NodeData | null>(null);
  const refused = useRef(false);

  const { waitingApprovalNodes } = getManualActionState(dagRun);
  const waitingNodes =
    stepName === undefined
      ? waitingApprovalNodes
      : waitingApprovalNodes.filter((node) => node.step.name === stepName);

  const isSubRun = !!(
    dagRun.rootDAGRunId &&
    dagRun.rootDAGRunName &&
    dagRun.rootDAGRunId !== dagRun.dagRunId
  );

  const getPathParams = (stepName: string) => ({
    name: isSubRun ? dagRun.rootDAGRunName : dagName,
    dagRunId: isSubRun ? dagRun.rootDAGRunId : dagRun.dagRunId,
    stepName,
    ...(isSubRun ? { subDAGRunId: dagRun.dagRunId } : {}),
  });

  // Use the result the person actually reviewed, even if the step ran again.
  const reviewParams = (node: NodeData) => ({
    path: getPathParams(node.step.name),
    query: { remoteNode, expectedIteration: node.approvalIteration ?? 0 },
  });

  const closeReview = () => {
    setReviewState(null);
    if (refused.current) {
      refused.current = false;
      onChanged?.();
    }
  };

  const handleApprove = async (inputs: Record<string, string>) => {
    if (!reviewState) return;
    const endpoint = isSubRun
      ? '/dag-runs/{name}/{dagRunId}/sub-dag-runs/{subDAGRunId}/steps/{stepName}/approve'
      : '/dag-runs/{name}/{dagRunId}/steps/{stepName}/approve';
    const { error } = await client.POST(endpoint, {
      params: reviewParams(reviewState.node),
      body: { inputs: Object.keys(inputs).length > 0 ? inputs : undefined },
    });
    refused.current = !!error;
    if (error) throw new Error(error.message || 'Failed to approve step');
    onChanged?.();
  };

  const handlePushBack = async (inputs: Record<string, string>) => {
    if (!reviewState) return;
    const endpoint = isSubRun
      ? '/dag-runs/{name}/{dagRunId}/sub-dag-runs/{subDAGRunId}/steps/{stepName}/push-back'
      : '/dag-runs/{name}/{dagRunId}/steps/{stepName}/push-back';
    const { error } = await client.POST(endpoint, {
      params: reviewParams(reviewState.node),
      body: { inputs: Object.keys(inputs).length > 0 ? inputs : undefined },
    });
    refused.current = !!error;
    if (error) throw new Error(error.message || 'Failed to retry step');
    onChanged?.();
  };

  if (waitingNodes.length === 0 && !reviewState && !rejectNode) {
    return (
      <div className="text-center text-muted-foreground py-8 text-sm">
        <I18nText text={'No steps awaiting approval.'} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {waitingNodes.map((node) => (
        <ApprovalCard
          key={`${node.step.name}-${node.approvalIteration || 0}`}
          node={node}
          dagRun={dagRun}
          dagName={dagName}
          bare={bare}
          onAction={(n, action) =>
            action === 'reject'
              ? setRejectNode(n)
              : setReviewState({ node: n, action })
          }
        />
      ))}

      <RejectDAGRunDialog
        open={rejectNode !== null}
        onOpenChange={(open) => {
          if (!open) setRejectNode(null);
        }}
        dagName={getPathParams('').name}
        dagRunId={getPathParams('').dagRunId}
        subDAGRunId={isSubRun ? dagRun.dagRunId : undefined}
        stepName={rejectNode?.step.name ?? ''}
        iteration={rejectNode?.approvalIteration ?? 0}
        onSettled={() => onChanged?.()}
      />

      {reviewState && (
        <StepReviewModal
          visible={!!reviewState}
          dismissModal={closeReview}
          step={reviewState.node.step}
          pushBackHistory={reviewState.node.pushBackHistory}
          onApprove={
            reviewState.action === 'approve' ? handleApprove : undefined
          }
          onPushBack={
            reviewState.action === 'retry' ? handlePushBack : undefined
          }
        />
      )}
    </div>
  );
}
