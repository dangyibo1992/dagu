// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * The issues button of the canvas toolbar: a triangle and the count of the
 * issues. It shows only while the document has errors, and it takes the place
 * of the Save button. Its popover lists the validation warnings, the
 * validation errors and the value-reference defects of the shown document.
 *
 * @module features/dags/components/dag-editor
 */
import { AlertTriangle, ArrowUpRight, CircleAlert, Wand2 } from 'lucide-react';
import { issueRows, issueText, type IssueRow } from './issueRows';
import React from 'react';
import { createPortal } from 'react-dom';
import type { components } from '@/api/v1/schema';
import { Button } from '@/components/ui/button';
import { ToggleButton, ToggleGroup } from '@/components/ui/toggle-group';
import type { QuickFix } from '@/features/visual-editor/doc/quickFixes';
import {
  plainIssueMessage,
  refineIssue,
  relativeFieldPath,
} from '@/features/visual-editor/inspector/issues';
import { useI18n } from '@/i18n/I18nProvider';
import { cn } from '@/lib/utils';
import { ValueReferenceNoticesButton } from '../value-reference-notices';
import { isDefect } from '../value-reference-notices/ValueReferenceNoticesButton';
import { useIconButtonLabels } from '@/components/ui/icon-button';

type ValidationIssue = components['schemas']['ValidationIssue'];
type ValueReferenceNotice = components['schemas']['ValueReferenceNotice'];

export interface IssuesPopoverProps {
  /** Live warnings while the text is dirty, else the saved ones. */
  warnings: string[];
  /** Live errors while the text is dirty, else the saved ones. */
  errors: string[];
  valueReferences?: ValueReferenceNotice[];
  /** Structured issues of the same validation: they give the step of a row. */
  issues?: ValidationIssue[];
  /**
   * Called with the server step name of a row, and the field path in the
   * step (`with.url`) when the issue names one. Without it, rows are text.
   */
  onRevealStep?(stepName: string, fieldPath?: string): void;
  /**
   * Called with the structured issue of a row, when it has one. It takes
   * the place of `onRevealStep` for that row: the host moves the cursor to
   * the line of the issue and shows its step.
   */
  onRevealIssue?(issue: ValidationIssue): void;
  /** The line of an issue in the text; the rows are sorted by it. */
  lineOf?(issue: ValidationIssue): number | null;
  /** Opens the popover each time that the number changes. */
  openRequest?: number;
  /** The quick fix of an issue, when it has one: its row shows a button. */
  quickFixOf?(issue: ValidationIssue): QuickFix | undefined;
  /** Called with the fixes to apply as one edit. */
  onQuickFix?(fixes: QuickFix[]): void;
}

const POSITION_PREFIX = /^\[\d+:\d+\]\s*/;
/** The step key at the start of a DAG field path: `steps[3]`, `handler_on.exit`. */
const STEP_KEY_PREFIX = /^(steps\[\d+\]|handler_on\.[^.[]+)\./;

interface StepTarget {
  step: string;
  field?: string;
}

interface ShownRow {
  message: string;
  target?: StepTarget;
  issue?: ValidationIssue;
  line?: number;
  fix?: QuickFix;
}

/** The field path inside its step, as the step form names it. */
function fieldInStep(
  stepPath: string | undefined,
  fieldPath: string | undefined
): string | undefined {
  const key = stepPath ?? (fieldPath && STEP_KEY_PREFIX.exec(fieldPath)?.[1]);
  return (key && relativeFieldPath(key, fieldPath)) || undefined;
}

function stepOnly(target: StepTarget | undefined): StepTarget | undefined {
  return target && { step: target.step };
}

/** Finds the step, and the field, of a message through the structured issues. */
function stepLocator(issues: ValidationIssue[]) {
  const byMessage = new Map<string, StepTarget>();
  const byField = new Map<string, StepTarget>();
  const keep = (
    map: Map<string, StepTarget>,
    key: string,
    target: StepTarget
  ) => {
    if (!map.has(key)) {
      map.set(key, target);
    }
  };
  for (const issue of issues) {
    if (!issue.stepName) {
      continue;
    }
    const target = {
      step: issue.stepName,
      field: fieldInStep(issue.stepPath, issue.fieldPath),
    };
    keep(byMessage, issue.message, target);
    keep(byMessage, issue.message.replace(POSITION_PREFIX, ''), target);
    if (issue.fieldPath) {
      keep(byField, issue.fieldPath, target);
    }
  }
  return (message: string, fieldPath?: string): StepTarget | undefined => {
    const found =
      byMessage.get(message) ??
      byMessage.get(message.replace(POSITION_PREFIX, ''));
    if (found) {
      return found;
    }
    return fieldPath ? byField.get(fieldPath) : undefined;
  };
}

export function IssuesPopover({
  warnings,
  errors,
  valueReferences = [],
  issues = [],
  onRevealStep,
  onRevealIssue,
  lineOf,
  openRequest = 0,
  quickFixOf,
  onQuickFix,
}: IssuesPopoverProps) {
  const { ts } = useI18n();
  const [open, setOpen] = React.useState(false);
  const [filter, setFilter] = React.useState('all');
  // In the tools sheet of a phone the button says its name.
  const labeled = useIconButtonLabels();
  const anchorRef = React.useRef<HTMLButtonElement>(null);
  const panelId = React.useId();
  const rows = React.useMemo(
    () => issueRows({ warnings, errors, issues }),
    [warnings, errors, issues]
  );
  // A runtime-only notice names a value that a run supplies: it is no issue
  // of the spec, and only the details dialog lists it.
  const defects = React.useMemo(
    () => valueReferences.filter(isDefect),
    [valueReferences]
  );
  const count = rows.warnings.length + rows.errors.length + defects.length;
  const shownCount = count;
  // Errors block the save and the button is red; warnings alone do not, and
  // it has the colour of a warning.
  const blocking = rows.errors.length > 0;

  // A count that falls to zero is announced too, once there were issues.
  const [hadIssues, setHadIssues] = React.useState(shownCount > 0);
  React.useEffect(() => {
    if (shownCount > 0) {
      setHadIssues(true);
    } else {
      setOpen(false);
    }
  }, [shownCount]);

  const stepOf = React.useMemo(() => stepLocator(issues), [issues]);

  // A request from the host (Ctrl+S with errors) opens the list.
  const handledRequest = React.useRef(openRequest);
  React.useEffect(() => {
    if (openRequest === handledRequest.current) return;
    handledRequest.current = openRequest;
    if (shownCount > 0) {
      setFilter('all');
      setOpen(true);
    }
  }, [openRequest, shownCount]);

  const shown = React.useCallback(
    (list: IssueRow[]): ShownRow[] => {
      const result = list.map((row, index) => {
        const issue = row.issue && refineIssue(row.issue, ts);
        // The issue of the row names its step: two steps can share a message.
        const target = issue?.stepName
          ? {
              step: issue.stepName,
              field: fieldInStep(issue.stepPath, issue.fieldPath),
            }
          : stepOf(row.message);
        const line = row.issue
          ? lineOf
            ? lineOf(row.issue)
            : row.issue.line
          : undefined;
        return {
          index,
          row: {
            message: issueText(
              plainIssueMessage(issue?.message ?? row.message),
              ts
            ),
            target,
            issue: row.issue,
            line: line ?? undefined,
            fix: row.issue ? quickFixOf?.(row.issue) : undefined,
          } as ShownRow,
        };
      });
      // By line; a message without a line is about the whole file.
      return result
        .sort(
          (a, b) => (a.row.line ?? 0) - (b.row.line ?? 0) || a.index - b.index
        )
        .map((item) => item.row);
    },
    [lineOf, quickFixOf, stepOf, ts]
  );
  const errorRows = React.useMemo(() => shown(rows.errors), [shown, rows]);
  const warningRows = React.useMemo(() => shown(rows.warnings), [shown, rows]);
  const categories = [
    { id: 'errors', label: ts('Errors'), count: errorRows.length },
    { id: 'warnings', label: ts('Warnings'), count: warningRows.length },
    { id: 'references', label: ts('References'), count: defects.length },
  ].filter((group) => group.count > 0);
  // A fix may remove the last issue of the selected type.
  const active =
    categories.length > 1 && categories.some((group) => group.id === filter)
      ? filter
      : 'all';
  const close = React.useCallback(() => setOpen(false), []);
  // Each fix once: one fix can answer several issues of a step.
  const fixes = React.useMemo(
    () => [
      ...new Set(
        [...errorRows, ...warningRows].flatMap((row) =>
          row.fix ? [row.fix] : []
        )
      ),
    ],
    [errorRows, warningRows]
  );
  const applyFixes = onQuickFix
    ? (list: QuickFix[]) => {
        onQuickFix(list);
      }
    : undefined;
  const reveal =
    onRevealStep || onRevealIssue
      ? (row: ShownRow) => {
          setOpen(false);
          if (row.issue && onRevealIssue) {
            onRevealIssue(row.issue);
          } else if (row.target && onRevealStep) {
            if (row.target.field) {
              onRevealStep(row.target.step, row.target.field);
            } else {
              onRevealStep(row.target.step);
            }
          }
        }
      : undefined;
  // A row is a button only when `reveal` acts on it.
  const canReveal = (row: ShownRow) =>
    row.issue && onRevealIssue
      ? row.target !== undefined || row.line !== undefined
      : row.target !== undefined && !!onRevealStep;

  const announcement =
    shownCount > 0
      ? ts(shownCount === 1 ? '{count} issue' : '{count} issues', {
          count: shownCount,
        })
      : hadIssues
        ? ts('No issues')
        : '';

  return (
    <>
      <span role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>
      {shownCount > 0 && (
        <>
          <Button
            ref={anchorRef}
            type="button"
            variant="outline"
            size="xs"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={panelId}
            aria-label={ts('Issues ({count})', { count: shownCount })}
            title={
              blocking
                ? ts('Fix the issues before you save ({count})', {
                    count: shownCount,
                  })
                : ts('Issues ({count})', { count: shownCount })
            }
            data-testid="issues-slot"
            // The height of the Save button, which this one replaces. The
            // toolbar gives both the same box, so that nothing moves. The red
            // is the one of the trash button: the destructive token. In the
            // tools sheet of a phone it says its name.
            className={cn(
              'justify-start gap-1 px-2',
              blocking
                ? 'border-destructive text-destructive hover:bg-destructive/10 hover:text-destructive'
                : 'border-warning/40 text-warning hover:bg-warning/10 hover:text-warning',
              labeled ? 'h-9 w-full gap-2 px-2.5 text-sm' : 'h-7'
            )}
            onClick={() => {
              setFilter('all');
              setOpen((open) => !open);
            }}
          >
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            {labeled && (
              <span aria-hidden="true">
                {ts('Issues ({count})', { count: shownCount })}
              </span>
            )}
            <span
              aria-hidden="true"
              data-testid="issues-slot-count"
              className={cn(
                'text-xs font-semibold tabular-nums leading-none',
                labeled && 'sr-only'
              )}
            >
              {shownCount}
            </span>
          </Button>
          <AnchoredPopover
            id={panelId}
            open={open}
            onClose={close}
            anchorRef={anchorRef}
            label={ts('Issues')}
            className="w-[26rem] p-0"
            // The value-reference dialog lives in the panel: it must stay
            // mounted while the dialog shows.
            keepMounted
          >
            <header className="space-y-2 border-b bg-popover px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">
                  {ts('Issues ({count})', { count })}
                </h2>
                {active === 'all' && applyFixes && fixes.length > 1 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    data-testid="issues-fix-all"
                    title={ts('Apply every quick fix as one edit')}
                    onClick={() => applyFixes(fixes)}
                  >
                    <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                    {ts('Fix all ({count})', { count: fixes.length })}
                  </Button>
                )}
              </div>
              {blocking && (
                <p className="text-xs text-muted-foreground">
                  {ts('Fix errors before saving.')}
                </p>
              )}
              {categories.length > 1 && (
                <ToggleGroup
                  aria-label={ts('Filter by issue type')}
                  className="flex w-full flex-wrap"
                >
                  {[{ id: 'all', label: ts('All'), count }, ...categories].map(
                    (group) => (
                      <ToggleButton
                        key={group.id}
                        value={group.id}
                        groupValue={active}
                        className="h-auto min-h-7 flex-1 gap-1 px-2 py-1 tabular-nums aria-pressed:bg-foreground aria-pressed:text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        onClick={() => setFilter(group.id)}
                      >
                        {group.label} {group.count}
                      </ToggleButton>
                    )
                  )}
                </ToggleGroup>
              )}
            </header>
            {(active === 'all' || active === 'errors') && (
              <IssueGroup
                title={ts('Errors')}
                tone="error"
                rows={errorRows}
                onReveal={reveal}
                canReveal={canReveal}
                onFix={applyFixes}
              />
            )}
            {(active === 'all' || active === 'warnings') && (
              <IssueGroup
                title={ts('Warnings')}
                rows={warningRows}
                onReveal={reveal}
                canReveal={canReveal}
                onFix={applyFixes}
              />
            )}
            {(active === 'all' || active === 'references') && (
              <IssueGroup
                title={ts('Value references')}
                rows={defects.map((notice) => ({
                  message: plainIssueMessage(notice.message),
                  // A notice is about a reference in a value: its row shows
                  // the step only.
                  target: stepOnly(stepOf(notice.message, notice.fieldPath)),
                }))}
                onReveal={reveal}
                canReveal={canReveal}
              >
                {/* The dialog opens over the page: the popover closes first.
                  It lists the runtime-only notices too, apart. */}
                {valueReferences.length > 0 && (
                  <div className="px-2 pt-1" onClickCapture={close}>
                    <ValueReferenceNoticesButton
                      notices={valueReferences}
                      label="Details"
                      description={ts(
                        'Value-reference notices produced while loading this spec.'
                      )}
                      variant="outline"
                    />
                  </div>
                )}
              </IssueGroup>
            )}
          </AnchoredPopover>
        </>
      )}
    </>
  );
}

function IssueGroup({
  title,
  rows,
  tone = 'warning',
  onReveal,
  canReveal,
  onFix,
  children,
}: {
  title: string;
  rows: ShownRow[];
  tone?: 'warning' | 'error';
  onReveal?(row: ShownRow): void;
  /** True when `onReveal` acts on the row; any other row is text. */
  canReveal?(row: ShownRow): boolean;
  onFix?(fixes: QuickFix[]): void;
  children?: React.ReactNode;
}) {
  const { ts } = useI18n();
  const headingId = React.useId();
  // A group with no rows shows only for its children, such as a details
  // button, and its heading names no problem.
  if (rows.length === 0 && !children) {
    return null;
  }
  return (
    <section aria-labelledby={headingId}>
      <h3
        id={headingId}
        className="flex items-center gap-1.5 bg-muted/50 px-3 py-1.5 text-xs font-semibold tabular-nums"
      >
        {rows.length > 0 &&
          (tone === 'error' ? (
            <CircleAlert className="size-3.5 text-destructive" aria-hidden />
          ) : (
            <AlertTriangle className="size-3.5 text-warning" aria-hidden />
          ))}
        {title} ({rows.length})
      </h3>
      <ul className="divide-y divide-border">
        {rows.map((row, index) => {
          const meta = [
            row.target?.step,
            row.target?.field,
            row.line !== undefined
              ? ts('line {line}', { line: row.line })
              : undefined,
          ]
            .filter(Boolean)
            .join(' \u00b7 ');
          const actionable = onReveal && canReveal?.(row);
          const fix = row.fix;
          const fixLabel = fix && ts(fix.message, fix.params);
          const content = (
            <>
              <span className="block text-xs leading-5">{row.message}</span>
              {(meta || tone === 'error') && (
                <span className="mt-0.5 block font-mono text-[11px] text-muted-foreground">
                  {meta || ts('Workflow-level')}
                </span>
              )}
            </>
          );
          return (
            <li
              key={`${index}:${row.message}`}
              className="min-w-0 whitespace-normal [overflow-wrap:anywhere]"
            >
              {actionable ? (
                <button
                  type="button"
                  title={
                    row.target
                      ? ts('Show step {name}', { name: row.target.step })
                      : undefined
                  }
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  onClick={() => onReveal(row)}
                >
                  <span className="min-w-0">{content}</span>
                  <ArrowUpRight
                    aria-hidden
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                </button>
              ) : (
                <p className="px-3 py-2">{content}</p>
              )}
              {fix && fixLabel && onFix && (
                <button
                  type="button"
                  data-testid="issue-quick-fix"
                  aria-label={ts('Quick fix: {label}', {
                    label: fixLabel,
                  })}
                  title={fixLabel}
                  className="mx-3 mb-2 flex min-h-7 max-w-[calc(100%-1.5rem)] items-center gap-1.5 rounded-md border border-border px-2 py-1 text-left text-xs hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => onFix([fix])}
                >
                  <Wand2 className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{fixLabel}</span>
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {children}
    </section>
  );
}

export interface AnchoredPopoverProps {
  id?: string;
  className?: string;
  open: boolean;
  onClose(): void;
  anchorRef: React.RefObject<HTMLElement | null>;
  label: string;
  /** Keeps the content mounted, hidden, while the popover is closed. */
  keepMounted?: boolean;
  children: React.ReactNode;
}

/**
 * A non-modal panel under its anchor, on the right edge of the anchor. It
 * closes on Escape and on a pointer down outside the anchor and the panel.
 */
export function AnchoredPopover({
  id,
  className,
  open,
  onClose,
  anchorRef,
  label,
  keepMounted = false,
  children,
}: AnchoredPopoverProps) {
  const panelRef = React.useRef<HTMLDivElement>(null);
  // Set by a pointer down in the React tree of the panel, which includes
  // the dialogs that its content opens in portals.
  const pointerInsideRef = React.useRef(false);
  const [position, setPosition] = React.useState<React.CSSProperties>();

  React.useLayoutEffect(() => {
    if (!open) {
      return;
    }
    const place = () => {
      const rect = anchorRef.current?.getBoundingClientRect();
      if (rect) {
        const width = panelRef.current?.offsetWidth ?? 0;
        const above = rect.top - 12;
        const below = window.innerHeight - rect.bottom - 12;
        const flip =
          below < Math.min(320, window.innerHeight * 0.6) && above > below;
        setPosition({
          top: flip ? undefined : rect.bottom + 4,
          bottom: flip ? window.innerHeight - rect.top + 4 : undefined,
          maxHeight: Math.min(
            window.innerHeight * 0.6,
            Math.max(0, flip ? above : below)
          ),
          right: Math.max(
            8,
            Math.min(
              window.innerWidth - width - 8,
              window.innerWidth - rect.right
            )
          ),
        });
      }
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchorRef, open]);

  React.useEffect(() => {
    if (!open) {
      return;
    }
    if (panelRef.current) panelRef.current.scrollTop = 0;
    panelRef.current?.focus();
    const onPointerDown = (event: Event) => {
      const inside = pointerInsideRef.current;
      pointerInsideRef.current = false;
      if (inside || anchorRef.current?.contains(event.target as Node)) {
        return;
      }
      onClose();
    };
    const close = () => {
      anchorRef.current?.focus();
      onClose();
    };
    // An Esc in this layer closes it only, not the panel under it. An Esc of
    // another control, such as the find box of the code editor, goes on to
    // that control first.
    const onOwnEscape = (event: KeyboardEvent) => {
      const target = event.target as Node | null;
      const own =
        !target ||
        target === document ||
        target === document.body ||
        panelRef.current?.contains(target) ||
        anchorRef.current?.contains(target);
      if (event.key === 'Escape' && own) {
        event.stopPropagation();
        close();
      }
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onOwnEscape, true);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onOwnEscape, true);
      document.removeEventListener('keydown', onEscape);
    };
  }, [anchorRef, onClose, open]);

  if (!open && !keepMounted) {
    return null;
  }
  return createPortal(
    <div
      ref={panelRef}
      id={id}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      hidden={!open}
      onPointerDownCapture={() => {
        pointerInsideRef.current = true;
      }}
      className={cn(
        'fixed z-[70] max-h-[60vh] w-80 max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg outline-none',
        className
      )}
      style={position ?? undefined}
    >
      {children}
    </div>,
    document.body
  );
}
