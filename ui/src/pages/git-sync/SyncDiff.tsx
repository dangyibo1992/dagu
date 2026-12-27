// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { SourceLines } from './SourceLines';
import { SyncMarkdown } from './SyncMarkdown';
import { fileLanguage } from './SyncFileIcon';
import { useState, type ReactNode } from 'react';
import { GitCommitHorizontal } from 'lucide-react';
import { Highlight, Prism, themes } from 'prism-react-renderer';
import ReactDiffViewer, {
  DiffMethod,
  type ReactDiffViewerStylesOverride,
} from 'react-diff-viewer-continued';
import { SyncStatus, type components } from '@/api/v1/schema';
import { useResolvedTheme } from '@/contexts/UserPreference';
import { useI18n } from '@/i18n/I18nProvider';

type SyncItemDiffResponse = components['schemas']['SyncItemDiffResponse'];

export type DiffView = 'split' | 'unified';

// Lines of context kept around each change; the rest fold.
const CONTEXT_LINES = 3;
const SHORT_COMMIT = 7;

// The bundled Prism grammars omit shell scripts.
Prism.languages.shell ??= {
  comment: /(^|\s)#.*/m,
  string: /"(?:\\.|[^"\\])*"|'[^']*'/,
  keyword:
    /\b(?:if|then|else|elif|fi|for|in|do|done|case|esac|while|function|return|exit|export|local|set)\b/,
  variable: /\$(?:\w+|\{[^}]*\}|[?@#*])/,
  builtin: /\b(?:echo|cd|printf|read|test|source|exec|shift|trap)\b/,
};

// Tints of the status tokens, so the diff matches the rest of the UI.
const DIFF_STYLES: ReactDiffViewerStylesOverride = {
  variables: {
    light: {
      diffViewerBackground: 'var(--card)',
      diffViewerColor: 'var(--foreground)',
      diffViewerTitleBackground: 'var(--surface-variant)',
      diffViewerTitleColor: 'var(--muted-foreground)',
      diffViewerTitleBorderColor: 'var(--border)',
      gutterBackground: 'var(--card)',
      gutterBackgroundDark: 'var(--surface-variant)',
      gutterColor: 'var(--muted-foreground)',
      addedBackground: 'rgba(23, 138, 68, 0.08)',
      addedGutterBackground: 'rgba(23, 138, 68, 0.14)',
      addedColor: 'var(--foreground)',
      removedBackground: 'rgba(200, 56, 47, 0.07)',
      removedGutterBackground: 'rgba(200, 56, 47, 0.13)',
      removedColor: 'var(--foreground)',
      wordAddedBackground: 'rgba(23, 138, 68, 0.24)',
      wordRemovedBackground: 'rgba(200, 56, 47, 0.22)',
      emptyLineBackground: 'var(--surface-variant)',
      codeFoldBackground: 'var(--surface-variant)',
      codeFoldGutterBackground: 'var(--surface-variant)',
      codeFoldContentColor: 'var(--muted-foreground)',
      highlightBackground: 'var(--accent)',
      highlightGutterBackground: 'var(--accent)',
    },
    dark: {
      diffViewerBackground: 'var(--card)',
      diffViewerColor: 'var(--foreground)',
      diffViewerTitleBackground: 'var(--surface-variant)',
      diffViewerTitleColor: 'var(--muted-foreground)',
      diffViewerTitleBorderColor: 'var(--border)',
      gutterBackground: 'var(--card)',
      gutterBackgroundDark: 'var(--surface-variant)',
      gutterColor: 'var(--muted-foreground)',
      addedBackground: 'rgba(34, 197, 94, 0.09)',
      addedGutterBackground: 'rgba(34, 197, 94, 0.15)',
      addedColor: 'var(--foreground)',
      removedBackground: 'rgba(239, 83, 80, 0.09)',
      removedGutterBackground: 'rgba(239, 83, 80, 0.15)',
      removedColor: 'var(--foreground)',
      wordAddedBackground: 'rgba(34, 197, 94, 0.28)',
      wordRemovedBackground: 'rgba(239, 83, 80, 0.28)',
      emptyLineBackground: 'var(--surface-variant)',
      codeFoldBackground: 'var(--surface-variant)',
      codeFoldGutterBackground: 'var(--surface-variant)',
      codeFoldContentColor: 'var(--muted-foreground)',
      highlightBackground: 'var(--accent)',
      highlightGutterBackground: 'var(--accent)',
    },
  },
  diffContainer: { minWidth: 0, borderCollapse: 'collapse' },
  contentText: {
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    fontSize: '12px',
    lineHeight: '20px',
  },
  gutter: {
    minWidth: '32px',
    padding: '0 6px',
    fontSize: '11px',
    fontVariantNumeric: 'tabular-nums',
  },
  marker: { width: '20px', paddingLeft: '6px' },
  line: { padding: 0 },
  titleBlock: { padding: '6px 12px' },
  codeFold: {
    fontSize: '12px',
    height: '28px',
    '& a': { textDecoration: 'none', fontWeight: 400 },
    '& a:hover': { textDecoration: 'underline' },
  },
};

/**
 * The content of a sync item in the repository beside its content on this
 * server. A side that has no file shows as one column of added or removed
 * lines whatever the view; a synced item shows its content alone.
 */
export function SyncDiff({
  diff,
  view,
  openPath,
}: {
  openPath?: (path: string) => void;
  diff: SyncItemDiffResponse;
  view: DiffView;
}) {
  const { ts, locale } = useI18n();
  const formatBytes = (size?: number) =>
    size === undefined ? '—' : `${size.toLocaleString(locale)} ${ts('bytes')}`;
  const [source, setSource] = useState(false);
  const isDarkMode = useResolvedTheme() === 'dark';
  const commit = diff.remoteCommit?.slice(0, SHORT_COMMIT);
  const repositoryTitle = commit
    ? ts('Repository at {commit}', { commit })
    : ts('Repository');
  const modeChanged =
    diff.localExecutable !== undefined &&
    diff.remoteExecutable !== undefined &&
    diff.localExecutable !== diff.remoteExecutable;

  const notes = (
    <>
      {diff.lastChange && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-card px-3 py-2 text-xs sm:px-4">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <GitCommitHorizontal aria-hidden className="size-4" />
            {ts('Last change')}
            <code title={diff.lastChange.hash}>
              {diff.lastChange.hash.slice(0, 8)}
            </code>
          </span>
          <span className="max-w-full truncate font-medium">
            {diff.lastChange.author}
          </span>
          <time
            className="tabular-nums text-muted-foreground"
            dateTime={diff.lastChange.committedAt}
          >
            {new Date(diff.lastChange.committedAt).toLocaleString(locale)}
          </time>
          <span
            className="min-w-0 basis-full truncate text-muted-foreground"
            title={diff.lastChange.subject}
          >
            {diff.lastChange.subject}
          </span>
        </div>
      )}
      {diff.remoteDeleted && (
        <DiffNote>{ts('Deleted in the repository.')}</DiffNote>
      )}
      {modeChanged && (
        <DiffNote>
          {ts('Mode: remote {remoteMode}, local {localMode}', {
            remoteMode: ts(diff.remoteExecutable ? 'executable' : 'regular'),
            localMode: ts(diff.localExecutable ? 'executable' : 'regular'),
          })}
        </DiffNote>
      )}
    </>
  );

  if (diff.binary) {
    return (
      <div className="text-xs">
        {notes}
        <div className="p-4">
          <p className="mb-3 text-muted-foreground">
            {ts('Binary file. Content comparison is not available.')}
          </p>
          <dl className="grid w-fit max-w-full grid-cols-[auto_auto] gap-x-4 gap-y-2 rounded-md border bg-muted/30 p-3 [overflow-wrap:anywhere]">
            <dt className="text-muted-foreground">{repositoryTitle}</dt>
            <dd className="text-right font-mono">
              {formatBytes(diff.remoteSize)}
            </dd>
            <dt className="text-muted-foreground">{ts('This server')}</dt>
            <dd className="text-right font-mono">
              {formatBytes(diff.localSize)}
            </dd>
          </dl>
        </div>
      </div>
    );
  }

  if (diff.status === SyncStatus.synced) {
    const markdown = fileLanguage(diff.filePath) === 'markdown';
    return (
      <div className="min-w-0">
        {notes}
        {markdown && (
          <div className="flex gap-1 border-b px-3 py-1.5">
            {[false, true].map((mode) => (
              <button
                key={String(mode)}
                type="button"
                aria-pressed={source === mode}
                className="rounded-md px-3 py-1 text-xs font-medium text-muted-foreground hover:bg-muted aria-pressed:bg-foreground aria-pressed:text-background"
                onClick={() => setSource(mode)}
              >
                {ts(mode ? 'Source' : 'Preview')}
              </button>
            ))}
          </div>
        )}
        {markdown && !source ? (
          <SyncMarkdown
            text={diff.localContent ?? ''}
            path={diff.filePath}
            openPath={openPath}
          />
        ) : (
          <FileContent
            history={diff.lineHistory}
            text={diff.localContent ?? ''}
            path={diff.filePath}
            dark={isDarkMode}
          />
        )}
      </div>
    );
  }

  const oldValue = diff.remoteDeleted ? '' : (diff.remoteContent ?? '');
  const newValue =
    diff.status === SyncStatus.missing ? '' : (diff.localContent ?? '');
  if (
    oldValue === newValue &&
    !diff.remoteDeleted &&
    (diff.status === SyncStatus.modified || diff.status === SyncStatus.conflict)
  ) {
    return (
      <>
        {notes}
        <DiffNote>{ts('The file contents are identical.')}</DiffNote>
      </>
    );
  }
  // A file on one side only shows as one column.
  const split = view === 'split' && oldValue !== '' && newValue !== '';
  const remote = <DiffTitle side="remote">{repositoryTitle}</DiffTitle>;
  const local = <DiffTitle side="local">{ts('This server')}</DiffTitle>;
  return (
    <div className="min-w-0">
      {notes}
      {!split && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b bg-muted/40 px-3 py-2">
          {!diff.remoteDeleted &&
            diff.status !== SyncStatus.untracked &&
            remote}
          {diff.status !== SyncStatus.missing && local}
        </div>
      )}
      <ReactDiffViewer
        oldValue={oldValue}
        newValue={newValue}
        splitView={split}
        leftTitle={split ? remote : undefined}
        rightTitle={split ? local : undefined}
        useDarkTheme={isDarkMode}
        compareMethod={DiffMethod.WORDS}
        showDiffOnly
        extraLinesSurroundingDiff={CONTEXT_LINES}
        codeFoldMessageRenderer={(lines) => (
          <span>
            {ts(
              lines === 1
                ? 'Show {count} unchanged line'
                : 'Show {count} unchanged lines',
              { count: lines }
            )}
          </span>
        )}
        styles={DIFF_STYLES}
      />
    </div>
  );
}

/** The lines of a file, numbered, as the diff shows them. */
function FileContent({
  text,
  path,
  dark,
  history,
}: {
  history?: SyncItemDiffResponse['lineHistory'];
  text: string;
  path: string;
  dark: boolean;
}) {
  const language = fileLanguage(path);
  const code = text.replace(/\n$/, '');
  if (
    !Object.prototype.hasOwnProperty.call(Prism.languages, language) ||
    typeof Prism.languages[language] !== 'object' ||
    code.length > 200_000
  ) {
    return <SourceLines history={history} lines={code.split('\n')} />;
  }
  return (
    <Highlight
      code={code}
      language={language}
      theme={dark ? themes.vsDark : themes.github}
    >
      {({ tokens, getTokenProps }) => (
        <SourceLines
          history={history}
          lines={tokens.map((line) =>
            line.map((token, key) => (
              <span key={key} {...getTokenProps({ token })} />
            ))
          )}
        />
      )}
    </Highlight>
  );
}

// The viewer sets a title in its code font; a title reads as a label.
function DiffTitle({
  children,
  side,
}: {
  children: ReactNode;
  side: 'remote' | 'local';
}) {
  return (
    <span className="inline-flex items-center gap-2 font-sans text-xs font-medium text-foreground">
      <span
        aria-hidden
        className="inline-flex size-4 shrink-0 items-center justify-center rounded border bg-card font-mono"
      >
        {side === 'remote' ? '−' : '+'}
      </span>
      <span>{children}</span>
    </span>
  );
}

function DiffNote({ children }: { children: ReactNode }) {
  return (
    <p className="border-b bg-surface-variant px-4 py-1.5 text-xs text-muted-foreground">
      {children}
    </p>
  );
}
