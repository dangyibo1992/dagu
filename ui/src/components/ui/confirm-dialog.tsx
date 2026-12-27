// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Check, X } from 'lucide-react';
import React from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  type DialogLayer,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { I18nText } from '@/i18n/I18nText';

type ConfirmDialogProps = {
  title: string;
  buttonText: string;
  children: React.ReactNode;
  visible: boolean;
  dismissModal: () => void;
  /**
   * Disables Cancel while a request that the dialog reports on is under
   * way. Escape and outside clicks are ignored meanwhile.
   */
  cancelDisabled?: boolean;
  onSubmit: () => void;
  submitDisabled?: boolean;
  fullscreen?: boolean;
  contentClassName?: string;
  headerClassName?: string;
  bodyClassName?: string;
  footerClassName?: string;
  /** 'raised' puts the dialog above the node view; see DialogLayer. */
  layer?: DialogLayer;
  /** A short second choice between Cancel and the confirm button. */
  secondary?: { text: string; onClick: () => void };
  /**
   * When false, Enter confirms only on the confirm button itself, never
   * from elsewhere in the dialog. A choice that a refresh can take away
   * passes false, so Enter cannot confirm what is no longer shown.
   */
  submitOnEnter?: boolean;
  /**
   * The button that has the focus when the dialog opens. 'confirm' is the
   * default: Enter confirms. A destructive question passes 'cancel'.
   */
  initialFocus?: 'confirm' | 'cancel';
  /**
   * When true, the focus goes back to the element that had it before the
   * dialog opened, if that element is still on the page.
   */
  restoreFocus?: boolean;
  /**
   * Runs when the dialog closes, before the focus moves. Preventing the
   * event's default keeps the focus where the handler put it.
   */
  onCloseAutoFocus?: (event: Event) => void;
};

function ConfirmDialog({
  children,
  title,
  buttonText,
  visible,
  dismissModal,
  cancelDisabled = false,
  onSubmit,
  submitDisabled = false,
  fullscreen = false,
  contentClassName,
  headerClassName,
  bodyClassName,
  footerClassName,
  layer,
  secondary,
  submitOnEnter = true,
  initialFocus = 'confirm',
  restoreFocus = false,
  onCloseAutoFocus,
}: ConfirmDialogProps) {
  const cancelButtonRef = React.useRef<HTMLButtonElement>(null);
  const submitButtonRef = React.useRef<HTMLButtonElement>(null);
  const returnTo = React.useRef<HTMLElement | null>(null);
  const contentRef = React.useRef<HTMLDivElement>(null);
  const customBody = fullscreen || !!bodyClassName;

  return (
    <Dialog
      open={visible}
      onOpenChange={(open) => {
        if (!open && !cancelDisabled) dismissModal();
      }}
    >
      <DialogContent
        ref={contentRef}
        aria-busy={cancelDisabled || undefined}
        fullscreen={fullscreen}
        layer={layer}
        hideCloseButton={cancelDisabled}
        className={cn(
          !fullscreen &&
            !contentClassName &&
            'w-[calc(100%-1rem)] rounded-xl sm:max-w-[500px] grid-rows-[auto_minmax(3rem,1fr)_auto] gap-3',
          contentClassName
        )}
        onKeyDown={(event) => {
          // Portal events bubble through React. A nested dialog, link or
          // editable control must never confirm the surrounding dialog.
          if (!visible || event.defaultPrevented || event.key !== 'Enter')
            return;
          if (
            event.target !== event.currentTarget &&
            event.target !== submitButtonRef.current
          )
            return;
          if (
            event.repeat ||
            event.nativeEvent.isComposing ||
            event.keyCode === 229
          ) {
            event.preventDefault();
            return;
          }
          // The buttons have their own native Enter behavior.
          if (
            event.target === event.currentTarget &&
            submitOnEnter &&
            initialFocus === 'confirm' &&
            !submitDisabled
          ) {
            event.preventDefault();
            submitButtonRef.current?.click();
          }
        }}
        onOpenAutoFocus={(event) => {
          const active = document.activeElement;
          returnTo.current = active instanceof HTMLElement ? active : null;
          event.preventDefault();
          // A disabled button cannot take the focus.
          const target =
            initialFocus === 'cancel' || submitDisabled
              ? cancelButtonRef.current
              : submitButtonRef.current;
          (target?.disabled ? contentRef.current : target)?.focus();
        }}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event);
          if (event.defaultPrevented || !restoreFocus) return;
          event.preventDefault();
          if (returnTo.current?.isConnected) returnTo.current.focus();
          returnTo.current = null;
        }}
      >
        <DialogHeader className={headerClassName}>
          <DialogTitle>{title}</DialogTitle>
          {customBody && (
            <DialogDescription className="sr-only">
              <I18nText text="Confirm the requested action." />
            </DialogDescription>
          )}
        </DialogHeader>

        {customBody ? (
          <div className={cn('py-4', bodyClassName)}>{children}</div>
        ) : (
          <DialogDescription
            asChild
            className="min-h-0 overflow-y-auto overscroll-contain py-4 text-foreground"
          >
            <div>{children}</div>
          </DialogDescription>
        )}

        <DialogFooter
          className={cn(
            !fullscreen &&
              !footerClassName &&
              'gap-2 border-t sm:space-x-0 [&>button]:h-auto [&>button]:min-h-9 [&>button]:max-w-full [&>button]:whitespace-normal [&>button]:py-1.5 [&>button]:[overflow-wrap:anywhere]',
            footerClassName
          )}
        >
          <Button
            ref={cancelButtonRef}
            type="button"
            variant="ghost"
            disabled={cancelDisabled}
            onClick={dismissModal}
          >
            <X className="h-4 w-4" />
            <I18nText text={'Cancel'} />
          </Button>
          {secondary && (
            <Button type="button" variant="outline" onClick={secondary.onClick}>
              {secondary.text}
            </Button>
          )}
          <Button
            ref={submitButtonRef}
            type="button"
            variant="primary"
            disabled={submitDisabled}
            onClick={onSubmit}
          >
            <Check className="h-4 w-4" />
            {buttonText}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export type { ConfirmDialogProps };
export { ConfirmDialog };
export default ConfirmDialog;
