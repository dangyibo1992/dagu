// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { useState } from 'react';
import { AlertCircle, Eye, EyeOff, LockKeyhole, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useI18n } from '@/i18n/I18nProvider';
import { cn } from '@/lib/utils';

export function AuthError({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-md border border-destructive/25 bg-destructive/5 p-2.5 text-sm text-destructive"
    >
      <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="[overflow-wrap:anywhere]">{message}</span>
    </div>
  );
}

type AuthFieldProps = {
  id: 'username' | 'password' | 'confirmPassword';
  value: string;
  onChange: (value: string) => void;
  busy: boolean;
  creating?: boolean;
  error?: string;
  hint?: string;
};

export function AuthField({
  id,
  value,
  onChange,
  busy,
  creating,
  error,
  hint,
}: AuthFieldProps) {
  const { t, ts } = useI18n();
  const [visible, setVisible] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const secret = id !== 'username';
  const revealed = visible && !busy;
  const Icon = secret ? LockKeyhole : UserRound;
  const label =
    id === 'confirmPassword'
      ? t('setup.confirmPassword')
      : id === 'username'
        ? t('auth.username')
        : t('auth.password');
  const toggle =
    id === 'confirmPassword'
      ? ts(revealed ? 'Hide confirmation' : 'Show confirmation')
      : ts(revealed ? 'Hide password' : 'Show password');

  return (
    <div
      className="space-y-1.5"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setVisible(false);
          setCapsLock(false);
        }
      }}
      onKeyDown={(event) => {
        if (
          event.key === 'Escape' ||
          (event.key === 'Enter' && event.target instanceof HTMLInputElement)
        )
          setVisible(false);
        if (secret) setCapsLock(event.getModifierState('CapsLock'));
      }}
      onKeyUp={(event) => {
        if (secret) setCapsLock(event.getModifierState('CapsLock'));
      }}
    >
      <Label htmlFor={id} className="text-sm">
        {label}
      </Label>
      <div className="relative">
        <Icon
          aria-hidden
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          id={id}
          type={secret && !revealed ? 'password' : 'text'}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          required
          readOnly={busy}
          autoComplete={
            secret
              ? creating
                ? 'new-password'
                : 'current-password'
              : 'username'
          }
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={!secret}
          aria-invalid={!!error}
          aria-describedby={error || hint ? id + '-hint' : undefined}
          className={cn(
            'h-10 pl-9 text-base sm:h-9 sm:text-sm',
            secret && 'pr-10'
          )}
        />
        {secret && (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            title={toggle}
            aria-controls={id}
            disabled={busy}
            className="absolute right-1 top-1/2 size-8 -translate-y-1/2 sm:size-7"
            onClick={() => setVisible((shown) => !shown)}
          >
            {revealed ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
            <span className="sr-only">{toggle}</span>
          </Button>
        )}
      </div>
      {(error || hint) && (
        <p
          id={id + '-hint'}
          role={error ? 'alert' : undefined}
          className={cn(
            'text-xs',
            error ? 'text-destructive' : 'text-muted-foreground'
          )}
        >
          {error || hint}
        </p>
      )}
      {capsLock && !busy && (
        <p role="status" className="text-xs text-muted-foreground">
          {ts('Caps Lock is on')}
        </p>
      )}
    </div>
  );
}
