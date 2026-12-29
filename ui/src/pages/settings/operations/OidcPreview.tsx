// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useRef, useState } from 'react';
import { CircleCheck, CircleX, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/i18n/I18nProvider';
import { getAuthHeaders } from '@/lib/authHeaders';
import { type Grant, useRoleLabel } from './RoleGrants';
import { actions, levels, type Definition } from './Roles';

const reasons = {
  unmatched: 'No matching rule.',
  invalidBinding: 'This binding requires an active local account.',
  bindingConflict:
    'The assignment must match the local account’s built-in role.',
  disabled: 'This SSO account is disabled.',
  accessConflict:
    'The role conflicts with existing workspace or project access.',
};
type Decision = {
  bound: boolean;
  rules?: number[];
  denial?: keyof typeof reasons;
  role?: string;
  permissions?: string[];
};

type Props = {
  basePath: string;
  revision: number;
  policy: {
    issuer: string;
    accounts: Record<string, string>;
    grants: Grant[];
  } | null;
  custom: Definition[];
  savedEnabled?: boolean;
  disabled: boolean;
  onStale: () => void;
};

export function OidcPreview({
  basePath,
  revision,
  policy,
  custom,
  savedEnabled,
  disabled,
  onStale,
}: Props) {
  const { ts } = useI18n();
  const roleLabel = useRoleLabel(custom);
  const [subject, setSubject] = useState('');
  const [groups, setGroups] = useState('');
  const [answer, setAnswer] = useState<{ body: string; decision: Decision }>();
  const [error, setError] = useState<'failed' | 'invalid'>();
  const [pending, setPending] = useState(false);
  const active = useRef<AbortController | null>(null);
  const body =
    policy &&
    JSON.stringify({
      revision,
      ...policy,
      subject,
      groups: groups.split('\n').filter((group) => group.trim() !== ''),
    });

  // A late response must never be shown against a different set of rules.
  useEffect(() => {
    setAnswer(undefined);
    setError(undefined);
    setPending(false);
    return () => active.current?.abort();
  }, [body, disabled]);

  async function preview() {
    if (disabled || pending || !subject.trim()) return;
    if (!body || !policy) {
      setError('invalid');
      return;
    }
    setPending(true);
    setAnswer(undefined);
    setError(undefined);
    const controller = new AbortController();
    active.current = controller;
    try {
      const response = await fetch(basePath + '/ops-settings/oidc/preview', {
        method: 'POST',
        headers: getAuthHeaders(),
        body,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (response.status === 409) {
        onStale();
        return;
      }
      if (response.status === 400) {
        setError('invalid');
        return;
      }
      if (!response.ok) throw new Error();
      const decision = (await response.json()) as Decision;
      if (controller.signal.aborted) return;
      if (
        typeof decision.bound !== 'boolean' ||
        (decision.denial
          ? !Object.keys(reasons).includes(decision.denial)
          : !levels.includes(decision.role ?? '')) ||
        (decision.rules &&
          (!Array.isArray(decision.rules) ||
            !decision.rules.every(
              (i) => Number.isInteger(i) && policy.grants[i]
            ))) ||
        (decision.permissions &&
          (!Array.isArray(decision.permissions) ||
            !decision.permissions.every((p) =>
              Object.keys(actions).includes(p)
            )))
      )
        throw new Error();
      setAnswer({ body, decision });
    } catch {
      if (!controller.signal.aborted) setError('failed');
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }

  const result =
    !disabled && answer?.body === body ? answer?.decision : undefined;
  const Mark = result?.denial ? CircleX : CircleCheck;
  return (
    <form
      className="mt-4 min-w-0 space-y-3 border-t pt-4 text-xs"
      aria-label={ts('Access preview')}
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        void preview();
      }}
    >
      <div className="space-y-1">
        <h4 className="flex items-center gap-1.5 text-sm font-semibold">
          <ShieldCheck aria-hidden className="size-4" />
          {ts('Access preview')}
        </h4>
        <p className="text-muted-foreground">
          {savedEnabled !== true && (
            <span className="mr-1 font-medium text-foreground">
              {ts(
                savedEnabled === false
                  ? 'Saved OIDC sign-in is disabled.'
                  : 'No OIDC settings saved.'
              )}
            </span>
          )}
          {ts(
            'Checks the draft against saved roles. No sign-in, account creation or changes. Project and server restrictions still apply.'
          )}
        </p>
      </div>
      <fieldset
        disabled={disabled}
        className="grid min-w-0 items-start gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
      >
        <label className="min-w-0 space-y-1.5 font-medium">
          <span>{ts('Sample subject (sub)')}</span>
          <Input
            className="h-8 font-mono text-xs"
            value={subject}
            spellCheck={false}
            onChange={(e) => setSubject(e.target.value)}
          />
        </label>
        <label className="min-w-0 space-y-1.5 font-medium">
          <span>{ts('Groups (one per line)')}</span>
          <Textarea
            className="min-h-8 resize-y overflow-auto py-1.5 font-mono text-xs"
            rows={2}
            value={groups}
            spellCheck={false}
            onChange={(e) => setGroups(e.target.value)}
          />
        </label>
        <Button
          variant="outline"
          size="sm"
          type="submit"
          disabled={pending || !subject.trim()}
          className="justify-self-start lg:mt-[22px]"
        >
          {ts(pending ? 'Checking access…' : 'Preview access')}
        </Button>
      </fieldset>
      {error && (
        <p role="alert" className="text-destructive">
          {ts(
            error === 'invalid'
              ? 'Check the rules and local account mappings for missing or duplicate entries.'
              : 'Could not preview access. Check your session and try again.'
          )}
        </p>
      )}
      <div role="status" aria-live="polite" className="empty:hidden">
        {result && policy && (
          <div className="space-y-2 rounded-md border bg-muted/30 p-3 [overflow-wrap:anywhere]">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="inline-flex items-center gap-1.5 font-semibold">
                <Mark
                  aria-hidden
                  className={
                    result.denial ? 'size-4 text-destructive' : 'size-4'
                  }
                />
                {ts(
                  result.denial
                    ? 'Policy denies access'
                    : 'Policy allows access'
                )}
              </strong>
              <span className="text-muted-foreground">
                {ts(
                  result.bound ? 'Local account binding' : 'No local binding'
                )}
              </span>
              {!result.denial && !result.rules?.length && result.role && (
                <span>{roleLabel(result.role)}</span>
              )}
            </div>
            {result.denial && <p>{ts(reasons[result.denial])}</p>}
            {result.rules?.map((index) => {
              const rule = policy.grants[index]!;
              return (
                <p key={index}>
                  {ts(rule.kind === 'user' ? 'User' : 'Group')} ·{' '}
                  <bdi>{rule.name}</bdi> →{' '}
                  <bdi className="font-medium">{roleLabel(rule.role)}</bdi>
                </p>
              );
            })}
            {!result.denial && !!result.permissions?.length && (
              <div className="flex flex-wrap gap-1.5">
                {result.permissions.map((p) => (
                  <span
                    key={p}
                    className="rounded border bg-background px-1.5 py-1"
                  >
                    {ts(actions[p] ?? p)}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </form>
  );
}
