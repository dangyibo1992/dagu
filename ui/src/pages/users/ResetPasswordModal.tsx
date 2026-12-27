// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { useState, useContext } from 'react';
import { useConfig } from '@/contexts/ConfigContext';
import { AppBarContext } from '@/contexts/AppBarContext';
import { getSessionHeaders } from '@/lib/authHeaders';
import { useI18n } from '@/i18n/I18nProvider';
import { components, UserAuthProvider } from '@/api/v1/schema';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AlertCircle, CheckCircle, KeyRound } from 'lucide-react';
import { I18nText } from '@/i18n/I18nText';
import { I18nProps } from '@/i18n/I18nProps';

type User = components['schemas']['User'];

type ResetPasswordModalProps = {
  open: boolean;
  user?: User;
  onClose: () => void;
};

export function ResetPasswordModal({
  open,
  user,
  onClose,
}: ResetPasswordModalProps) {
  const { ts, t } = useI18n();
  const config = useConfig();
  const appBarContext = useContext(AppBarContext);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const handleClose = () => {
    if (isLoading) return;
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
    setSuccess(false);

    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (
      !user ||
      isLoading ||
      success ||
      (user.authProvider && user.authProvider !== UserAuthProvider.builtin)
    )
      return;

    if (newPassword !== confirmPassword) {
      setError(t('setup.passwordsDoNotMatch'));
      return;
    }

    if (newPassword.length < 8) {
      setError(t('auth.passwordMinLength'));
      return;
    }

    setIsLoading(true);

    try {
      const remoteNode = encodeURIComponent(
        appBarContext.selectedRemoteNode || 'local'
      );
      const response = await fetch(
        `${config.apiURL}/users/${encodeURIComponent(user.id)}/reset-password?remoteNode=${remoteNode}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...getSessionHeaders(),
          },
          body: JSON.stringify({ newPassword }),
        }
      );

      if (!response.ok) throw new Error();
      setSuccess(true);
    } catch {
      setError(
        ts('Could not reset the password. Check the account and try again.')
      );
    } finally {
      setNewPassword('');
      setConfirmPassword('');
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && handleClose()}>
      <DialogContent
        hideCloseButton={isLoading}
        className="max-h-[90dvh] overflow-y-auto sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle className="pr-6 [overflow-wrap:anywhere]">
            <I18nText
              text="Reset Password for {username}"
              values={{ username: user?.username ?? '' }}
            />
          </DialogTitle>
          <DialogDescription className="text-xs [overflow-wrap:anywhere]">
            {ts('Node')} ·{' '}
            <bdi>{appBarContext.selectedRemoteNode || 'local'}</bdi>
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3">
          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-md border p-3 text-sm"
            >
              <AlertCircle className="h-4 w-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {success ? (
            <>
              <div
                role="status"
                className="flex items-center gap-2 rounded-md border p-3 text-sm"
              >
                <CheckCircle className="h-4 w-4 flex-shrink-0" />
                <span>
                  <I18nText text={'Password reset successfully!'} />
                </span>
              </div>
              <div className="flex justify-end">
                <Button type="button" autoFocus onClick={handleClose}>
                  {ts('Close')}
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="new-password" className="text-sm">
                  <I18nText text={'New Password'} />
                </Label>
                <I18nProps>
                  <Input
                    id="new-password"
                    type="password"
                    disabled={isLoading}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                    autoComplete="new-password"
                    className="h-9"
                    placeholder="Minimum 8 characters"
                  />
                </I18nProps>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="confirm-password" className="text-sm">
                  <I18nText text={'Confirm Password'} />
                </Label>
                <Input
                  id="confirm-password"
                  type="password"
                  disabled={isLoading}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  autoComplete="new-password"
                  className="h-9"
                />
              </div>

              <p aria-live="polite" className="text-xs text-muted-foreground">
                {newPassword.length < 8
                  ? ts('Minimum 8 characters')
                  : confirmPassword
                    ? newPassword === confirmPassword
                      ? ts('Passwords match')
                      : t('setup.passwordsDoNotMatch')
                    : ts('Confirm Password')}
              </p>
              <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={isLoading}
                  onClick={handleClose}
                >
                  <I18nText text={'Cancel'} />
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={
                    isLoading ||
                    newPassword.length < 8 ||
                    newPassword !== confirmPassword
                  }
                >
                  <KeyRound className="h-4 w-4" />
                  {isLoading ? (
                    <I18nText text={'Resetting...'} />
                  ) : (
                    <I18nText text={'Reset password'} />
                  )}
                </Button>
              </div>
            </>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
