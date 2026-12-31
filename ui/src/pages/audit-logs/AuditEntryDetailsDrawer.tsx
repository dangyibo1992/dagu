// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { components } from '@/api/v1/schema';
import { useI18n } from '@/i18n/I18nProvider';
import {
  actionLabel,
  auditMetadata,
  AuditResult,
  sourceLabels,
} from './auditPresentation';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useConfig } from '@/contexts/ConfigContext';
import { useCopyFeedback } from '@/hooks/useCopyFeedback';
import dayjs from '@/lib/dayjs';
import { cn } from '@/lib/utils';
import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { I18nText } from '@/i18n/I18nText';
import { I18nProps } from '@/i18n/I18nProps';

type AuditEntry = components['schemas']['AuditEntry'];

type AuditEntryDetailsDrawerProps = {
  entry: AuditEntry | null;
  open: boolean;
  onRelated?: (id: string) => void;
  onOpenChange: (open: boolean) => void;
};

type DetailField = {
  label: string;
  value?: string;
};

function formatDetails(details?: string): string {
  if (!details) {
    return '';
  }

  try {
    return JSON.stringify(JSON.parse(details), null, 2);
  } catch {
    return details;
  }
}

function DetailSection({
  fields,
  title,
}: {
  fields: DetailField[];
  title: string;
}) {
  return (
    <section>
      <h3 className="border-b border-border pb-2 text-xs font-medium text-muted-foreground">
        <I18nText text={title} />
      </h3>
      <dl className="mt-2 divide-y divide-border/60">
        {fields
          .filter((field) => field.value)
          .map((field) => (
            <div
              key={field.label}
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2 py-1.5"
            >
              <dt className="text-xs text-muted-foreground">
                <I18nText text={field.label} />
              </dt>
              <dd className="break-all font-mono text-xs text-foreground">
                {field.value || '—'}
              </dd>
            </div>
          ))}
      </dl>
    </section>
  );
}

export function AuditEntryDetailsDrawer({
  entry,
  open,
  onOpenChange,
  onRelated,
}: AuditEntryDetailsDrawerProps) {
  const config = useConfig();
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<'details' | 'raw'>('details');
  const { copied, copy, reset } = useCopyFeedback(1500);

  useEffect(() => {
    setActiveTab('details');
    reset();
  }, [entry?.id, reset]);

  if (!entry) {
    return null;
  }

  const { target, run, step } = auditMetadata(entry);
  const sources = sourceLabels(t);
  const source =
    entry.source && Object.prototype.hasOwnProperty.call(sources, entry.source)
      ? sources[entry.source]
      : entry.source;
  const timestamp =
    config.tzOffsetInSec !== undefined
      ? dayjs(entry.timestamp)
          .utcOffset(config.tzOffsetInSec / 60)
          .format('YYYY-MM-DD HH:mm:ss Z')
      : dayjs(entry.timestamp).format('YYYY-MM-DD HH:mm:ss Z');
  const details = formatDetails(entry.details);
  const rawEntry = JSON.stringify(entry, null, 2);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="left-auto right-0 top-0 flex h-[100dvh] max-h-[100dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden p-0 sm:w-[min(30rem,calc(100vw-2rem))] sm:rounded-l-md sm:rounded-r-none">
        <DialogHeader className="shrink-0 border-b border-border px-3 py-2 pr-14">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle className="sr-only">
                  <I18nText text={'Audit entry'} />
                </DialogTitle>
                <AuditResult value={entry.result} />
              </div>
              <DialogDescription className="text-sm font-medium break-all text-foreground">
                {actionLabel(entry.action, t)}
              </DialogDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void copy(rawEntry)}
              aria-live="polite"
            >
              {copied ? (
                <Check className="h-4 w-4" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
              {copied ? (
                <I18nText text={'Copied'} />
              ) : (
                <I18nText text={'Copy JSON'} />
              )}
            </Button>
          </div>
        </DialogHeader>

        <I18nProps>
          <div
            className="flex shrink-0 border-b border-border px-5"
            role="tablist"
            aria-label="Audit entry views"
          >
            {(['details', 'raw'] as const).map((tab) => {
              const label = tab === 'details' ? 'Details' : 'Raw JSON';
              const selected = activeTab === tab;
              return (
                <button
                  key={tab}
                  id={`audit-entry-${tab}-tab`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`audit-entry-${tab}-panel`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveTab(tab)}
                  onKeyDown={(event) => {
                    if (
                      event.key !== 'ArrowLeft' &&
                      event.key !== 'ArrowRight' &&
                      event.key !== 'Home' &&
                      event.key !== 'End'
                    ) {
                      return;
                    }

                    event.preventDefault();
                    const nextTab =
                      event.key === 'ArrowRight' || event.key === 'End'
                        ? 'raw'
                        : 'details';
                    setActiveTab(nextTab);
                    window.requestAnimationFrame(() => {
                      document
                        .getElementById(`audit-entry-${nextTab}-tab`)
                        ?.focus();
                    });
                  }}
                  className={cn(
                    'h-9 border-b-2 px-3 text-xs font-medium transition-colors',
                    selected
                      ? 'border-primary text-foreground'
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  )}
                >
                  <I18nText text={label} />
                </button>
              );
            })}
          </div>
        </I18nProps>

        {activeTab === 'details' ? (
          <div
            id="audit-entry-details-panel"
            role="tabpanel"
            aria-labelledby="audit-entry-details-tab"
            tabIndex={0}
            className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3"
          >
            <DetailSection
              title="Event"
              fields={[
                { label: 'Timestamp', value: timestamp },
                {
                  label: t('common.project'),
                  value: entry.project || entry.projectId || t('common.global'),
                },
                {
                  label: t('localAudit.actor'),
                  value: entry.username || entry.userId,
                },
                { label: 'Source', value: source },
                { label: t('localAudit.target'), value: target },
                { label: t('localAudit.run'), value: run },
                { label: t('localAudit.step'), value: step },
                { label: 'Correlation ID', value: entry.correlationId },
              ]}
            />
            {entry.correlationId && onRelated && (
              <Button
                size="sm"
                className="h-7 text-xs"
                variant="outline"
                onClick={() => onRelated(entry.correlationId!)}
              >
                {t('localAudit.related')}
              </Button>
            )}
            <DetailSection
              title="Identity & Access"
              fields={[
                { label: 'Audit ID', value: entry.id },
                { label: 'Category', value: entry.category },
                { label: 'Action', value: entry.action },
                { label: 'Resource type', value: entry.resourceType },
                { label: 'User ID', value: entry.userId },
                { label: 'Workspace', value: entry.workspace },
                { label: 'IP address', value: entry.ipAddress },
                { label: 'Surface', value: entry.surface },
                { label: 'Credential type', value: entry.credentialType },
                { label: 'Credential ID', value: entry.credentialId },
                { label: 'MCP tool', value: entry.mcpTool },
              ]}
            />{' '}
            <section>
              <h3 className="border-b border-border pb-2 text-xs font-medium text-muted-foreground">
                <I18nText text={'Details'} />
              </h3>
              {details ? (
                <pre className="mt-3 overflow-x-auto whitespace-pre-wrap break-words rounded-md border border-border bg-muted/60 p-3 font-mono text-xs leading-5 text-foreground">
                  {details}
                </pre>
              ) : (
                <p className="mt-3 text-sm text-muted-foreground">
                  <I18nText text={'No additional details.'} />
                </p>
              )}
            </section>
          </div>
        ) : (
          <div
            id="audit-entry-raw-panel"
            role="tabpanel"
            aria-labelledby="audit-entry-raw-tab"
            tabIndex={0}
            className="min-h-0 flex-1 overflow-auto bg-muted/30 p-5"
          >
            <pre className="whitespace-pre-wrap break-words rounded-md border border-border bg-background p-4 font-mono text-xs leading-5 text-foreground">
              {rawEntry}
            </pre>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
