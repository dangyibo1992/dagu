// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useConfig } from '@/contexts/ConfigContext';
import { useI18n } from '@/i18n/I18nProvider';
import { getAuthHeaders } from '@/lib/authHeaders';

type Access = {
  revision: number;
  projectId: string;
  openId: string;
  steps: string[];
};
type Props = (
  | { userId: string; username: string }
  | { dag: string; project: string; steps?: string[]; failed?: boolean }
) & { onClose: () => void };

export function FeishuAccessDialog(props: Props) {
  const { ts } = useI18n();
  const { basePath } = useConfig();
  const query = new URLSearchParams(
    'userId' in props
      ? { userId: props.userId }
      : { dag: props.dag, project: props.project }
  );
  const url =
    basePath.replace(/\/$/, '') + '/ops-settings/feishu/access?' + query;
  const [draft, update] = useState<Access>();
  const [saving, setSaving] = useState(false);
  const [failure, fail] = useState('');
  const [stale, setStale] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    update(undefined);
    fail('');
    setStale(false);
    void (async () => {
      try {
        const response = await fetch(url, {
          headers: getAuthHeaders(),
          signal: controller.signal,
        });
        const result = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) {
          fail(result.error || 'Could not load operations settings.');
          return;
        }
        if (
          !Number.isInteger(result.revision) ||
          typeof result.openId !== 'string' ||
          !Array.isArray(result.steps) ||
          !result.steps.every((step: unknown) => typeof step === 'string') ||
          typeof result.projectId !== 'string'
        )
          throw new Error();
        update(result);
      } catch {
        if (!controller.signal.aborted)
          fail('Could not load operations settings.');
      }
    })();
    return () => controller.abort();
  }, [url]);

  async function save() {
    if (!draft || saving || stale) return;
    setSaving(true);
    fail('');
    try {
      const response = await fetch(url, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ ...draft, openId: draft.openId.trim() }),
      });
      if (response.ok) {
        props.onClose();
        return;
      }
      if (response.status === 409) setStale(true);
      const result = await response.json();
      fail(result.error || 'Could not save operations settings.');
    } catch {
      fail('Could not save operations settings.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) props.onClose();
      }}
    >
      <DialogContent className="max-h-[85dvh] max-w-md overflow-auto p-4">
        <DialogHeader>
          <DialogTitle className="break-words text-sm">
            {ts('Feishu approvals')} ·{' '}
            {'userId' in props ? props.username : props.dag}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {ts(
              'userId' in props
                ? 'Clear the Open ID to unlink this account.'
                : 'Only linked users with execute permission can approve selected steps.'
            )}
          </DialogDescription>
        </DialogHeader>
        {failure && (
          <p role="alert" className="text-xs text-destructive">
            {ts(failure)}
          </p>
        )}
        {!draft && !failure && <p role="status">{ts('Loading…')}</p>}
        {draft &&
          ('userId' in props ? (
            <label className="space-y-1.5 text-xs">
              {ts('Feishu open_id')}
              <Input
                placeholder="ou_…"
                value={draft.openId}
                disabled={saving || stale}
                onChange={(e) => update({ ...draft, openId: e.target.value })}
              />
            </label>
          ) : (
            <>
              {props.failed && (
                <p role="alert" className="text-xs text-destructive">
                  {ts('Could not load approval steps.')}
                </p>
              )}
              {props.steps === undefined && !props.failed && (
                <p className="text-xs">{ts('Loading…')}</p>
              )}
              {props.steps?.length === 0 && !draft.steps.length && (
                <p className="text-xs">
                  {ts('No eligible approval steps found.')}
                </p>
              )}
              {Array.from(
                new Set([...(props.steps ?? []), ...draft.steps])
              ).map((step) => (
                <label
                  key={step}
                  className="flex items-center gap-2 break-all text-xs"
                >
                  <Checkbox
                    disabled={saving || stale}
                    checked={draft.steps.includes(step)}
                    onCheckedChange={(value) =>
                      update({
                        ...draft,
                        steps:
                          value === true
                            ? [...draft.steps, step]
                            : draft.steps.filter((s) => s !== step),
                      })
                    }
                  />
                  {step}
                </label>
              ))}
            </>
          ))}
        <DialogFooter>
          <Button
            size="sm"
            variant="outline"
            onClick={props.onClose}
            disabled={saving}
          >
            {ts('Cancel')}
          </Button>
          <Button
            size="sm"
            disabled={
              !draft || saving || stale || ('dag' in props && !props.steps)
            }
            onClick={() => void save()}
          >
            {ts('Save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
