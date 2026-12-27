// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Check, FileCheck2, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/I18nProvider';
import { I18nText } from '@/i18n/I18nText';
import { useHoldUnsavedEdits } from '@/lib/unsavedEdits';
import type {
  DagDocModel,
  DagEditOp,
  JSONSchema,
  ReferenceCandidate,
  StepView,
} from '../../contracts';
import { MonacoField } from '../MonacoField';
import { checkStepSchema } from '../stepSchemaCheck';
import {
  parseStepYaml,
  stepYamlFromModel,
  type StepYamlCheck,
} from '../stepYamlText';

export interface StepYamlSectionProps {
  model: DagDocModel;
  step: StepView;
  schema: JSONSchema;
  readOnly: boolean;
  onEdit(op: DagEditOp): void;
  /** The references that a field can offer, by its path below the step entry. */
  candidatesAtPath(path: string[]): ReferenceCandidate[];
}

/**
 * YAML of one step in a small editor. "Apply" parses the text: a syntax
 * error, or a text that is not a mapping, shows the error and sends
 * nothing. A valid text sends one `replaceStepYaml` with the text at
 * column 0; messages of the DAG schema show as warnings and do not stop
 * the edit.
 */
export function StepYamlSection({
  model,
  step,
  schema,
  readOnly,
  onEdit,
  candidatesAtPath,
}: StepYamlSectionProps): ReactElement {
  const { ts } = useI18n();
  const original = useMemo(() => stepYamlFromModel(model, step), [model, step]);
  const [text, setText] = useState(original);
  const [error, setError] = useState<StepYamlCheck['error'] | null>(null);
  const [checked, setChecked] = useState<{
    text: string;
    warnings: string[];
  } | null>(null);
  const warnings = checked?.warnings;

  useEffect(() => {
    setText(original);
    setError(null);
    // Keep the result when Apply echoes the same YAML back into the editor.
    setChecked((previous) => (previous?.text === original ? previous : null));
  }, [original]);

  const dirty = text !== original;
  useHoldUnsavedEdits(dirty);
  const validate = () => {
    const check = parseStepYaml(text);
    if (!check.ok) {
      setError(check.error ?? null);
      setChecked(null);
      return false;
    }
    setError(null);
    setChecked({ text, warnings: checkStepSchema(schema, check.value) });
    return true;
  };
  const apply = () => {
    if (readOnly || !dirty || !validate()) return;
    onEdit({ kind: 'replaceStepYaml', step: step.key, yaml: text });
  };

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
        <span className="font-medium">{ts('Step YAML')}</span>
        {dirty && (
          <span className="inline-flex items-center gap-1.5 rounded border bg-muted px-1.5 py-0.5 text-[11px]">
            <span className="size-1.5 rounded-full bg-foreground" aria-hidden />
            {ts('Not applied yet')}
          </span>
        )}
      </div>
      <MonacoField
        value={text}
        language="yaml"
        lines={12}
        readOnly={readOnly}
        ariaLabel={ts('Step YAML')}
        candidatesAtPath={candidatesAtPath}
        onChange={(next) => {
          setText(next);
          setError(null);
          setChecked(null);
        }}
      />
      {error && (
        <p
          role="alert"
          className="flex items-start gap-1.5 rounded-md border bg-muted/30 p-2 text-xs [overflow-wrap:anywhere]"
        >
          <TriangleAlert
            className="size-3.5 shrink-0 text-destructive"
            aria-hidden
          />
          {error.line !== undefined
            ? ts('Line {line}, column {column}: {message}', {
                line: error.line,
                column: error.column ?? 1,
                message: ts(error.message),
              })
            : ts(error.message)}
        </p>
      )}
      {warnings?.length === 0 && (
        <p
          role="status"
          className="flex items-center gap-1.5 text-xs text-muted-foreground"
        >
          <Check className="size-3.5" aria-hidden />
          {ts('YAML syntax is valid')}
        </p>
      )}
      {warnings && warnings.length > 0 && (
        <ul
          className="space-y-1 rounded-md border bg-muted/30 p-2 text-xs"
          aria-label={ts('Schema warnings')}
        >
          {warnings.map((warning) => (
            <li
              key={warning}
              className="flex items-start gap-1.5 [overflow-wrap:anywhere]"
            >
              <TriangleAlert
                className="size-3.5 shrink-0 text-warning"
                aria-hidden
              />
              {warning}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <div className="flex flex-wrap items-center justify-end gap-1">
          <Button
            type="button"
            size="xs"
            className="mr-auto"
            onClick={validate}
          >
            <FileCheck2 aria-hidden />
            {ts('Check step YAML')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={!dirty && !error && !warnings}
            onClick={() => {
              setText(original);
              setError(null);
              setChecked(null);
            }}
          >
            <I18nText text="Reset" />
          </Button>
          <Button
            type="button"
            size="xs"
            variant="primary"
            disabled={!dirty}
            onClick={apply}
          >
            <I18nText text="Apply" />
          </Button>
        </div>
      )}
    </div>
  );
}
