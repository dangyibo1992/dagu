// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CopyButton } from '@/components/ui/copy-button';
import { Input } from '@/components/ui/input';
import { useClient, useQuery } from '@/hooks/api';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { workspaceNameFromLabels } from '@/lib/workspace';
import { useI18n } from '@/i18n/I18nProvider';
import { prepareTemplate, type WorkflowTemplate } from './workflowReuse';

export interface SelectedTemplate extends WorkflowTemplate {
  fileName: string;
  library: boolean;
  source: string;
  labels: string[];
}

type Props = {
  remoteNode: string;
  project: string;
  workspace: string;
  value?: SelectedTemplate;
  onSelect: (template?: SelectedTemplate) => void;
  disabled: boolean;
};

export default function TemplatePicker({
  remoteNode,
  project,
  workspace,
  value,
  onSelect,
  disabled,
}: Props) {
  const { t, ts } = useI18n();
  const client = useClient();
  const [library, setLibrary] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const [query, setQuery] = React.useState('');
  const [reading, setReading] = React.useState(false);
  const [invalid, setInvalid] = React.useState(false);
  const name = useDebouncedValue(query.trim(), 250);
  const list = useQuery(
    '/dags',
    {
      params: {
        query: {
          remoteNode,
          labels: 'template',
          page,
          perPage: 10,
          ...(name ? { name } : {}),
          ...(library
            ? { library: 'true' }
            : { workspace: workspace || 'default' }),
        },
      },
    },
    { revalidateOnFocus: false }
  );
  const active = React.useRef(true);
  React.useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const pending = reading || disabled;
  const choose = async (fileName: string) => {
    if (pending) return;
    setReading(true);
    setInvalid(false);
    try {
      const { data } = await client.GET('/dags/{fileName}/spec', {
        params: {
          path: { fileName },
          query: { remoteNode, ...(library ? { library: 'true' } : {}) },
        },
      });
      if (!active.current) return;
      const labels = data?.dag?.labels ?? [];
      const prepared =
        data &&
        !data.errors?.length &&
        (library || workspaceNameFromLabels(labels) === workspace) &&
        prepareTemplate(data.spec, labels, workspace);
      if (!prepared || !data) {
        setInvalid(true);
        return;
      }
      onSelect({ ...prepared, fileName, library, labels, source: data.spec });
    } catch {
      setInvalid(true);
    } finally {
      setReading(false);
    }
  };
  return (
    <div className="min-w-0 space-y-2 text-xs">
      <div className="flex flex-wrap items-center gap-1 text-muted-foreground [overflow-wrap:anywhere]">
        <span>{ts('Destination')}</span>
        <bdi className="font-mono text-foreground">
          {[remoteNode, project, workspace || 'default']
            .filter(Boolean)
            .join(' / ')}
        </bdi>
      </div>
      {value ? (
        <div className="space-y-2 rounded-lg border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <bdi className="font-medium [overflow-wrap:anywhere]">
              {value.library && (
                <span className="mr-1 text-muted-foreground">
                  {t('navigation.library')} /{' '}
                </span>
              )}
              {value.fileName}
            </bdi>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => onSelect()}
              disabled={disabled}
            >
              {ts('Change template')}
            </Button>
          </div>
          <p className="text-muted-foreground">
            {ts(
              'The copy starts disabled. Review its steps and settings before enabling it. Schedules, file watches, webhooks and restart policies are omitted.'
            )}
          </p>
          <div className="flex items-center justify-between border-t pt-2">
            <span className="font-medium">
              {ts('Steps')} · {value.steps.length}
            </span>
            <span className="text-muted-foreground">
              {ts('Copy step YAML')}
            </span>
          </div>
          <div className="max-h-40 divide-y overflow-auto rounded-md border">
            {value.steps.map((step, index) => (
              <div
                key={index}
                className="flex items-center justify-between gap-2 px-2 py-1"
              >
                <bdi className="truncate font-mono" title={step.name}>
                  {step.name}
                </bdi>
                <CopyButton
                  type="button"
                  text={step.yaml}
                  label={ts('Copy YAML for {step}', { step: step.name })}
                />
              </div>
            ))}
          </div>
          <p className="text-muted-foreground">
            {ts(
              'Paste under steps in the same YAML format. Check dependencies, inputs and secret references.'
            )}
          </p>
        </div>
      ) : (
        <>
          <p className="text-muted-foreground">
            {ts(
              'Share a saved workflow by adding template to its labels. Use secret references instead of credentials.'
            )}
          </p>
          {project && remoteNode === 'local' && (
            <div className="flex flex-wrap gap-1">
              {[false, true].map((shared) => (
                <Button
                  key={String(shared)}
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={pending}
                  aria-pressed={shared === library}
                  className="aria-pressed:bg-foreground aria-pressed:text-background"
                  onClick={() => {
                    setLibrary(shared);
                    setPage(1);
                    setInvalid(false);
                  }}
                >
                  {shared ? t('navigation.library') : ts('Current project')}
                </Button>
              ))}
            </div>
          )}
          <Input
            type="search"
            value={query}
            disabled={pending}
            aria-label={ts('Search templates')}
            placeholder={ts('Search templates')}
            className="h-8 text-xs"
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
              setInvalid(false);
            }}
          />
          {invalid && (
            <p role="alert" className="text-destructive">
              {ts(
                'Cannot reuse this template. Check access and use one valid YAML document with steps, a template label and no aliases.'
              )}
            </p>
          )}
          {list.error ? (
            <div
              role="alert"
              className="flex items-center justify-between gap-2"
            >
              {ts('Failed to load data')}
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => void list.mutate()}
              >
                {ts('Retry')}
              </Button>
            </div>
          ) : !list.data || name !== query.trim() || reading ? (
            <p role="status">{t('common.loading')}</p>
          ) : (
            <>
              <div className="max-h-48 divide-y overflow-auto rounded-md border">
                {list.data.dags.map((dag) => (
                  <button
                    type="button"
                    key={dag.fileName}
                    disabled={pending}
                    onClick={() => void choose(dag.fileName)}
                    className="flex w-full items-center justify-between gap-2 px-2 py-2 text-left hover:bg-muted focus-visible:outline focus-visible:-outline-offset-2"
                  >
                    <bdi className="min-w-0 truncate font-mono">
                      {dag.fileName}
                    </bdi>
                    <ChevronRight
                      aria-hidden
                      className="size-3.5 shrink-0 text-muted-foreground"
                    />
                  </button>
                ))}
                {!list.data.dags.length && (
                  <p
                    role="status"
                    className="p-4 text-center text-muted-foreground"
                  >
                    {ts('No templates found')}
                  </p>
                )}
              </div>
              {(page > 1 || list.data.pagination.hasNextPage) && (
                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    disabled={pending || page === 1}
                    aria-label={ts('Previous page')}
                    onClick={() => setPage(page - 1)}
                  >
                    <ChevronLeft aria-hidden />
                  </Button>
                  <span>
                    {page} / {list.data.pagination.totalPages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    disabled={pending || !list.data.pagination.hasNextPage}
                    aria-label={ts('Next page')}
                    onClick={() => setPage(page + 1)}
                  >
                    <ChevronRight aria-hidden />
                  </Button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
