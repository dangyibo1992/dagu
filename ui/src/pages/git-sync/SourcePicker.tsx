// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { FolderGit2, Plus, Unlink } from 'lucide-react';
import { useState, useRef, useEffect } from 'react';
import type { components } from '@/api/v1/schema';
import { Button } from '@/components/ui/button';
import { FieldSelect } from '@/components/ui/field-select';
import ConfirmModal from '@/components/ui/confirm-dialog';
import { IconButton } from '@/components/ui/icon-button';
import { useClient } from '@/hooks/api';
import { useI18n } from '@/i18n/I18nProvider';
import { getQueryErrorMessage } from '@/lib/queryErrors';
import { redactGitText, repositoryLabel } from './repository';
import { SyncSettingsDialog } from './SyncSettingsDialog';

export type SyncSource = components['schemas']['SyncSource'];

export function SourcePicker({
  source,
  sources,
  remoteNode,
  canManage,
  onSelect,
  reload,
}: {
  source?: SyncSource;
  sources: SyncSource[];
  remoteNode: string;
  canManage: boolean;
  onSelect: (id: string) => void;
  reload: () => Promise<unknown>;
}) {
  const { ts } = useI18n();
  const client = useClient();
  const [creating, setCreating] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  const [error, setError] = useState('');

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const created = async (id: string) => {
    await reload();
    if (mounted.current) {
      setCreating(false);
      onSelect(id);
    }
  };

  const unlink = async () => {
    if (!canManage || !source || source.managed || unlinking) return;
    setUnlinking(true);
    setError('');
    try {
      const { error } = await client.DELETE('/sync/sources/{sourceId}', {
        params: { path: { sourceId: source.id }, query: { remoteNode } },
      });
      if (error) throw error;
      if (mounted.current) {
        setConfirming(false);
        onSelect('default');
      }
      void reload();
    } catch (err) {
      setError(
        redactGitText(getQueryErrorMessage(err, ts('The request failed.')))
      );
    } finally {
      setUnlinking(false);
    }
  };

  if (!sources.length && !canManage) return null;
  return (
    <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      <label className="flex min-w-0 max-w-full items-center gap-1.5 text-muted-foreground">
        <FolderGit2 aria-hidden className="size-3.5 shrink-0" />
        <span className="shrink-0">{ts('Project repository')}</span>
        <FieldSelect
          aria-label={ts('Project repository')}
          className="h-7 min-w-0 max-w-72 px-2 text-xs font-medium"
          value={source?.id ?? 'default'}
          onValueChange={onSelect}
          disabled={!sources.length}
          options={[
            { value: 'default', label: ts('Default repository') },
            ...sources.map((entry) => ({
              value: entry.id,
              label: [
                entry.id,
                redactGitText(repositoryLabel(entry.repository).name),
                !entry.enabled && ts('Off'),
              ]
                .filter(Boolean)
                .join(' · '),
            })),
          ]}
        />
      </label>
      {source && (
        <span className="flex min-w-0 items-center gap-1 text-muted-foreground">
          {ts('Local folder')}{' '}
          <code className="truncate text-foreground" title={source.mount}>
            {source.mount}
          </code>
          {source.managed && (
            <span className="shrink-0 rounded border px-1">config.yaml</span>
          )}
        </span>
      )}
      {canManage && (
        <div className="flex items-center gap-1 sm:ml-auto">
          <Button variant="outline" size="xs" onClick={() => setCreating(true)}>
            <Plus />
            {ts('Add repository')}
          </Button>
          {source && !source.managed && (
            <IconButton
              icon={Unlink}
              label={ts('Unlink repository')}
              tone="destructive"
              onClick={() => {
                setError('');
                setConfirming(true);
              }}
            />
          )}
        </div>
      )}
      {canManage && creating && (
        <SyncSettingsDialog
          open
          remoteNode={remoteNode}
          onClose={() => setCreating(false)}
          create={{ ids: sources.map((entry) => entry.id), onCreated: created }}
        />
      )}
      {canManage && source && !source.managed && (
        <ConfirmModal
          title={ts('Unlink repository')}
          visible={confirming}
          initialFocus="cancel"
          buttonText={ts('Unlink')}
          cancelDisabled={unlinking}
          submitDisabled={unlinking}
          dismissModal={() => setConfirming(false)}
          onSubmit={() => void unlink()}
        >
          <p className="text-sm [overflow-wrap:anywhere]">
            {ts(
              'Stop syncing {id}? Local files in {mount} and the remote repository will be kept.',
              { id: source.id, mount: source.mount }
            )}
          </p>
          {error && (
            <p
              role="alert"
              className="mt-2 text-xs text-destructive [overflow-wrap:anywhere]"
            >
              {error}
            </p>
          )}
        </ConfirmModal>
      )}
    </div>
  );
}
