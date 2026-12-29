// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Check, ChevronDown, ChevronRight } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  DateTimeRangeEditor,
  pickerWidth,
} from '@/components/ui/date-time-range-editor';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useI18n } from '@/i18n/I18nProvider';
import { cn } from '@/lib/utils';

const quick = [
  { id: '5m', short: '5 min', label: 'Last 5 minutes', seconds: 300 },
  { id: '15m', short: '15 min', label: 'Last 15 minutes', seconds: 900 },
] as const;
const more = [
  { id: '1h', short: '1 hour', label: 'Last hour', seconds: 3600 },
  { id: '6h', short: '6 hours', label: 'Last 6 hours', seconds: 6 * 3600 },
  { id: '24h', short: '24 hours', label: 'Last 24 hours', seconds: 24 * 3600 },
  { id: '72h', short: '3 days', label: 'Last 3 days', seconds: 72 * 3600 },
] as const;

export function resourceWindow(id: string | null) {
  return [...quick, ...more].find((item) => item.id === id) ?? quick[1];
}

type Range = { from: number; to: number };
type Preset = ReturnType<typeof resourceWindow>;
type Props = {
  preset: Preset;
  fixed?: Range;
  onChange: (id: Preset['id'], range?: Range) => void;
};

const buttonStyle =
  'min-h-7 aria-pressed:bg-foreground aria-pressed:text-background [&_svg]:size-3.5';

export function ResourceRangeMenu({ preset, fixed, onChange }: Props) {
  const { ts } = useI18n();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Range & { modal: boolean }>();
  const trigger = useRef<HTMLButtonElement>(null);
  const editor = useRef<HTMLDivElement>(null);
  const custom = useRef<HTMLDivElement>(null);
  const long = more.find((item) => item.id === preset.id);

  // On desktop the editor replaces the list in the same open popover.
  useLayoutEffect(() => {
    (draft ? editor.current : custom.current)?.focus({ preventScroll: true });
  }, [draft]);

  const panel = draft && (
    <DateTimeRangeEditor
      from={draft.from}
      to={draft.to}
      min={1}
      onBack={() => setDraft(undefined)}
      onApply={(from, to) => {
        setOpen(false);
        onChange('15m', { from, to });
      }}
    />
  );

  return (
    <div
      role="group"
      aria-label={ts('Resource history range')}
      className="inline-flex flex-wrap gap-1 rounded-md border bg-card p-0.5"
    >
      {quick.map(({ id, short, label }) => (
        <Button
          key={id}
          data-testid={'resource-window-' + id}
          size="xs"
          variant="ghost"
          aria-pressed={!fixed && preset.id === id}
          title={ts(label)}
          onClick={() => onChange(id)}
          className={buttonStyle}
        >
          {ts(short)}
        </Button>
      ))}
      <DropdownMenu
        modal={false}
        open={open && !draft?.modal}
        onOpenChange={(next) => {
          if (next) setDraft(undefined);
          setOpen(next);
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button
            ref={trigger}
            data-testid="resource-window-more"
            size="xs"
            variant="ghost"
            aria-pressed={!!fixed || !!long}
            className={buttonStyle}
          >
            {ts(fixed ? 'Custom' : (long?.short ?? 'More'))}
            <ChevronDown aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          collisionPadding={8}
          onCloseAutoFocus={(event) => {
            if (draft?.modal) event.preventDefault();
          }}
          role={draft ? 'dialog' : 'menu'}
          aria-orientation={draft ? undefined : 'vertical'}
          aria-labelledby={undefined}
          aria-label={ts(draft ? 'Custom range' : 'Resource history range')}
          onPointerDownOutside={(event) => {
            // The panel has its own label instead of the trigger's current value.
            if (trigger.current?.contains(event.target as Node)) {
              event.preventDefault();
            }
          }}
          className={cn(
            'max-h-[var(--radix-dropdown-menu-content-available-height)] max-w-[calc(100vw-1rem)] overflow-y-auto',
            draft ? cn(pickerWidth, 'p-0') : 'w-48'
          )}
        >
          {draft ? (
            <div
              ref={editor}
              tabIndex={-1}
              className="outline-none"
              // Keep Tab, digit entry and arrow keys out of menu typeahead.
              onKeyDown={(event) => {
                if (event.key !== 'Escape') event.stopPropagation();
              }}
            >
              {!draft.modal && panel}
            </div>
          ) : (
            <>
              {more.map(({ id, label }) => {
                const selected = !fixed && id === preset.id;
                return (
                  <DropdownMenuItem
                    key={id}
                    role="menuitemradio"
                    aria-checked={selected}
                    data-testid={'resource-window-' + id}
                    className="min-h-8 justify-between gap-2 text-xs"
                    onSelect={() => onChange(id)}
                  >
                    {ts(label)}
                    {selected && <Check className="size-3.5" aria-hidden />}
                  </DropdownMenuItem>
                );
              })}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                ref={custom}
                data-testid="resource-window-custom"
                className="min-h-8 justify-between gap-2 text-xs"
                aria-haspopup="dialog"
                aria-current={!!fixed}
                onSelect={(event) => {
                  event.preventDefault();
                  const to = Math.floor(Date.now() / 1000);
                  // Keep the same editor mounted if the phone rotates.
                  setDraft({
                    ...(fixed ?? { from: to - preset.seconds, to }),
                    modal: window.innerWidth < 640,
                  });
                }}
              >
                {ts('Custom range')}
                {fixed ? (
                  <Check className="size-3.5" aria-hidden />
                ) : (
                  <ChevronRight className="size-3.5" aria-hidden />
                )}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={open && !!draft?.modal} onOpenChange={setOpen}>
        <DialogContent
          hideCloseButton
          aria-describedby={undefined}
          className={cn(pickerWidth, 'gap-0 rounded-xl p-0')}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            (custom.current ?? trigger.current)?.focus();
          }}
        >
          <DialogTitle className="sr-only">{ts('Custom range')}</DialogTitle>
          {draft?.modal && panel}
        </DialogContent>
      </Dialog>
    </div>
  );
}
