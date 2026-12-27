// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { AlertCircle } from 'lucide-react';
import { useI18n } from '@/i18n/I18nProvider';
import { useState } from 'react';

import { components } from '@/api/v1/schema';
import { Button } from '@/components/ui/button';
import { useCanExecuteForWorkspace } from '@/contexts/AuthContext';
import { useConfig } from '@/contexts/ConfigContext';
import { useRemoteNode } from '@/contexts/RemoteNodeContext';
import { useClient } from '@/hooks/api';
import { I18nText } from '@/i18n/I18nText';

export function ApprovalResumeAlert({
  dagRun,
}: {
  dagRun: components['schemas']['DAGRunDetails'];
}) {
  const { ts } = useI18n();
  const client = useClient();
  const remoteNode = useRemoteNode();
  const config = useConfig();
  const canExecute = useCanExecuteForWorkspace(dagRun.workspace);
  const [resuming, setResuming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const allowed = config.permissions.runDags && canExecute;
  const resume = async () => {
    if (!allowed || resuming) return;
    setResuming(true);
    setError(null);
    try {
      const { error } = await client.POST(
        '/dag-runs/{name}/{dagRunId}/resume',
        {
          params: {
            path: { name: dagRun.name, dagRunId: dagRun.dagRunId },
            query: { remoteNode },
          },
        }
      );
      if (error)
        throw new Error(error.message || ts('Failed to resume DAG-run'));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : ts('Failed to resume DAG-run')
      );
    } finally {
      setResuming(false);
    }
  };

  return (
    <div
      role="alert"
      className="rounded-md border border-border bg-muted/40 p-3 space-y-2 [overflow-wrap:anywhere]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1 basis-52 space-y-1">
          <span className="flex items-center gap-1.5 text-sm font-semibold">
            <AlertCircle aria-hidden className="size-4 shrink-0" />
            <I18nText text="Approval saved; resume failed." />
          </span>
          <p className="text-xs text-muted-foreground">
            {ts(
              allowed
                ? 'Retrying resumes the run without submitting the approval again.'
                : 'Run permission is required to resume.'
            )}
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={!allowed || resuming}
          onClick={resume}
        >
          <I18nText text={resuming ? 'Resuming...' : 'Retry resume'} />
        </Button>
      </div>
      {error && <p className="text-sm text-error">{error}</p>}
    </div>
  );
}
