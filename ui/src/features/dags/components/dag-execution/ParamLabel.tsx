// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/I18nProvider';
import { cn } from '@/lib/utils';

/**
 * Labels a parameter control. When the label differs from the name, the
 * name is shown beside it and joins the control's accessible name, so the
 * identifier used in commands and references stays visible and parameters
 * that share a title stay distinguishable. A long name moves to its own
 * line instead of squeezing the label. The label text stays selectable so
 * a name can be copied.
 */
export function ParamLabel({
  id,
  htmlFor,
  name,
  label,
  className,
  children,
}: {
  id?: string;
  htmlFor: string;
  name?: string;
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label
      id={id}
      htmlFor={htmlFor}
      className={cn(
        'flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 text-sm leading-normal font-medium text-foreground',
        'peer-disabled:cursor-not-allowed peer-disabled:opacity-50',
        className
      )}
    >
      <span className="min-w-0 whitespace-normal [overflow-wrap:anywhere]">
        {children}
      </span>
      {name && name !== label && (
        <>
          {' '}
          <code className="min-w-0 rounded border bg-muted/40 px-1.5 py-0.5 whitespace-normal font-mono text-xs font-normal text-muted-foreground [overflow-wrap:anywhere]">
            {name}
          </code>
        </>
      )}
    </label>
  );
}

/** Keep defaults out of the label and tooltip, including for secret fields. */
export function ParamHint({
  name,
  required,
  atDefault,
  onReset,
}: {
  name: string;
  required?: boolean;
  atDefault: boolean;
  onReset?: () => void;
}) {
  const { ts } = useI18n();
  if (atDefault || onReset) {
    // Reserve the translated reset action's footprint even when the row wraps.
    return (
      <span className="inline-grid max-w-full justify-items-end">
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className={cn(
            'col-start-1 row-start-1 h-auto min-h-6 max-w-full shrink px-1.5 py-1 text-xs whitespace-normal',
            !onReset && 'invisible'
          )}
          aria-hidden={!onReset}
          disabled={!onReset}
          aria-label={ts('Reset {name} to default', { name })}
          onClick={onReset}
        >
          <RotateCcw aria-hidden />
          {ts('Reset to default')}
        </Button>
        {atDefault && (
          <span className="col-start-1 row-start-1 inline-flex items-center rounded bg-muted px-1.5 text-xs text-muted-foreground">
            {ts('Default')}
          </span>
        )}
      </span>
    );
  }
  return (
    <span
      className={cn(
        'text-xs text-muted-foreground',
        required && 'font-medium text-foreground'
      )}
    >
      {required ? ts('Required') : ts('Optional')}
    </span>
  );
}
