// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Maximize2, Minimize2 } from 'lucide-react';
import { lazy, Suspense, useState, type ReactElement } from 'react';
import { Button } from '@/components/ui/button';
import LoadingIndicator from '@/components/ui/loading-indicator';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useI18n } from '@/i18n/I18nProvider';

const DAGSpecReadOnly = lazy(
  () => import('@/features/dags/components/dag-editor/DAGSpecReadOnly')
);

/**
 * The edited retry of a run: its definition in an editor, and a preview
 * that chooses which steps run again and which keep their outputs, for a
 * new run.
 */
export function EditRetryDialog({
  open,
  onClose,
  dagName,
  dagRunId,
  fileName,
  onRetried,
}: {
  open: boolean;
  onClose(): void;
  /** Called with the ID of the new run; the dialog closes. */
  onRetried(dagRunId: string): void;
  dagName: string;
  dagRunId: string;
  /** The file of the workflow, which the run can be compared with. */
  fileName: string;
}): ReactElement {
  const { ts } = useI18n();
  const [fullscreen, setFullscreen] = useState(false);
  const close = () => {
    setFullscreen(false);
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent
        fullscreen={fullscreen}
        className={
          fullscreen
            ? 'flex flex-col'
            : 'flex h-[100dvh] max-w-6xl flex-col gap-0 overflow-hidden p-0 sm:h-[90dvh] sm:w-[94vw]'
        }
        onEscapeKeyDown={(event) => {
          // Monaco gets the first Escape when a search or suggestion is open.
          if (
            event.isComposing ||
            (event.target instanceof Element &&
              event.target
                .closest('.monaco-editor')
                ?.querySelector(
                  '.suggest-widget.visible, .parameter-hints-widget.visible, .find-widget.visible'
                ))
          )
            event.preventDefault();
        }}
      >
        <DialogHeader className="max-h-[35dvh] shrink-0 space-y-2 overflow-y-auto border-b border-border px-4 py-3 pr-12 text-left sm:pr-24">
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
            <DialogTitle>{ts('Edit and retry')}</DialogTitle>
            <dl className="flex min-w-0 flex-1 basis-56 items-center gap-3 text-xs">
              <div className="min-w-0">
                <dt className="sr-only">{ts('Workflow')}</dt>
                <dd className="truncate font-mono" title={dagName}>
                  {dagName}
                </dd>
              </div>
              <div className="flex min-w-0 items-center gap-1 rounded border border-border bg-muted/60 px-1.5 py-0.5">
                <dt className="shrink-0 text-muted-foreground">
                  {ts('Run ID')}
                </dt>
                <dd className="truncate font-mono" title={dagRunId}>
                  {dagRunId}
                </dd>
              </div>
            </dl>
          </div>
          <DialogDescription className="text-xs">
            {ts(
              'Edit the YAML, then preview the steps and outputs to reuse before creating a new run.'
            )}
          </DialogDescription>
        </DialogHeader>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="absolute right-12 top-3 hidden sm:inline-flex"
          aria-label={fullscreen ? ts('Restore dialog') : ts('Maximize dialog')}
          aria-pressed={fullscreen}
          onClick={() => setFullscreen((current) => !current)}
        >
          {fullscreen ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
        </Button>
        {open && (
          <Suspense fallback={<LoadingIndicator fill delayed />}>
            <DAGSpecReadOnly
              dagName={dagName}
              dagRunId={dagRunId}
              sourceFileName={fileName}
              previewEngine="canvas"
              className="min-h-0 min-w-0 flex-1 rounded-none border-0"
              onRetried={(runId) => {
                close();
                onRetried(runId);
              }}
            />
          </Suspense>
        )}
      </DialogContent>
    </Dialog>
  );
}
