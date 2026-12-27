// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Admin control for pausing and resuming scheduler-driven run creation.
 *
 * @module features/system-status/components
 */
import ConfirmModal from '@/components/ui/confirm-dialog';
import { Button } from '@/components/ui/button';
import { useErrorModal } from '@/components/ui/error-modal';
import { useIsAdmin } from '@/contexts/AuthContext';
import { useSchedulerPause } from '@/hooks/useSchedulerPause';
import { I18nProps } from '@/i18n/I18nProps';
import { I18nText } from '@/i18n/I18nText';
import { useI18n } from '@/i18n/I18nProvider';
import { useRemoteNode } from '@/contexts/RemoteNodeContext';
import { PauseCircle, PlayCircle } from 'lucide-react';
import * as React from 'react';

function SchedulerPauseControl() {
  const { ts } = useI18n();
  const isAdmin = useIsAdmin();
  const { showError } = useErrorModal();
  const { paused, setPaused, isLoading, error } = useSchedulerPause();
  const remoteNode = useRemoteNode();
  const [requested, setRequested] = React.useState<boolean | null>(null);
  const unavailable = !!error || isLoading;
  const showConfirm =
    requested !== null && requested !== paused && !unavailable && isAdmin;

  // A refresh must not reverse the operation being confirmed.
  React.useEffect(() => {
    if (!showConfirm) setRequested(null);
  }, [showConfirm]);
  React.useEffect(() => setRequested(null), [remoteNode]);
  const [submitting, setSubmitting] = React.useState(false);

  const handleConfirm = React.useCallback(async () => {
    if (!showConfirm || requested === null || submitting) return;
    setRequested(null);
    setSubmitting(true);
    try {
      await setPaused(requested);
    } catch (err) {
      showError(
        err instanceof Error
          ? err.message
          : ts('Failed to update the scheduler pause state'),
        ts('Please try again or check the server connection.')
      );
    } finally {
      setSubmitting(false);
    }
  }, [showConfirm, requested, submitting, setPaused, showError, ts]);

  if (!isAdmin) {
    return null;
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        data-testid="scheduler-toggle"
        onClick={() => setRequested(!paused)}
        disabled={submitting || unavailable}
        aria-label={
          unavailable
            ? ts('Scheduler state unavailable')
            : ts(paused ? 'Resume the scheduler' : 'Pause the scheduler')
        }
        title={ts(
          paused
            ? 'Resume scheduler-driven run creation'
            : 'Pause scheduler-driven run creation'
        )}
      >
        {paused ? (
          <PlayCircle className="size-4" />
        ) : (
          <PauseCircle className="h-4 w-4" />
        )}
        {unavailable
          ? ts('Scheduler state unavailable')
          : ts(paused ? 'Resume scheduling' : 'Pause scheduling')}
      </Button>
      <I18nProps>
        <ConfirmModal
          title={paused ? 'Resume Scheduler' : 'Pause Scheduler'}
          buttonText={paused ? 'Resume' : 'Pause'}
          visible={showConfirm}
          initialFocus="cancel"
          submitOnEnter={false}
          restoreFocus
          dismissModal={() => setRequested(null)}
          onSubmit={handleConfirm}
        >
          <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-1 rounded-md border bg-muted/40 px-3 py-2 text-xs">
            <span>{ts('Monitoring node')}</span>
            <bdi className="font-mono [overflow-wrap:anywhere]">
              {remoteNode}
            </bdi>
          </div>
          {paused ? (
            <p>
              <I18nText
                text={
                  'Resume scheduled runs for every DAG? Schedules pick up from the next tick.'
                }
              />
            </p>
          ) : (
            <>
              <p>
                <I18nText
                  text={
                    'Pause scheduled runs for every DAG? Manual, webhook, and sub-DAG runs keep working.'
                  }
                />
              </p>
              <p className="mt-3 rounded-md border border-border bg-muted/40 p-3 text-sm font-medium">
                <I18nText
                  text={
                    'Queued scheduled runs are dropped and catch-up windows are discarded. Nothing replays on resume.'
                  }
                />
              </p>
            </>
          )}
        </ConfirmModal>
      </I18nProps>
    </>
  );
}

export default SchedulerPauseControl;
