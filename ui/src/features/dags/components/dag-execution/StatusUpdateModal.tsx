// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { useRequestProject } from '@/contexts/ProjectContext';
import { useRemoteNode } from '@/contexts/RemoteNodeContext';
import { useI18n } from '@/i18n/I18nProvider';
import { nodeStatusText } from '@/lib/status-utils';
import { runIdentity, unknownOutcome } from '../../lib/runSafety';
import { CheckCircle2, XCircle } from 'lucide-react';
import React from 'react';
import { components, NodeStatus } from '../../../../api/v1/schema';

type Props = {
  visible: boolean;
  dismissModal: () => void;
  step?: components['schemas']['Step'];
  run: components['schemas']['DAGRunDetails'];
  allowed: boolean;
  current?: NodeStatus;
  onSubmit: (
    step: components['schemas']['Step'],
    status: NodeStatus,
    stillCurrent: () => boolean
  ) => void | Promise<void>;
};

export default function StatusUpdateModal(props: Props) {
  return props.visible && props.step ? (
    <StatusChoice {...props} step={props.step} />
  ) : null;
}

function StatusChoice({
  dismissModal,
  step,
  run,
  current,
  allowed,
  onSubmit,
}: Props & { step: components['schemas']['Step'] }) {
  const { ts } = useI18n();
  const remoteNode = useRemoteNode();
  const project = useRequestProject();
  const key = JSON.stringify([
    project,
    remoteNode,
    runIdentity(run),
    step.name,
    current,
  ]);
  const [initial] = React.useState(key);
  const locked = React.useRef(false);
  const [busy, setBusy] = React.useState(false);
  const [unknown, setUnknown] = React.useState(false);
  const valid = allowed && initial === key;
  // Ignore a late result after navigation or permission loss.
  const active = React.useRef(false);
  React.useLayoutEffect(() => {
    active.current = valid;
    return () => {
      active.current = false;
    };
  }, [valid]);
  React.useEffect(() => {
    if (!valid) dismissModal();
  }, [valid, dismissModal]);
  const submit = async (status: NodeStatus) => {
    if (!valid || locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      await onSubmit(step, status, () => active.current);
      locked.current = false;
    } catch {
      setUnknown(true);
    } finally {
      setBusy(false);
    }
  };
  const cancel = React.useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open={valid}
      onOpenChange={(open) => {
        if (!open && !busy) dismissModal();
      }}
    >
      <DialogContent
        className="max-w-[calc(100vw-1rem)] sm:max-w-[440px]"
        hideCloseButton={busy}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          cancel.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{ts('Update status')}</DialogTitle>
          <DialogDescription>
            {ts(
              'This changes the recorded result without executing the step. A successful step may be skipped on retry.'
            )}
          </DialogDescription>
        </DialogHeader>
        <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-md border bg-muted/30 p-3 text-xs [overflow-wrap:anywhere]">
          {[
            [ts('Workflow'), run.name],
            [ts('Run ID'), run.dagRunId],
            [ts('Step'), step.name],
            [
              ts('Status'),
              current === undefined ? '—' : ts(nodeStatusText(current)),
            ],
          ].map(([label, text]) => (
            <React.Fragment key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-mono">
                <bdi>{text}</bdi>
              </dd>
            </React.Fragment>
          ))}
        </dl>
        {unknown && (
          <p role="alert" className="text-xs">
            {ts(unknownOutcome)}
          </p>
        )}
        <DialogFooter className="flex-wrap gap-2">
          <Button
            ref={cancel}
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={dismissModal}
          >
            {ts('Cancel')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || unknown}
            onClick={() => void submit(NodeStatus.Failed)}
          >
            <XCircle aria-hidden className="size-4" />
            {ts('Failed')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || unknown}
            onClick={() => void submit(NodeStatus.Success)}
          >
            <CheckCircle2 aria-hidden className="size-4" />
            {ts('Success')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
