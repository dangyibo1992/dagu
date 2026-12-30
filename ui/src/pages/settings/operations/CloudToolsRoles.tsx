// SPDX-License-Identifier: GPL-3.0-or-later
import { Check, Copy } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { RefreshButton } from '@/components/ui/refresh-button';
import { useI18n } from '@/i18n/I18nProvider';
import { getAuthHeaders } from '@/lib/authHeaders';
import { copyText } from '@/lib/clipboard';

type Props = {
  basePath: string;
  revision: number;
  url: string;
  enabled: boolean;
  autoLoad: boolean;
  disabled: boolean;
  onStale: () => void;
};

type CloudRole = {
  id: string;
  name: string;
  description?: string;
  maxDurationSeconds: number;
};

function isCloudRole(role: unknown): role is CloudRole {
  if (!role || typeof role !== 'object') return false;
  const row = role as Partial<CloudRole>;
  return (
    typeof row.id === 'string' &&
    row.id.trim() !== '' &&
    typeof row.name === 'string' &&
    (row.description === undefined || typeof row.description === 'string') &&
    typeof row.maxDurationSeconds === 'number' &&
    Number.isSafeInteger(row.maxDurationSeconds) &&
    row.maxDurationSeconds > 0
  );
}

function lifetime(seconds: number, locale: string) {
  const divisor = seconds % 3600 === 0 ? 3600 : seconds % 60 === 0 ? 60 : 1;
  const unit = divisor === 3600 ? 'hour' : divisor === 60 ? 'minute' : 'second';
  return new Intl.NumberFormat(locale, { style: 'unit', unit }).format(
    seconds / divisor
  );
}

export function CloudToolsRoles({
  basePath,
  revision,
  url,
  enabled,
  autoLoad,
  disabled,
  onStale,
}: Props) {
  const { ts, locale } = useI18n();
  const [roles, setRoles] = useState<CloudRole[]>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copy, setCopy] = useState<{ id: string; ok: boolean }>();
  const active = useRef<AbortController | null>(null);
  const attempted = useRef(false);

  useEffect(() => {
    attempted.current = false;
    setRoles(undefined);
    setLoading(false);
    setError('');
    setCopy(undefined);
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [basePath, revision, url]);

  const load = useCallback(async () => {
    if (disabled || !url.trim() || active.current) return;
    attempted.current = true;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setLoading(true);
    setError('');
    setCopy(undefined);
    try {
      const response = await fetch(basePath + '/ops-settings/test', {
        method: 'POST',
        headers: getAuthHeaders(),
        signal,
        body: JSON.stringify({
          revision,
          item: {
            kind: 'cloudtools_oidc',
            enabled,
            fields: { url },
            secrets: {},
          },
        }),
      });
      if (signal.aborted) return;
      if (response.status === 409) {
        setError('Settings changed. Reload before editing.');
        onStale();
        return;
      }
      if (response.status === 400) {
        setError(
          'CloudTools OIDC requires an HTTPS service origin without a path, credentials, query or fragment'
        );
        return;
      }
      if (!response.ok) throw new Error();
      const payload = await response.json().catch(() => null);
      if (signal.aborted) return;
      if (!Array.isArray(payload?.roles) || !payload.roles.every(isCloudRole)) {
        setError('Invalid CloudTools role list.');
        return;
      }
      setRoles(payload.roles);
    } catch {
      if (!signal.aborted) {
        setError(
          'Could not load CloudTools roles. Check the service URL, projected token and role trust.'
        );
      }
    } finally {
      if (!signal.aborted) {
        active.current = null;
        setLoading(false);
      }
    }
  }, [basePath, revision, url, enabled, disabled, onStale]);

  useEffect(() => {
    if (!autoLoad || disabled || attempted.current) return;
    // Discovery writes an audit event. Skip React's initial StrictMode probe.
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [autoLoad, disabled, load]);

  useEffect(() => {
    if (!copy) return;
    const timer = setTimeout(() => setCopy(undefined), 2500);
    return () => clearTimeout(timer);
  }, [copy]);

  async function copyExample(id: string) {
    const example = `cloudtools: { role: ${JSON.stringify(id)} }`;
    const ok = await copyText(example).catch(() => false);
    setCopy({ id, ok });
  }

  return (
    <section
      aria-label={ts('Available roles')}
      className="min-w-0 border-t pt-2"
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-medium">
          {ts('Available roles')}
          {roles && (
            <span className="ml-2 text-xs tabular-nums text-muted-foreground">
              {roles.length}
            </span>
          )}
        </h4>
        <RefreshButton
          className="size-7 border-transparent bg-transparent text-muted-foreground shadow-none hover:border-transparent hover:text-foreground"
          description={ts('Refresh roles')}
          disabled={disabled || !url.trim()}
          isLoading={loading}
          onRefresh={load}
        />
      </div>
      <div role="status" className="text-xs text-muted-foreground">
        {loading
          ? ts('Loading roles…')
          : !error && roles?.length === 0
            ? ts('No roles available.')
            : null}
        {copy?.ok && <span className="sr-only">{ts('Copied')}</span>}
      </div>
      {error && (
        <p role="alert" className="py-1 text-xs text-destructive">
          {ts(error)} {roles && ts('Refresh failed. Showing previous results.')}
        </p>
      )}
      {copy && !copy.ok && (
        <p role="alert" className="py-1 text-xs text-destructive">
          {ts('Could not copy the example.')}
        </p>
      )}
      {!!roles?.length && (
        <ul className="divide-y">
          {roles.map((role) => {
            const label = ts('Copy usage example for {role}', {
              role: role.id,
            });
            const copied = copy?.ok && copy.id === role.id;
            return (
              <li
                key={role.id}
                className="flex min-w-0 items-center gap-2 py-2 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-0.5 [overflow-wrap:anywhere]">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    {role.name && role.name !== role.id && (
                      <span className="text-sm font-medium">{role.name}</span>
                    )}
                    <code>{role.id}</code>
                  </div>
                  {role.description && (
                    <p
                      className="line-clamp-2 text-muted-foreground"
                      title={role.description}
                    >
                      {role.description}
                    </p>
                  )}
                </div>
                <span
                  className="tabular-nums text-muted-foreground"
                  title={ts('Maximum lifetime')}
                >
                  <span className="sr-only">{ts('Maximum lifetime')} </span>
                  {lifetime(role.maxDurationSeconds, locale)}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={label}
                  title={copied ? ts('Copied') : label}
                  disabled={disabled}
                  onClick={() => void copyExample(role.id)}
                >
                  {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
