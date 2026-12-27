// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  type components,
  WebhookAuthMode,
  WebhookHMACEnforcementMode,
} from '@/api/v1/schema';
import { EmptyState } from '@/components/PageStates';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import ConfirmModal from '@/components/ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useCanManageWebhooks } from '@/contexts/AuthContext';
import { useConfig } from '@/contexts/ConfigContext';
import { useRequestProject } from '@/contexts/ProjectContext';
import { useCopyFeedback } from '@/hooks/useCopyFeedback';
import { useI18n } from '@/i18n/I18nProvider';
import { getSessionHeaders } from '@/lib/authHeaders';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  MoreHorizontal,
  RefreshCw,
  Search,
  Trash2,
  Webhook,
} from 'lucide-react';
import { useContext, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

type WebhookDetails = components['schemas']['WebhookDetails'];
type Pending = { action: Action; name: string };
type Action = 'enable' | 'disable' | 'regenerate' | 'delete';

const authLabels = {
  [WebhookAuthMode.token_and_hmac]: 'Token + HMAC',
  [WebhookAuthMode.hmac_only]: 'HMAC only',
  [WebhookAuthMode.token_only]: 'Token only',
};
const filters = [
  ['all', 'All'],
  ['enabled', 'Enabled'],
  ['disabled', 'Disabled'],
  ['unused', 'Never triggered'],
] as const;
type Filter = (typeof filters)[number][0];

export default function WebhooksPage() {
  const { ts } = useI18n();
  const { setTitle, selectedRemoteNode } = useContext(AppBarContext);
  const project = useRequestProject();
  const allowed = useCanManageWebhooks();
  useEffect(() => {
    setTitle(ts('Webhooks'));
  }, [setTitle, ts]);
  if (!allowed)
    return (
      <p className="p-6 text-center text-muted-foreground">
        {ts('You do not have permission to access this page.')}
      </p>
    );
  const query = new URLSearchParams({
    remoteNode: selectedRemoteNode || 'local',
  });
  if (project) query.set('project', project);
  // Old lists, pending confirmations and one-time secrets belong to their scope.
  return <WebhookList key={query.toString()} query={query.toString()} />;
}

function WebhookList({ query }: { query: string }) {
  const { ts } = useI18n();
  const { apiURL } = useConfig();
  const [webhooks, setWebhooks] = useState<WebhookDetails[]>([]);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [pending, setPending] = useState<Pending>();
  const [saving, setSaving] = useState(false);
  const [token, setToken] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`${apiURL}/webhooks?${query}`, {
          headers: getSessionHeaders(),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) setWebhooks(data.webhooks ?? []);
      } catch {
        if (!controller.signal.aborted) {
          setWebhooks([]);
          setError('The webhooks could not be read.');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [apiURL, query, revision]);
  function refresh() {
    setError(undefined);
    setLoading(true);
    setRevision((n) => n + 1);
  }
  async function confirm() {
    if (!pending || saving) return;
    setSaving(true);
    const { action, name } = pending;
    const toggle = action === 'enable' || action === 'disable';
    const suffix = toggle
      ? '/toggle'
      : action === 'regenerate'
        ? '/regenerate'
        : '';
    try {
      const response = await fetch(
        `${apiURL}/dags/${encodeURIComponent(name)}/webhook${suffix}?${query}`,
        {
          method: action === 'delete' ? 'DELETE' : 'POST',
          headers: {
            ...getSessionHeaders(),
            'Content-Type': 'application/json',
          },
          body: toggle
            ? JSON.stringify({ enabled: action === 'enable' })
            : undefined,
        }
      );
      if (!response.ok) throw new Error();
      if (action === 'regenerate') {
        const data = await response.json();
        if (typeof data.token !== 'string' || !data.token) throw new Error();
        setToken(data.token);
      }
      refresh();
    } catch {
      setError(
        action === 'regenerate'
          ? 'The new token was not received. Check the webhook before regenerating it again.'
          : 'The webhook change could not be confirmed. Refresh and check the workflow before retrying.'
      );
    } finally {
      setSaving(false);
      setPending(undefined);
    }
  }
  const needle = search.trim().toLowerCase();
  const matches = webhooks.filter(
    (w) =>
      !needle ||
      [w.dagName, ...w.profileSelection.allowedProfiles].some((name) =>
        name.toLowerCase().includes(needle)
      )
  );
  const counts = { all: matches.length, enabled: 0, disabled: 0, unused: 0 };
  for (const w of matches) {
    counts[w.enabled ? 'enabled' : 'disabled']++;
    if (!w.lastUsedAt) counts.unused++;
  }
  const rows = matches.filter(
    (w) =>
      filter === 'all' ||
      (filter === 'unused'
        ? !w.lastUsedAt
        : w.enabled === (filter === 'enabled'))
  );
  return (
    <div className="@container flex min-w-0 flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            {ts('Webhooks')}
          </h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {ts('Manage webhooks across all workflows')}
          </p>
        </div>
        {!error && (
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={ts('Refresh')}
            disabled={loading || saving}
            onClick={refresh}
          >
            <RefreshCw />
          </Button>
        )}
      </div>
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border bg-card p-3 text-xs"
        >
          {ts(error)}
          <Button size="xs" onClick={refresh}>
            {ts('Refresh')}
          </Button>
        </div>
      )}
      {webhooks.length > 0 ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative min-w-0 flex-1 basis-56 @3xl:max-w-sm">
              <Search
                aria-hidden
                className="absolute left-2.5 top-2 size-4 text-muted-foreground"
              />
              <Input
                ref={input}
                type="search"
                className="h-8 pl-8 text-xs"
                data-testid="webhook-search"
                placeholder={ts('Search workflows or profiles')}
                aria-label={ts('Search workflows or profiles')}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            <div
              role="group"
              aria-label={ts('Status')}
              className="flex flex-wrap gap-1"
            >
              {filters.map(([key, label]) => (
                <Button
                  key={key}
                  data-testid={'webhook-filter-' + key}
                  aria-pressed={key === filter}
                  size="xs"
                  variant="ghost"
                  className="aria-pressed:bg-foreground aria-pressed:text-background"
                  onClick={() => setFilter(key)}
                >
                  {ts(label)}{' '}
                  <span className="tabular-nums">{counts[key]}</span>
                </Button>
              ))}
            </div>
          </div>
          {rows.length === 0 ? (
            <EmptyState
              icon={<Search />}
              title={ts('No matching webhooks')}
              action={
                <Button
                  size="sm"
                  onClick={() => {
                    setSearch('');
                    setFilter('all');
                    input.current?.focus();
                  }}
                >
                  {ts('Clear filters')}
                </Button>
              }
            />
          ) : (
            <WebhookTable
              rows={rows}
              loading={loading}
              disabled={saving || loading || !!error}
              onAction={setPending}
            />
          )}
        </>
      ) : loading ? (
        <div role="status" className="p-3 text-xs text-muted-foreground">
          {ts('Loading webhooks...')}
        </div>
      ) : (
        !error && (
          <EmptyState
            icon={<Webhook />}
            title={ts('No webhooks yet')}
            description={ts(
              "Create a webhook from a workflow's Webhook tab to trigger it over HTTP."
            )}
            action={
              <Button asChild variant="outline">
                <Link to="/dags">{ts('Go to Workflows')}</Link>
              </Button>
            }
          />
        )
      )}
      {pending && (
        <ConfirmChange
          pending={pending}
          saving={saving}
          onClose={() => setPending(undefined)}
          confirm={confirm}
        />
      )}
      {token && <NewToken token={token} close={() => setToken(undefined)} />}
    </div>
  );
}

function NewToken({ token, close }: { token: string; close: () => void }) {
  const { ts } = useI18n();
  const [visible, setVisible] = useState(false);
  const { copy, copied } = useCopyFeedback();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{ts('Token Regenerated')}</DialogTitle>
          <DialogDescription>
            {ts("Copy this token now. You won't be able to see it again!")}
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 break-all rounded-md bg-muted p-2 text-sm">
            {visible ? token : '••••••••'}
          </code>
          <Button
            variant="outline"
            size="icon"
            aria-label={ts(
              visible ? 'Hide webhook token' : 'Show webhook token'
            )}
            onClick={() => setVisible(!visible)}
          >
            {visible ? <EyeOff /> : <Eye />}
          </Button>
          <Button
            variant="outline"
            size="icon"
            aria-label={ts(copied ? 'Copied' : 'Copy webhook token')}
            onClick={() => void copy(token)}
          >
            {copied ? <Check /> : <Copy />}
          </Button>
        </div>
        <DialogFooter>
          <Button onClick={close}>{ts('Done')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ConfirmChange({
  pending,
  saving,
  onClose,
  confirm,
}: {
  pending: Pending;
  saving: boolean;
  onClose: () => void;
  confirm: () => void;
}) {
  const { ts } = useI18n();
  return (
    <ConfirmModal
      visible
      title={ts(
        {
          enable: 'Enable Webhook',
          disable: 'Disable Webhook',
          regenerate: 'Regenerate token',
          delete: 'Delete Webhook',
        }[pending.action]
      )}
      buttonText={ts(
        {
          enable: 'Enable',
          disable: 'Disable',
          regenerate: 'Regenerate',
          delete: 'Delete',
        }[pending.action]
      )}
      initialFocus="cancel"
      submitOnEnter={false}
      submitDisabled={saving}
      cancelDisabled={saving}
      dismissModal={() => {
        if (!saving) onClose();
      }}
      onSubmit={confirm}
    >
      <p className="[overflow-wrap:anywhere]">
        {pending.action === 'regenerate'
          ? ts(
              'Regenerate the token for "{name}"? The old token will immediately stop working.',
              { name: pending.name }
            )
          : pending.action === 'delete'
            ? ts(
                'Are you sure you want to delete the webhook for "{name}"? Any applications using this token will immediately lose access.',
                { name: pending.name }
              )
            : ts(
                'Are you sure you want to {action} the webhook for "{name}"?',
                { action: ts(pending.action), name: pending.name }
              )}
      </p>
    </ConfirmModal>
  );
}

function WebhookTable({
  rows,
  loading,
  disabled,
  onAction,
}: {
  rows: WebhookDetails[];
  loading: boolean;
  disabled: boolean;
  onAction: (value: Pending) => void;
}) {
  const { ts, locale } = useI18n();
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: 'short',
    timeStyle: 'short',
  });
  const stamp = (value: string) =>
    Number.isFinite(Date.parse(value))
      ? date.format(new Date(value))
      : ts('Unknown');
  return (
    <Table aria-busy={loading} className="block @4xl:table">
      <TableHeader className="sr-only @4xl:not-sr-only">
        <TableRow>
          {[
            'Workflow',
            'Status',
            'Auth',
            'Profiles',
            'Created',
            'Last Triggered',
          ].map((label) => (
            <TableHead key={label}>{ts(label)}</TableHead>
          ))}
          <TableHead>
            <span className="sr-only">{ts('Actions')}</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className="block @4xl:table-row-group">
        {rows.map((w) => {
          const target =
            '/dags/' + encodeURIComponent(w.dagName) + '?panel=webhook';
          const profiles = w.profileSelection.allowedProfiles;
          const act = (action: Action) => onAction({ action, name: w.dagName });
          return (
            <TableRow
              key={w.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-y-1 p-3 @4xl:table-row [&_td]:p-0 [&_td]:text-xs @4xl:[&_td]:px-3 @4xl:[&_td]:py-2"
            >
              <TableCell className="min-w-0 @4xl:max-w-56">
                <Link
                  to={target}
                  className="inline-flex max-w-full items-center gap-1.5 font-medium [overflow-wrap:anywhere] hover:underline"
                >
                  <Webhook
                    aria-hidden
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                  <bdi>{w.dagName}</bdi>
                </Link>
                {w.authMode !== WebhookAuthMode.hmac_only &&
                  !!w.tokenPrefix &&
                  /^[a-zA-Z0-9_-]{1,8}$/.test(w.tokenPrefix) && (
                    <code className="block text-[11px] text-muted-foreground">
                      {w.tokenPrefix}…
                    </code>
                  )}
              </TableCell>
              <TableCell className="col-span-2">
                <div className="flex items-center gap-2">
                  <Switch
                    aria-label={ts('Enable webhook for {name}', {
                      name: w.dagName,
                    })}
                    checked={w.enabled}
                    disabled={disabled}
                    onCheckedChange={(enabled) =>
                      act(enabled ? 'enable' : 'disable')
                    }
                  />
                  <span>{ts(w.enabled ? 'Enabled' : 'Disabled')}</span>
                </div>
              </TableCell>
              <TableCell className="col-span-2">
                <div className="flex flex-wrap items-center gap-1">
                  <Badge
                    variant="outline"
                    className="h-auto min-h-5 whitespace-normal"
                  >
                    {ts(authLabels[w.authMode] ?? 'Unknown')}
                  </Badge>
                  {w.authMode === WebhookAuthMode.token_and_hmac &&
                    w.hmac.enforcementMode ===
                      WebhookHMACEnforcementMode.observe && (
                      <span className="text-[11px] text-muted-foreground">
                        {ts('Observe mode')}
                      </span>
                    )}
                </div>
              </TableCell>
              <TableCell className="col-span-2 min-w-0 [overflow-wrap:anywhere] @4xl:max-w-44">
                <span className="mr-1.5 text-muted-foreground @4xl:hidden">
                  {ts('Profiles')}
                </span>
                {profiles.length === 0 ? (
                  ts('Default only')
                ) : (
                  <bdi>{profiles.join(', ')}</bdi>
                )}
              </TableCell>
              <TableCell className="col-span-2 tabular-nums text-muted-foreground">
                <span className="mr-1.5 @4xl:hidden">{ts('Created')}</span>
                {stamp(w.createdAt)}
              </TableCell>
              <TableCell className="col-span-2 tabular-nums text-muted-foreground">
                <span className="mr-1.5 @4xl:hidden">
                  {ts('Last Triggered')}
                </span>
                {w.lastUsedAt ? stamp(w.lastUsedAt) : ts('Never')}
              </TableCell>
              <TableCell className="col-start-2 row-start-1 text-right">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      disabled={disabled}
                      aria-label={ts('Webhook actions for {name}', {
                        name: w.dagName,
                      })}
                    >
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem asChild>
                      <Link to={target}>
                        <ExternalLink />
                        {ts('View DAG')}
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => act('regenerate')}>
                      <RefreshCw />
                      {ts('Regenerate token')}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => act('delete')}
                      className="text-destructive"
                    >
                      <Trash2 />
                      {ts('Delete')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
