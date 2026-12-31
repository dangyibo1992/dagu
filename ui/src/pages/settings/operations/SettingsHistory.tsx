// SPDX-License-Identifier: GPL-3.0-or-later

import { ChevronRight, Search } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FieldSelect } from '@/components/ui/field-select';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useConfig } from '@/contexts/ConfigContext';
import { useI18n } from '@/i18n/I18nProvider';
import dayjs from '@/lib/dayjs';
import {
  actionLabel,
  AuditResult,
  sourceLabels,
} from '@/pages/audit-logs/auditPresentation';

export type SettingsEvent = {
  at: string;
  actor: string;
  action: string;
  kind: string;
  changes?: string;
  source?: string;
  correlationId?: string;
};

const otherActions = new Map([
  ['calendar_create', 'Create'],
  ['calendar_update', 'Update'],
  ['calendar_delete', 'Delete'],
  ['enable', 'Enable'],
  ['disable', 'Disable'],
]);

export function SettingsHistory({
  events,
  providers,
}: {
  events: SettingsEvent[];
  providers: readonly { kind: string; name: string }[];
}) {
  const { t, ts } = useI18n();
  const offset = useConfig()?.tzOffsetInSec;
  const [query, setQuery] = useState('');
  const [result, setResult] = useState('');
  const [period, setPeriod] = useState('');
  const [selected, setSelected] = useState<SettingsEvent | null>(null);
  if (!events.length) {
    return (
      <p className="text-sm text-muted-foreground">
        {ts('No settings changes.')}
      </p>
    );
  }
  const source = new Map(Object.entries(sourceLabels(t)));
  const names = new Map(providers.map((p) => [p.kind, ts(p.name)]));
  const term = query.trim().toLowerCase();
  const cutoff = Date.now() - Number(period) * 3600000;
  const visible = events.flatMap((event) => {
    const stamp = Date.parse(event.at);
    if (period && !(stamp >= cutoff)) return [];
    const outcome = event.action === 'test_failed' ? 'failed' : 'succeeded';
    if (result && result !== outcome) return [];
    const other = otherActions.get(event.action);
    const action = other
      ? ts(other)
      : actionLabel(
          'settings_' +
            (event.action === 'test_failed' ? 'test' : event.action),
          t
        );
    const setting = other ? event.kind : names.get(event.kind) || event.kind;
    const localTime =
      offset === undefined ? dayjs(stamp) : dayjs(stamp).utcOffset(offset / 60);
    const date = Number.isFinite(stamp)
      ? localTime.format('YYYY-MM-DD HH:mm:ss')
      : event.at;
    if (
      ![
        event.actor,
        event.kind,
        event.action,
        event.at,
        date,
        action,
        setting,
        event.correlationId,
      ].some((v) => v?.toLowerCase().includes(term))
    )
      return [];
    return [
      {
        event,
        outcome,
        action,
        setting,
        date,
        channel: event.source ? source.get(event.source) || event.source : '—',
      },
    ];
  });
  const detail = visible.find((r) => r.event === selected);
  const filter = ts('Filter by actor, action or setting');
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{ts('Settings history')}</h3>
        <span className="text-xs text-muted-foreground">
          {t('common.global')}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-[1_1_14rem]">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-2.5 top-2 size-4 text-muted-foreground"
          />
          <Input
            type="search"
            className="h-8 pl-8 text-xs"
            placeholder={filter}
            aria-label={filter}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <FieldSelect
          className="h-8 w-auto max-w-full text-xs"
          aria-label={ts('Time range')}
          value={period}
          onValueChange={setPeriod}
          options={[
            { value: '', label: t('localAudit.allTime') },
            { value: '1', label: t('localAudit.hour') },
            { value: '24', label: ts('Last 24 hours') },
            { value: '168', label: ts('Last 7 days') },
          ]}
        />
        <FieldSelect
          className="h-8 w-auto max-w-full text-xs"
          aria-label={ts('Result')}
          value={result}
          onValueChange={setResult}
          options={[
            { value: '', label: ts('All Results') },
            { value: 'succeeded', label: ts('Succeeded') },
            { value: 'failed', label: ts('Failed') },
          ]}
        />
      </div>
      {visible.length > 0 && (
        <Table className="text-xs [overflow-wrap:anywhere] max-sm:[&_tbody_tr]:grid max-sm:[&_tbody_tr]:grid-cols-[1fr_1fr_auto] [&_td]:py-1">
          <TableHeader className="bg-muted/40 max-sm:sr-only">
            <TableRow>
              {[
                ts('Time'),
                ts('Actor'),
                ts('Action'),
                ts('Setting'),
                ts('Source'),
                ts('Result'),
              ].map((label) => (
                <TableHead className="h-8 text-xs" key={label}>
                  {label}
                </TableHead>
              ))}
              <TableHead className="w-8">
                <span className="sr-only">{ts('Details')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map(
              ({ event, action, setting, date, channel, outcome }, index) => (
                <TableRow
                  key={event.correlationId || event.at + '-' + index}
                  className="cursor-pointer"
                  onClick={() => setSelected(event)}
                >
                  <TableCell className="tabular-nums text-muted-foreground">
                    <time dateTime={event.at}>{date}</time>
                  </TableCell>
                  <TableCell>{event.actor}</TableCell>
                  <TableCell>{action}</TableCell>
                  <TableCell>{setting || '—'}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {channel}
                  </TableCell>
                  <TableCell>
                    <AuditResult value={outcome} />
                  </TableCell>
                  <TableCell className="max-sm:col-start-3 max-sm:row-start-1 max-sm:row-span-3 max-sm:self-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-7"
                      aria-label={t('localAudit.details', { action })}
                    >
                      <ChevronRight aria-hidden className="size-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              )
            )}
          </TableBody>
        </Table>
      )}
      <p role="status" className="text-xs tabular-nums text-muted-foreground">
        {visible.length
          ? visible.length + ' / ' + events.length
          : ts('No matches')}
      </p>
      <Dialog
        open={!!detail}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        {detail && (
          <DialogContent className="left-auto right-0 top-0 flex h-[100dvh] max-h-[100dvh] w-full translate-x-0 translate-y-0 flex-col overflow-y-auto p-4 sm:max-w-md sm:rounded-r-none">
            <DialogHeader>
              <DialogTitle>{detail.action}</DialogTitle>
              <DialogDescription>{detail.event.at}</DialogDescription>
            </DialogHeader>
            <AuditResult value={detail.outcome} />
            <dl className="grid grid-cols-[auto_1fr] gap-3 border-y py-3 text-xs [overflow-wrap:anywhere] [&_dt]:text-muted-foreground">
              <dt>{ts('Actor')}</dt>
              <dd>{detail.event.actor}</dd>
              <dt>{ts('Source')}</dt>
              <dd>{detail.channel}</dd>
              <dt>{ts('Setting')}</dt>
              <dd>{detail.setting}</dd>
              {detail.event.correlationId && (
                <>
                  <dt>{ts('Correlation ID')}</dt>
                  <dd className="font-mono">{detail.event.correlationId}</dd>
                </>
              )}
            </dl>
            {detail.event.changes && (
              <>
                <h4 className="text-sm font-medium">{t('calendar.diff')}</h4>
                <pre className="whitespace-pre-wrap break-all text-xs">
                  {detail.event.changes}
                </pre>
              </>
            )}
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
