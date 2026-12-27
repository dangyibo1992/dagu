// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { BookOpen, ChevronDown, Loader2, RotateCw } from 'lucide-react';
import { useContext, useState } from 'react';

import { I18nText } from '@/i18n/I18nText';
import { SyncMarkdown } from '@/pages/git-sync/SyncMarkdown';

import { DAGContext } from '../../contexts/DAGContext';
import { useDAGReadme } from '../../hooks/useDAGReadme';

/**
 * The README.md next to the workflow YAML, shown alongside the Wiki pages.
 * Collapsed by default; the README is fetched only when the reader opens
 * it, and an absent, unsynced or forbidden README never disturbs the run
 * details around it.
 */
export function WorkflowReadmeSection() {
  const dagContext = useContext(DAGContext);
  const fileName = dagContext.fileName;
  const [open, setOpen] = useState(false);
  const { readme, loading, unavailable, reload } = useDAGReadme(fileName, {
    enabled: open,
  });

  return (
    <div className="mt-2 rounded-md border border-border bg-background">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left"
      >
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${
            open ? '' : '-rotate-90'
          }`}
        />
        <BookOpen className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="text-sm font-medium">
          <I18nText text={'Workflow README'} />
        </span>
        {readme && (
          <span className="ml-auto min-w-0 truncate text-[10px] text-muted-foreground">
            {readme.path}
          </span>
        )}
      </button>

      {open && (
        <div className="border-t border-border">
          {readme && <SyncMarkdown text={readme.content} path={readme.path} />}
          {loading && (
            <div className="flex items-center gap-2 px-3 py-3 text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" />
              <I18nText text={'Loading the workflow README...'} />
            </div>
          )}
          {unavailable === 'missing' && (
            <div className="px-3 py-3 text-xs text-muted-foreground">
              <I18nText text={'No README.md next to this workflow.'} />
            </div>
          )}
          {unavailable === 'forbidden' && (
            <div className="px-3 py-3 text-xs text-muted-foreground">
              <I18nText
                text={
                  'You do not have permission to read this workflow README.'
                }
              />
            </div>
          )}
          {unavailable === 'error' && (
            <div className="flex flex-wrap items-center gap-2 px-3 py-3 text-xs text-muted-foreground">
              <span className="min-w-0 whitespace-normal break-words">
                <I18nText text={'Failed to load the workflow README.'} />
              </span>
              <button
                type="button"
                onClick={reload}
                className="flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <RotateCw className="h-3 w-3" />
                <I18nText text={'Reload'} />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default WorkflowReadmeSection;
