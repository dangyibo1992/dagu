// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import React from 'react';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useQuery } from '@/hooks/api';
import DAGRunOutputs from '@/features/dag-runs/components/dag-run-details/DAGRunOutputs';
import { useI18n } from '@/i18n/I18nProvider';

type Scope = { remoteNode: string; workspace: string };

export function RunOutputLookup(scope: Scope) {
  const { ts } = useI18n();
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          data-testid="result-lookup"
          size="sm"
          variant="outline"
          className="h-8 gap-1.5 text-xs"
        >
          <Search className="size-3.5" />
          {ts('Find run outputs')}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-auto rounded-xl p-4 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{ts('Find run outputs')}</DialogTitle>
          <DialogDescription>
            {ts(
              'Search this workspace by run ID, including runs without files.'
            )}
          </DialogDescription>
        </DialogHeader>
        <LookupForm {...scope} />
      </DialogContent>
    </Dialog>
  );
}

function LookupForm(scope: Scope) {
  const { ts } = useI18n();
  const [draft, setDraft] = React.useState('');
  const [request, setRequest] = React.useState('');
  return (
    <div className="min-w-0 space-y-3">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setRequest(draft.trim());
        }}
      >
        <Input
          className="min-w-0"
          type="search"
          aria-label={ts('Run ID')}
          placeholder={ts('Run ID')}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            setRequest('');
          }}
        />
        <Button disabled={!draft.trim()} type="submit">
          {ts('Search')}
        </Button>
      </form>
      {request && <LookupMatches {...scope} id={request} />}
    </div>
  );
}

function LookupMatches({ remoteNode, workspace, id }: Scope & { id: string }) {
  const { ts } = useI18n();
  const [picked, setPicked] = React.useState<{
    name: string;
    dagRunId: string;
  }>();
  const { data, error, isLoading, mutate } = useQuery(
    '/dag-runs',
    { params: { query: { remoteNode, workspace, dagRunId: id, limit: 25 } } },
    { revalidateOnFocus: false }
  );
  if (error)
    return (
      <div
        className="flex flex-wrap items-center gap-2 text-xs text-destructive"
        role="alert"
      >
        {ts('Could not load results. Check access or refresh.')}
        <Button size="sm" variant="outline" onClick={() => void mutate()}>
          {ts('Refresh')}
        </Button>
      </div>
    );
  if (isLoading)
    return (
      <div role="status" className="text-xs">
        {ts('Loading...')}
      </div>
    );
  if (!data?.dagRuns.length)
    return <p className="text-xs">{ts('No runs found')}</p>;
  const selected = data.dagRuns.find(
    (run) => run.name === picked?.name && run.dagRunId === picked.dagRunId
  );
  return (
    <>
      <div className="max-h-48 space-y-1 overflow-auto">
        {data.dagRuns.map((run) => (
          <Button
            type="button"
            variant="ghost"
            key={JSON.stringify([run.name, run.dagRunId])}
            aria-label={`${run.name} ${run.dagRunId}`}
            aria-pressed={selected === run}
            onClick={() =>
              setPicked({ name: run.name, dagRunId: run.dagRunId })
            }
            className="flex h-auto w-full flex-wrap justify-between gap-2 whitespace-normal border p-2 text-left text-xs [overflow-wrap:anywhere] aria-pressed:bg-muted"
          >
            <span>{run.name}</span>
            <code>{run.dagRunId}</code>
          </Button>
        ))}
      </div>
      {data.nextCursor && (
        <p className="text-xs text-muted-foreground">
          {ts(
            'Showing the first 25 matches. Narrow the run ID to see fewer results.'
          )}
        </p>
      )}
      {selected && (
        <DAGRunOutputs
          key={JSON.stringify([selected.name, selected.dagRunId])}
          dagName={selected.name}
          dagRunId={selected.dagRunId}
          verifyRun
        />
      )}
    </>
  );
}
