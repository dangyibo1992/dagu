// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { CopyButton } from '@/components/ui/copy-button';
import { useI18n } from '@/i18n/I18nProvider';
import type { ApiDAGRunDetails } from '../contracts';

function VersionValue({
  label,
  value,
  copy,
  fallback,
}: {
  label: string;
  value?: string;
  copy: string;
  fallback?: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 py-0.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="ml-auto flex min-w-0 items-center gap-1">
        {value ? (
          <>
            <bdi className="break-all text-right font-mono text-[11px]">
              {value}
            </bdi>
            <CopyButton size="sm" text={value} label={copy} />
          </>
        ) : (
          fallback
        )}
      </dd>
    </div>
  );
}

/** Only this run's captured metadata can establish its version, never the current workspace. */
export function RunProvenance({ details }: { details: ApiDAGRunDetails }) {
  const { ts } = useI18n();
  const id = details.definitionId;
  const digest =
    details.definitionHash &&
    /^sha256:[0-9a-f]{64}$/i.test(details.definitionHash)
      ? details.definitionHash
      : undefined;
  const commit =
    details.gitCommit &&
    /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(details.gitCommit) &&
    !/^0+$/.test(details.gitCommit)
      ? details.gitCommit
      : undefined;
  return (
    <section
      data-testid="ww-run-provenance"
      className="min-w-0 space-y-1 border-t pt-2"
    >
      {!id && !digest && !commit ? (
        <p className="text-muted-foreground">
          {ts('No definition version recorded for this run.')}
        </p>
      ) : (
        <>
          <h3 className="font-medium">{ts('Definition used by this run')}</h3>
          <dl className="divide-y rounded-md border px-2">
            {id && (
              <VersionValue
                label={ts('Definition ID')}
                value={id}
                copy={ts('Copy definition ID')}
              />
            )}
            <VersionValue
              label="SHA-256"
              value={digest}
              copy={ts('Copy YAML digest')}
              fallback={ts('Not recorded')}
            />
            <VersionValue
              label={ts('Matching Git commit')}
              value={commit}
              copy={ts('Copy Git commit')}
              fallback={ts('Unconfirmed')}
            />
          </dl>
          {digest && (
            <p className="text-[11px] leading-4 text-muted-foreground">
              {ts(
                'The digest covers only the workflow YAML. External files, base settings and run inputs are excluded.'
              )}
            </p>
          )}
        </>
      )}
    </section>
  );
}
