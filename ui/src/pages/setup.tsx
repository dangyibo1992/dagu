import { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { AuthError, AuthField } from './AuthField';
import { AuthLayout } from '@/components/AuthLayout';
import { monitoringOfferKey } from '@/components/MonitoringOffer';
import { gettingStartedKey } from '@/features/activity/lib/gettingStarted';
import { forgetStoredValue } from '@/hooks/useStoredValue';
import { useI18n } from '@/i18n/I18nProvider';
import { requestedPath } from '@/lib/requestedPath';
import { UserPlus, Loader2 } from 'lucide-react';

function getErrorStatus(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null || !('status' in err)) {
    return undefined;
  }

  const status = (err as { status?: unknown }).status;
  return typeof status === 'number' ? status : undefined;
}

type SetupIssue =
  | 'shortName'
  | 'shortPassword'
  | 'mismatch'
  | 'invalidName'
  | 'weakPassword'
  | 'failed';

export default function SetupPage() {
  const { t, ts } = useI18n();
  const { setupRequired, setup, completeSetup } = useAuth();
  const navigate = useNavigate();
  // Where the visitor was going, which the login page also returns to.
  const { state } = useLocation();

  const [setupDone, setSetupDone] = useState(false);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<SetupIssue | null>(null);
  const [loading, setLoading] = useState(false);

  // Redirect away if setup is already complete (e.g., user navigated here directly).
  // Skip if we just completed setup ourselves — we handle navigation manually.
  useEffect(() => {
    if (!setupRequired && !setupDone) {
      navigate('/login', { replace: true, state });
    }
  }, [setupRequired, setupDone, navigate, state]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    const form = e.currentTarget;
    setError(null);

    const trimmedUsername = username.trim();
    if (trimmedUsername.length < 3) {
      setError('shortName');
      form.querySelector<HTMLInputElement>('#username')?.focus();
      return;
    }

    if (password.length < 8) {
      setError('shortPassword');
      form.querySelector<HTMLInputElement>('#password')?.focus();
      return;
    }

    if (password !== confirmPassword) {
      setError('mismatch');
      form.querySelector<HTMLInputElement>('#confirmPassword')?.focus();
      return;
    }

    setLoading(true);

    try {
      const result = await setup(trimmedUsername, password);
      // A new install may reuse the URL of an earlier one, whose dismissed
      // checklist and offer this browser still keeps.
      forgetStoredValue(gettingStartedKey('local'));
      forgetStoredValue(monitoringOfferKey('local'));
      setSetupDone(true);
      completeSetup(result);
      navigate(requestedPath(state), { replace: true });
    } catch (err) {
      if (getErrorStatus(err) === 403) {
        navigate('/login', { replace: true, state });
        return;
      }
      const reason = err instanceof Error ? err.message : '';
      if (reason === 'Invalid username') {
        setError('invalidName');
        form.querySelector<HTMLInputElement>('#username')?.focus();
      } else if (reason === 'Password does not meet security requirements') {
        setError('weakPassword');
        form.querySelector<HTMLInputElement>('#password')?.focus();
      } else {
        setError('failed');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout subtitle={t('setup.createAdmin')}>
      {error === 'failed' && <AuthError message={t('setup.failed')} />}

      <form
        onSubmit={handleSubmit}
        onChange={() => setError(null)}
        aria-busy={loading}
        className="space-y-4"
      >
        <AuthField
          id="username"
          value={username}
          busy={loading}
          creating
          onChange={setUsername}
          hint={ts('Minimum 3 characters')}
          error={
            error === 'shortName'
              ? t('setup.usernameMinLength')
              : error === 'invalidName'
                ? ts('Invalid username')
                : undefined
          }
        />
        <AuthField
          id="password"
          value={password}
          busy={loading}
          creating
          onChange={setPassword}
          hint={t('setup.minimumCharacters')}
          error={
            error === 'shortPassword'
              ? t('auth.passwordMinLength')
              : error === 'weakPassword'
                ? ts('Password does not meet security requirements')
                : undefined
          }
        />
        <AuthField
          id="confirmPassword"
          value={confirmPassword}
          busy={loading}
          creating
          onChange={setConfirmPassword}
          error={
            error === 'mismatch' ? t('setup.passwordsDoNotMatch') : undefined
          }
        />
        <Button
          type="submit"
          variant="primary"
          className="w-full h-auto min-h-10 whitespace-normal py-2 sm:min-h-9"
          disabled={loading}
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              {t('setup.creatingAccount')}
            </>
          ) : (
            <>
              <UserPlus className="h-4 w-4" />
              {t('setup.createAccount')}
            </>
          )}
        </Button>
      </form>
    </AuthLayout>
  );
}
