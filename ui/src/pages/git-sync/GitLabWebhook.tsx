// SPDX-License-Identifier: GPL-3.0-or-later

import {
  AlertCircle,
  Check,
  Copy,
  FolderGit2,
  GitBranch,
  Webhook,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FieldSelect } from '@/components/ui/field-select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useConfig } from '@/contexts/ConfigContext';
import { useI18n } from '@/i18n/I18nProvider';
import { getAuthHeaders } from '@/lib/authHeaders';
import { copyText } from '@/lib/clipboard';

type Binding = {
  enabled: boolean;
  gitlabProjectId: number;
  secretRef: string;
  secretRefs: string[];
  callback: string;
  branch: string;
  target: string;
  revision: number;
};

type Props = {
  project: string;
  sourceId: string;
  repository: string;
  branch: string;
};

export function GitLabWebhook({
  project,
  sourceId,
  repository,
  branch,
}: Props) {
  const config = useConfig();
  const { ts } = useI18n();
  const [open, setOpen] = useState(false);
  const [attempt, reload] = useState(0);
  const [settings, setSettings] = useState<Binding>();
  const [enabled, setEnabled] = useState(false);
  const [id, setID] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const url = `${config?.basePath || ''}/ops-settings/gitlab-push?${new URLSearchParams({ project, sourceId })}`;
  const apply = (result: Binding) => {
    setSettings(result);
    setEnabled(result.enabled);
    setID(String(result.gitlabProjectId || ''));
    setSecret(result.secretRef);
  };
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setSettings(undefined);
    setError('');
    setSaved(false);
    setCopied(false);
    void (async () => {
      try {
        const res = await fetch(url, {
          headers: getAuthHeaders(),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error();
        const result: Binding = await res.json();
        if (!controller.signal.aborted) {
          if (result.branch !== branch)
            setError(ts('Repository changed. Refresh Git Sync.'));
          else apply(result);
        }
      } catch {
        if (!controller.signal.aborted)
          setError(ts('Cannot load webhook settings.'));
      }
    })();
    return () => controller.abort();
  }, [open, url, branch, attempt, ts]);

  if (config?.authMode !== 'builtin') return null;
  const dirty =
    settings &&
    (enabled !== settings.enabled ||
      id !== String(settings.gitlabProjectId || '') ||
      secret !== settings.secretRef);
  const callback = settings?.callback
    ? settings.callback.startsWith('/')
      ? new URL(settings.callback, document.baseURI).href
      : settings.callback
    : '';
  const edit = () => {
    setError('');
    setCopied(false);
    setSaved(false);
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!settings || !dirty || busy) return;
    if (
      enabled &&
      (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))
    ) {
      setError(ts('Enter a valid GitLab project ID.'));
      return;
    }
    if (enabled && !settings.secretRefs.includes(secret)) {
      setError(ts('Choose an active Dagu secret.'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await fetch(url, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          revision: settings.revision,
          target: settings.target,
          enabled,
          gitlabProjectId: enabled ? Number(id) : 0,
          secretRef: enabled ? secret : '',
        }),
      });
      if (res.status === 409) {
        setError(ts('Settings changed. Reopen this dialog.'));
        return;
      }
      if (res.status === 422) {
        setError(ts('Choose an active Dagu secret.'));
        return;
      }
      if (!res.ok) throw new Error();
      apply(await res.json());
      setSaved(true);
    } catch {
      setError(ts('Cannot save webhook settings.'));
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    if (await copyText(callback)) setCopied(true);
    else setError(ts('Select the callback URL and copy it manually.'));
  };
  return (
    <>
      <Button
        aria-label="Webhook"
        title={ts('GitLab Push Webhook')}
        size="sm"
        variant="ghost"
        onClick={() => setOpen(true)}
      >
        <Webhook aria-hidden />
        <span className="hidden sm:inline">Webhook</span>
      </Button>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!busy) setOpen(value);
        }}
      >
        <DialogContent className="max-h-[92dvh] max-w-[calc(100vw-1.5rem)] gap-0 overflow-y-auto p-0 sm:max-w-[500px]">
          <DialogHeader className="border-b px-4 py-3 pr-12">
            <DialogTitle>{ts('GitLab Push Webhook')}</DialogTitle>
            <DialogDescription className="flex min-w-0 items-center gap-2 text-xs">
              <FolderGit2 aria-hidden className="size-3.5 shrink-0" />
              <span className="truncate font-mono" title={repository}>
                {repository.split('/').slice(-2).join('/')}
              </span>
              <span
                className="inline-flex min-w-0 items-center gap-1 font-mono"
                title={branch}
              >
                <GitBranch aria-hidden className="size-3.5 shrink-0" />
                <span className="truncate">{branch}</span>
              </span>
            </DialogDescription>
          </DialogHeader>
          {!settings ? (
            <div className="flex items-center justify-between gap-2 px-4 py-3 text-xs text-muted-foreground">
              {error ? (
                <>
                  <span role="alert" className="text-destructive">
                    {error}
                  </span>
                  <Button size="sm" onClick={() => reload((n) => n + 1)}>
                    {ts('Retry')}
                  </Button>
                </>
              ) : (
                ts('Loading the settings...')
              )}
            </div>
          ) : (
            <form onSubmit={save} className="min-w-0">
              <div className="grid min-w-0 gap-3 px-4 py-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="grid gap-1">
                    <Label
                      htmlFor="hook-active"
                      className="cursor-pointer text-xs"
                    >
                      {ts('Pull on push')}
                    </Label>
                    <p
                      id="hook-active-hint"
                      className="text-xs text-muted-foreground"
                    >
                      {ts(
                        'Sync this branch only. Scheduled pulls are unchanged.'
                      )}
                    </p>
                  </div>
                  <Switch
                    id="hook-active"
                    aria-describedby="hook-active-hint"
                    checked={enabled}
                    onCheckedChange={(value) => {
                      edit();
                      setEnabled(value);
                    }}
                    disabled={busy}
                  />
                </div>
                <div className="grid min-w-0 items-end gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
                  <div className="grid min-w-0 gap-1">
                    <Label htmlFor="hook-project" className="text-xs">
                      {ts('GitLab project ID')}
                    </Label>
                    <Input
                      id="hook-project"
                      className="h-7 px-2 py-0 text-xs tabular-nums shadow-none"
                      placeholder={ts('e.g. 1284')}
                      inputMode="numeric"
                      value={id}
                      disabled={!enabled || busy}
                      onChange={(e) => {
                        edit();
                        setID(e.target.value);
                      }}
                    />
                  </div>
                  <div className="grid min-w-0 gap-1">
                    <Label htmlFor="hook-secret" className="text-xs">
                      {ts('Secret reference')}
                    </Label>
                    <FieldSelect
                      id="hook-secret"
                      aria-label={ts('Secret reference')}
                      className="w-full"
                      value={secret}
                      onValueChange={(value) => {
                        edit();
                        setSecret(value);
                      }}
                      disabled={!enabled || busy}
                      placeholder={ts('Select a Dagu secret')}
                      options={settings.secretRefs.map((value) => ({
                        value,
                        label: value,
                      }))}
                    />
                  </div>
                </div>
                {enabled && !settings.secretRefs.length && (
                  <p className="text-xs text-muted-foreground">
                    {ts('Create a managed secret in this project first.')}
                  </p>
                )}
                {error && (
                  <p
                    className="flex gap-1.5 text-xs text-destructive"
                    role="alert"
                  >
                    <AlertCircle aria-hidden className="size-4 shrink-0" />
                    {error}
                  </p>
                )}
                {callback && enabled ? (
                  <div className="grid min-w-0 gap-1.5 border-t pt-3">
                    <Label htmlFor="hook-url" className="text-xs">
                      {ts('Callback URL')}
                    </Label>
                    <div className="flex min-w-0 items-center gap-2">
                      <Textarea
                        id="hook-url"
                        rows={2}
                        className="min-h-0 flex-1 overflow-auto break-all bg-muted/40 px-2 py-1.5 font-mono text-xs leading-4 shadow-none [field-sizing:content]"
                        readOnly
                        value={callback}
                        onFocus={(e) => e.target.select()}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => void copy()}
                      >
                        {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                        {copied ? ts('Copied') : ts('Copy')}
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {ts(
                        'In GitLab, select Push events and enter the selected secret’s value as the Secret token.'
                      )}
                    </p>
                  </div>
                ) : (
                  <p className="border-t pt-3 text-xs text-muted-foreground">
                    {callback
                      ? ts('Disabling invalidates this URL.')
                      : ts('Enable and save to get the callback URL.')}
                  </p>
                )}
              </div>
              <DialogFooter className="flex-row flex-wrap items-center justify-end gap-2 border-t px-4 py-3 sm:space-x-0">
                {saved && (
                  <span
                    role="status"
                    className="mr-auto inline-flex items-center gap-1 text-xs text-muted-foreground"
                  >
                    <Check aria-hidden className="size-3.5" />
                    {ts('Saved')}
                  </span>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setOpen(false)}
                >
                  {dirty ? ts('Cancel') : ts('Close')}
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={!dirty || busy}
                >
                  {busy ? ts('Saving...') : ts('Save')}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
