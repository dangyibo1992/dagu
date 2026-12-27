// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useSimpleToast } from '@/components/ui/simple-toast';
import { Spinner } from '@/components/ui/spinner';
import { useConfig } from '@/contexts/ConfigContext';
import { useRemoteNode } from '@/contexts/RemoteNodeContext';
import { useClient } from '@/hooks/api';
import { I18nTemplate } from '@/i18n/I18nTemplate';
import { I18nText } from '@/i18n/I18nText';
import { useI18n } from '@/i18n/I18nProvider';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { useContext, useEffect, useRef, useState } from 'react';
import {
  blockedRetry,
  readBack,
  runIdentity,
  uncertain,
  unknownOutcome,
} from '@/features/dags/lib/runSafety';
import { useRequestProject } from '@/contexts/ProjectContext';
import { components } from '../../../../api/v1/schema';
import { DAGContext } from '../../contexts/DAGContext';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The run that holds the step. A child run retries through its root run. */
  dagRun: components['schemas']['DAGRunDetails'];
  stepName: string;
  /** Disables the Retry button, for example while the run is running. */
  disabled?: boolean;
  /** Called after the retry starts. Without it, the DAG context refreshes. */
  onRetried?: () => void;
};

// Preview only the dependencies recorded in this run. The server still
// decides which steps are reset. Never use the current workflow definition.
function DownstreamPreview({
  nodes,
  stepName,
}: {
  nodes: Props['dagRun']['nodes'];
  stepName: string;
}) {
  const { ts } = useI18n();
  if (!nodes?.some(({ step }) => step.name === stepName)) return null;
  const children = new Map<string, string[]>();
  for (const { step } of nodes) {
    for (const parent of [
      ...(step.depends ?? []),
      ...(step.inferredDepends ?? []),
    ]) {
      const targets = children.get(parent) ?? [];
      targets.push(step.name);
      children.set(parent, targets);
    }
  }
  const names = new Set([stepName]);
  for (const name of names) {
    for (const child of children.get(name) ?? []) names.add(child);
  }
  names.delete(stepName);
  if (!names.size) return null;
  const label = ts('Downstream steps in this run ({count})', {
    count: names.size,
  });
  return (
    <div className="space-y-1.5 px-1 text-xs" aria-live="polite">
      <p className="text-muted-foreground">{label}</p>
      <ul
        tabIndex={0}
        aria-label={label}
        className="flex max-h-24 flex-wrap gap-1 overflow-y-auto rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
      >
        {Array.from(names, (name) => (
          <li
            key={name}
            className="min-w-0 rounded border border-border bg-muted/50 px-1.5 py-0.5 font-mono [overflow-wrap:anywhere]"
          >
            <bdi>{name}</bdi>
          </li>
        ))}
      </ul>
    </div>
  );
}

const scopeClass =
  'flex cursor-pointer items-start gap-2.5 rounded-lg border border-border p-3 transition-colors hover:bg-muted/40 has-[:checked]:border-foreground has-[:checked]:bg-muted/60 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:disabled]:cursor-default';
const inputClass = 'mt-0.5 size-4 shrink-0 accent-foreground';

/**
 * Asks to retry one step, with the retry scope and the precondition bypass.
 * The options reset each time the dialog opens.
 */
export function StepRetryDialog({
  open,
  onOpenChange,
  dagRun,
  stepName,
  disabled = false,
  onRetried,
}: Props) {
  const client = useClient();
  const { ts } = useI18n();
  const config = useConfig();
  const dagContext = useContext(DAGContext);
  const remoteNode = useRemoteNode();
  const { showToast } = useSimpleToast();
  const [includeDownstream, setIncludeDownstream] = useState(false);
  const [bypassPreconditions, setBypassPreconditions] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pending = useRef(false);
  const project = useRequestProject();
  const key = JSON.stringify([
    project,
    remoteNode,
    runIdentity(dagRun),
    stepName,
  ]);
  const [target, setTarget] = useState(key);
  const stale = open && target !== key;
  useEffect(() => {
    if (stale) onOpenChange(false);
  }, [stale, onOpenChange]);
  const reason = blockedRetry(dagRun);
  const blocked = disabled || !config.permissions.runDags || !!reason || stale;

  // Adjusted during render so a reopened dialog never shows the old options.
  const [prevOpen, setPrevOpen] = useState(open);
  if (prevOpen !== open) {
    setPrevOpen(open);
    setError(null);
    if (open) {
      setTarget(key);
      setIncludeDownstream(false);
      setBypassPreconditions(false);
    }
  }

  const isSubDAGRun =
    !!dagRun.rootDAGRunId &&
    !!dagRun.rootDAGRunName &&
    dagRun.rootDAGRunId !== dagRun.dagRunId;

  const handleRetry = async () => {
    if (blocked || loading || pending.current) {
      return;
    }

    pending.current = true;
    setLoading(true);
    setError(null);
    try {
      const retryDAGName = isSubDAGRun ? dagRun.rootDAGRunName : dagRun.name;
      const retryDAGRunId = isSubDAGRun ? dagRun.rootDAGRunId : dagRun.dagRunId;
      const { error: requestError, response } = await client.POST(
        '/dag-runs/{name}/{dagRunId}/retry',
        {
          params: {
            path: { name: retryDAGName, dagRunId: retryDAGRunId },
            query: { remoteNode },
          },
          body: {
            dagRunId: retryDAGRunId,
            stepName,
            ...(includeDownstream ? { includeDownstream: true } : {}),
            ...(bypassPreconditions ? { bypassPreconditions: true } : {}),
            ...(isSubDAGRun ? { subDAGRunId: dagRun.dagRunId } : {}),
          },
        }
      );
      if (requestError && uncertain(response)) throw requestError;
      if (requestError) {
        setError(requestError.message || ts('Failed to retry DAG run'));
        return;
      }
      onOpenChange(false);
      showToast(ts('Step retry started'));
      if (onRetried) {
        onRetried();
      } else {
        dagContext.refresh();
      }
    } catch {
      await readBack(client, dagRun, remoteNode);
      onOpenChange(false);
      showToast(ts(unknownOutcome), { variant: 'info' });
      if (onRetried) onRetried();
      else dagContext.refresh();
    } finally {
      pending.current = false;
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={open && !stale}
      onOpenChange={(next) => {
        if (!loading) onOpenChange(next);
      }}
    >
      <DialogContent className="flex max-h-[94dvh] w-[calc(100vw-1rem)] flex-col gap-0 overflow-hidden rounded-xl p-0">
        <DialogHeader className="shrink-0 border-b border-border px-4 py-4 pr-12 text-left sm:pl-5">
          <DialogTitle>
            <I18nText text={'Retry this step?'} />
          </DialogTitle>
          <DialogDescription className="max-h-16 overflow-y-auto [overflow-wrap:anywhere]">
            <I18nTemplate
              text="This will re-execute {step}. Are you sure?"
              values={{
                step: (
                  <b dir="auto" className="font-mono text-foreground">
                    {stepName}
                  </b>
                ),
              }}
            />
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 space-y-3 overflow-y-auto p-4 text-sm sm:px-5">
          {reason && (
            <p role="status" className="rounded border p-2 text-xs">
              {ts(reason)}
            </p>
          )}
          <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
            <I18nTemplate
              text="Retries with the definition of run {id}"
              values={{
                id: (
                  <span className="font-mono text-foreground">
                    {isSubDAGRun ? dagRun.rootDAGRunId : dagRun.dagRunId}
                  </span>
                ),
              }}
            />
          </p>
          <fieldset disabled={loading} className="min-w-0 space-y-2">
            <legend className="mb-1.5 text-xs font-semibold">
              <I18nText text={'Retry scope'} />
            </legend>
            <label className={scopeClass}>
              <input
                type="radio"
                name="retry-scope"
                className={inputClass}
                checked={!includeDownstream}
                onChange={() => setIncludeDownstream(false)}
              />
              <span>
                <span className="font-medium">
                  <I18nText text={'This step only'} />
                </span>
                <span className="block text-xs text-muted-foreground">
                  <I18nText
                    text={'Downstream steps keep their current status.'}
                  />
                </span>
              </span>
            </label>
            <label className={scopeClass}>
              <input
                type="radio"
                name="retry-scope"
                className={inputClass}
                checked={includeDownstream}
                onChange={() => setIncludeDownstream(true)}
              />
              <span>
                <span className="font-medium">
                  <I18nText text={'This step and all downstream steps'} />
                </span>
                <span className="block text-xs text-muted-foreground">
                  <I18nText
                    text={
                      'Reset this step and every reachable descendant. Unrelated branches are left unchanged.'
                    }
                  />
                </span>
              </span>
            </label>
            {includeDownstream && (
              <DownstreamPreview nodes={dagRun.nodes} stepName={stepName} />
            )}
          </fieldset>
          <label className="flex cursor-pointer items-start gap-2.5 border-t border-border pt-3">
            <input
              type="checkbox"
              className={inputClass}
              disabled={loading}
              checked={bypassPreconditions}
              onChange={(e) => setBypassPreconditions(e.target.checked)}
            />
            <span>
              <span className="font-medium">
                <I18nText text={'Bypass step preconditions'} />
              </span>
              <span className="block text-xs text-muted-foreground">
                <I18nText
                  text={
                    'Skip precondition checks for the retried steps. Workflow-level preconditions still apply.'
                  }
                />
              </span>
            </span>
          </label>
        </div>
        {error && (
          <div
            role="alert"
            className="mx-4 mb-3 flex max-h-[18dvh] shrink-0 items-start gap-2 overflow-auto rounded-md border border-border bg-muted/50 p-2 text-xs [overflow-wrap:anywhere]"
          >
            <AlertTriangle aria-hidden className="size-4 shrink-0 text-error" />
            {error}
          </div>
        )}
        <DialogFooter className="shrink-0 gap-2 border-t border-border bg-muted/30 p-3 sm:space-x-0 sm:px-5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={loading}
          >
            <I18nText text={'Cancel'} />
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleRetry}
            disabled={loading || blocked}
          >
            {loading ? (
              <Spinner className="size-4" />
            ) : (
              <RotateCcw aria-hidden className="h-4 w-4" />
            )}
            <I18nText text={'Retry'} />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default StepRetryDialog;
