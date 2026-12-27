// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { FieldProps } from '@rjsf/utils';
import { Plus, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactElement } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ReferenceInput } from '@/features/visual-editor/references';
import { useI18n } from '@/i18n/I18nProvider';
import { I18nText } from '@/i18n/I18nText';
import type { ReferenceCandidate } from '../../contracts';
import { contextCandidates } from './ReferenceTextWidget';

export interface KeyValueEditorProps {
  value: Record<string, string>;
  readOnly: boolean;
  onChange(next: Record<string, string>): void;
  /** References that a value can take. */
  candidates: ReferenceCandidate[];
  /** Narrows the references of a row by the keys of that row and the rows after it. */
  rowCandidates?(keysFromRow: ReadonlySet<string>): ReferenceCandidate[];
  /** Accessible name of the editor, for example the field label. */
  label?: string;
}

interface Row {
  key: string;
  value: string;
}

function toRows(value: Record<string, string>): Row[] {
  return Object.entries(value).map(([key, item]) => ({
    key,
    value: String(item ?? ''),
  }));
}

// A Map and Object.fromEntries keep keys such as `toString` and `__proto__`
// as plain own keys.
function toObject(rows: Row[]): Record<string, string> {
  const result = new Map<string, string>();
  for (const row of rows) {
    const key = row.key.trim();
    if (key && !result.has(key)) {
      result.set(key, row.value);
    }
  }
  return Object.fromEntries(result);
}

// The keys that more than one row has: a map holds one value for each key.
function duplicateKeys(rows: Row[]): Set<string> {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const row of rows) {
    const key = row.key.trim();
    if (!key) continue;
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return duplicates;
}

function sameObject(
  a: Record<string, string>,
  b: Record<string, string>
): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key, index) => Object.keys(b)[index] === key && a[key] === b[key]
    )
  );
}

/**
 * Rows of key and value inputs. A change is sent when an input loses the
 * focus, or at once when a row is removed. Rows with an empty key are kept
 * on screen but not sent. While two rows have the same key, nothing is sent
 * and their keys show as invalid. The rows reset when `value` changes from
 * outside.
 */
export function KeyValueEditor({
  value,
  readOnly,
  onChange,
  candidates,
  rowCandidates,
  label,
}: KeyValueEditorProps): ReactElement {
  const { ts } = useI18n();
  const [rows, setRows] = useState<Row[]>(() => toRows(value));
  const lastSent = useRef(value);
  const notice = useId();
  const newKey = useRef<HTMLInputElement>(null);
  const focusNewRow = useRef(false);

  useEffect(() => {
    if (focusNewRow.current) {
      focusNewRow.current = false;
      newKey.current?.focus();
    }
  }, [rows.length]);

  useEffect(() => {
    if (!sameObject(value, lastSent.current)) {
      lastSent.current = value;
      setRows(toRows(value));
    }
  }, [value]);

  const duplicates = duplicateKeys(rows);
  const incomplete = rows.some((row) => !row.key.trim() && row.value !== '');

  const commit = (next: Row[]) => {
    if (duplicateKeys(next).size > 0) {
      return;
    }
    const object = toObject(next);
    if (!sameObject(object, lastSent.current)) {
      lastSent.current = object;
      onChange(object);
    }
  };

  const update = (index: number, patch: Partial<Row>) =>
    setRows((current) =>
      current.map((row, i) => (i === index ? { ...row, ...patch } : row))
    );

  return (
    <div
      className="@container min-w-0 space-y-1.5"
      role="group"
      aria-label={label}
    >
      {rows.map((row, index) => (
        <div
          key={index}
          role="group"
          aria-label={ts('Entry {index}', { index: index + 1 })}
          className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-1 rounded-md border bg-muted/30 p-1 @[20rem]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto]"
        >
          <Input
            ref={index === rows.length - 1 ? newKey : undefined}
            className="h-7 min-w-0 px-2 font-mono text-xs aria-invalid:border-destructive"
            value={row.key}
            placeholder={ts('Key')}
            aria-label={ts('Key')}
            aria-invalid={duplicates.has(row.key.trim()) || undefined}
            aria-describedby={
              duplicates.has(row.key.trim()) || (!row.key.trim() && row.value)
                ? notice
                : undefined
            }
            disabled={readOnly}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => update(index, { key: event.target.value })}
            onBlur={() => commit(rows)}
          />
          <div className="col-span-2 min-w-0 @[20rem]:col-span-1">
            <ReferenceInput
              value={row.value}
              placeholder={ts('Value')}
              aria-label={ts('Value')}
              disabled={readOnly}
              candidates={
                rowCandidates?.(
                  new Set(rows.slice(index).map((r) => r.key.trim()))
                ) ?? candidates
              }
              onChange={(text) => update(index, { value: text })}
              onBlur={() => commit(rows)}
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="col-start-2 row-start-1 text-muted-foreground @[20rem]:col-start-3"
            aria-label={ts('Remove')}
            title={ts('Remove')}
            disabled={readOnly}
            onClick={() => {
              const next = rows.filter((_, i) => i !== index);
              setRows(next);
              commit(next);
            }}
          >
            <X />
          </Button>
        </div>
      ))}
      {(duplicates.size > 0 || incomplete) && (
        <p id={notice} role="status" className="text-xs text-destructive">
          {duplicates.size > 0 && ts('Use unique keys to apply these changes.')}
          {duplicates.size > 0 && incomplete && ' '}
          {incomplete && ts('Values without a key are not saved.')}
        </p>
      )}
      {!readOnly && (
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={() => {
            focusNewRow.current = true;
            setRows((current) => [...current, { key: '', value: '' }]);
          }}
        >
          <Plus />
          <I18nText text="Add entry" />
        </Button>
      )}
    </div>
  );
}

function stringMap(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      typeof item === 'string' ? item : JSON.stringify(item),
    ])
  );
}

/**
 * rjsf field for a map of strings (`additionalProperties: {type: string}`),
 * such as HTTP headers. A removed row removes its key.
 */
export function KeyValueField(props: FieldProps): ReactElement {
  const {
    formData,
    onChange,
    fieldPathId,
    disabled,
    readonly,
    schema,
    name,
    required,
    registry,
  } = props;
  const label = schema.title ?? name;
  return (
    <div className="space-y-1">
      <div className="text-xs font-medium text-foreground">
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </div>
      {schema.description ? (
        <p className="text-xs text-muted-foreground">{schema.description}</p>
      ) : null}
      <KeyValueEditor
        label={label}
        value={stringMap(formData)}
        readOnly={Boolean(disabled || readonly)}
        candidates={contextCandidates(registry.formContext)}
        onChange={(next) =>
          onChange(
            Object.keys(next).length > 0 ? next : undefined,
            fieldPathId.path
          )
        }
      />
    </div>
  );
}
