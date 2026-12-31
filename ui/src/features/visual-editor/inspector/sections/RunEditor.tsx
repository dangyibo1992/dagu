// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ChevronsDownUp, ChevronsUpDown, Terminal } from 'lucide-react';
import { useId, useState, type ReactElement } from 'react';
import { FieldSelect } from '@/components/ui/field-select';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { useI18n } from '@/i18n/I18nProvider';
import { I18nText } from '@/i18n/I18nText';
import { forShellField } from '@/features/visual-editor/references';
import { cn } from '@/lib/utils';
import { ProgressExample } from '../../ProgressExample';
import { FieldIssues } from '../FieldIssues';
import { MonacoField } from '../MonacoField';
import { TextField } from '../TextField';
import type { SectionProps } from '../types';

// The look of the text inputs of the form: one height, radius and inset.
const SELECT_CLASS =
  'h-7 w-full min-w-0 rounded-md border border-input bg-card px-2 text-xs font-normal text-foreground shadow-sm transition-colors focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-50';

const SHELLS = ['bash', 'sh', 'zsh', 'pwsh', 'python3'];

// The classic keys of a command, in the order that picks the edited one.
const CLASSIC_KEYS = ['command', 'script'] as const;

function ShellSelect({
  step,
  readOnly,
  onEdit,
  fieldIssues,
  classic,
}: SectionProps & { classic: boolean }) {
  const { ts } = useI18n();
  const id = useId();
  // A `run:` step takes its shell in `with` (normalizeRunStep in
  // internal/spec/step_v2.go); a classic step keeps the top-level key. The
  // server reports both as `shell`.
  const path = classic ? ['shell'] : ['with', 'shell'];
  const withValue = step.value.with;
  const shell = classic
    ? step.value.shell
    : typeof withValue === 'object' && withValue !== null
      ? (withValue as Record<string, unknown>).shell
      : undefined;
  if (shell !== undefined && typeof shell !== 'string') {
    return (
      <p className="text-xs text-muted-foreground" data-field-path="shell">
        <I18nText text="Shell" />:{' '}
        <span className="font-mono">{JSON.stringify(shell)}</span>
      </p>
    );
  }
  const options =
    shell && !SHELLS.includes(shell) ? [...SHELLS, shell] : SHELLS;
  return (
    <div className="space-y-0.5" data-field-path="shell">
      <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-muted-foreground">
        <label htmlFor={id}>
          <I18nText text="Shell" />
        </label>
        <FieldSelect
          id={id}
          className={cn(SELECT_CLASS, 'flex-1 font-mono text-foreground')}
          value={shell ?? ''}
          disabled={readOnly}
          options={[
            { value: '', label: ts('(default)') },
            ...options.map((name) => ({ value: name, label: name })),
          ]}
          onValueChange={(value) =>
            onEdit({
              kind: 'setStepField',
              step: step.key,
              path,
              value: value || undefined,
            })
          }
        />
      </div>
      <FieldIssues issues={fieldIssues.shell} />
    </div>
  );
}

/**
 * Editor of the `run:` command of a step. A step written with the classic
 * `command:` or `script:` key, and no `run:`, shows and writes that key. A
 * one-line command uses a text input; a script with line breaks, or the
 * "Multi-line" toggle, uses a small Monaco editor. Both send one
 * `setStepField` of the key on blur. A list of commands is shown read-only.
 * The shell select sets or removes `with.shell`, or `shell` for a classic
 * step.
 */
export function RunEditor(props: SectionProps): ReactElement {
  const { step, readOnly, onEdit, fieldIssues } = props;
  const candidates = forShellField(props.candidates);
  const { ts } = useI18n();
  const classic =
    'run' in step.value
      ? undefined
      : CLASSIC_KEYS.find((name) => name in step.value);
  const key = classic ?? 'run';
  const run = step.value[key];
  const text = typeof run === 'string' ? run : '';
  const [multiline, setMultiline] = useState(text.includes('\n'));
  const [expanded, setExpanded] = useState(false);
  const commit = (next: string) =>
    onEdit({
      kind: 'setStepField',
      step: step.key,
      path: [key],
      value: next,
    });

  if (Array.isArray(run)) {
    return (
      <div className="space-y-1" data-field-path={key}>
        <ol className="list-decimal space-y-1 rounded-md border bg-muted/30 py-2 pl-8 pr-2 font-mono text-xs marker:text-muted-foreground">
          {run.map((command, index) => (
            <li
              key={index}
              className="whitespace-pre-wrap [overflow-wrap:anywhere]"
            >
              {String(command)}
            </li>
          ))}
        </ol>
        <p className="text-xs text-muted-foreground">
          <I18nText text="Edit this field in YAML" />
        </p>
        <FieldIssues issues={fieldIssues[key]} />
      </div>
    );
  }

  const lockedMultiline = text.includes('\n');
  const script = multiline || lockedMultiline;
  const resizeLabel = expanded
    ? ts('Collapse script editor')
    : ts('Expand script editor');
  return (
    <div className="min-w-0 space-y-2 rounded-lg border bg-muted/25 p-2">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs font-medium">
          <Terminal
            aria-hidden
            className="size-3.5 shrink-0 text-muted-foreground"
          />
          {script ? ts('Script') : ts('Command')}
        </span>
        {!readOnly && <ProgressExample inScript />}
        {!lockedMultiline && (
          <button
            type="button"
            aria-pressed={multiline}
            disabled={readOnly}
            onClick={() => setMultiline((value) => !value)}
            className={cn(
              'min-h-6 rounded-md border px-2 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
              multiline
                ? 'border-foreground bg-foreground text-background'
                : 'bg-card hover:bg-muted'
            )}
          >
            <I18nText text="Multi-line" />
          </button>
        )}
        {script && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="size-6"
            aria-label={resizeLabel}
            title={resizeLabel}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? (
              <ChevronsDownUp aria-hidden />
            ) : (
              <ChevronsUpDown aria-hidden />
            )}
          </Button>
        )}
      </div>
      {script ? (
        <div className="space-y-0.5" data-field-path={key}>
          <MonacoField
            value={text}
            language="shell"
            lines={expanded ? 18 : 8}
            readOnly={readOnly}
            ariaLabel={ts('Script')}
            candidates={candidates}
            onCommit={commit}
          />
          <FieldIssues issues={fieldIssues[key]} />
        </div>
      ) : (
        <div data-field-path={key}>
          <TextField
            label={<span className="sr-only">{ts('Command')}</span>}
            ariaLabel={ts('Command')}
            value={text}
            readOnly={readOnly}
            issues={fieldIssues[key]}
            candidates={candidates}
            onCommit={commit}
          />
        </div>
      )}
      {!readOnly && candidates.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-muted-foreground">
          <span>{ts('Type {trigger} for references', { trigger: '${' })}</span>
          {script && (
            <Kbd className="hidden text-[10px] sm:inline-flex">Ctrl+Space</Kbd>
          )}
        </div>
      )}
      <ShellSelect {...props} classic={classic !== undefined} />
    </div>
  );
}
