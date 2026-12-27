import { useState, useEffect } from 'react';
import {
  Navigate,
  useNavigate,
  useLocation,
  useSearchParams,
} from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useConfig } from '@/contexts/ConfigContext';
import { Button } from '@/components/ui/button';
import { AuthError, AuthField } from './AuthField';
import { AuthLayout } from '@/components/AuthLayout';
import { setAuthSession } from '@/lib/authSession';
import { requestedPath } from '@/lib/requestedPath';
import {
  Loader2,
  LogIn,
  KeyRound,
  CheckCircle,
  ShieldCheck,
} from 'lucide-react';
import { useI18n } from '@/i18n/I18nProvider';

export default function LoginPage() {
  const { t, ts } = useI18n();
  const config = useConfig();
  const {
    login,
    isAuthenticated,
    isLoading: authLoading,
    setupRequired,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const welcome = searchParams.get('welcome') === 'true';

  const from = requestedPath(location.state);

  // Handle external authentication callbacks: token from the hash fragment,
  // error from query parameters.
  useEffect(() => {
    // Token is in the hash fragment so it never appears in server access logs
    const hashParams = new URLSearchParams(location.hash.slice(1));
    const tokenParam = hashParams.get('token');
    const errorParam = searchParams.get('error');

    // Store the token and navigate home. AuthProvider validates it on the next page load.
    if (tokenParam) {
      setAuthSession(tokenParam, null, 'external');
      // Navigate to home immediately - AuthProvider will validate token on next page load
      navigate(from, { replace: true });
      return;
    }

    // A provider can send arbitrary text, including private details.
    setError(
      errorParam
        ? 'External sign-in failed. Try again or contact your administrator.'
        : null
    );
  }, [searchParams, location.hash, navigate, from]);

  // Redirect to setup page if initial admin account hasn't been created.
  // Wait for auth state to settle (isLoading=false) to avoid acting on
  // stale static config before the dynamic API check completes.
  useEffect(() => {
    if (!authLoading && setupRequired) {
      navigate('/setup', { replace: true });
    }
  }, [authLoading, setupRequired, navigate]);

  // Redirect if already authenticated - use useEffect to avoid render-phase side effects
  useEffect(() => {
    if (isAuthenticated) {
      navigate(from, { replace: true });
    }
  }, [isAuthenticated, navigate, from]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setError(null);
    setIsLoading(true);

    try {
      await login(username, password);
      navigate(from, { replace: true });
    } catch (err) {
      const reason = err instanceof Error ? err.message : '';
      setError(
        reason === 'Invalid username or password' ||
          reason === 'Your account has been disabled'
          ? reason
          : 'Sign-in failed. Check your connection and try again.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleOIDCLogin = () => {
    window.location.href = `${config.basePath}/oidc-login`;
  };

  const externalLoginEnabled =
    config.personalLoginEnabled || config.oidcEnabled || config.proxyEnabled;

  // Only built-in authentication has a sign-in page.
  if (config.authMode !== 'builtin') {
    return <Navigate to="/" replace />;
  }

  return (
    <AuthLayout subtitle={t('auth.signInToAccount')}>
      {welcome && !error && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-md border bg-muted/50 p-2.5 text-sm"
        >
          <CheckCircle aria-hidden className="h-4 w-4 flex-shrink-0" />
          <span>{t('auth.welcomeAccountCreated')}</span>
        </div>
      )}

      {error && <AuthError message={ts(error)} />}

      <form
        onSubmit={handleSubmit}
        onChange={() => setError(null)}
        aria-busy={isLoading}
        className="space-y-4"
      >
        <AuthField
          id="username"
          value={username}
          onChange={setUsername}
          busy={isLoading}
        />
        <AuthField
          id="password"
          value={password}
          onChange={setPassword}
          busy={isLoading}
        />
        <Button
          type="submit"
          variant="primary"
          className="w-full h-auto min-h-10 whitespace-normal py-2 sm:min-h-9"
          disabled={isLoading}
        >
          {isLoading ? (
            <Loader2 aria-hidden className="animate-spin" />
          ) : (
            <LogIn aria-hidden />
          )}
          {isLoading ? t('auth.signingIn') : t('auth.signIn')}
        </Button>
      </form>

      {externalLoginEnabled && (
        <>
          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-card px-2 text-muted-foreground">
                {t('auth.or')}
              </span>
            </div>
          </div>

          {config.personalLoginEnabled && (
            <Button
              asChild
              variant="outline"
              className="h-auto min-h-9 w-full whitespace-normal py-2 text-center [overflow-wrap:anywhere]"
            >
              <a
                aria-disabled={isLoading || undefined}
                href={
                  isLoading
                    ? undefined
                    : `${config.basePath}/personal-oidc/start`
                }
              >
                <KeyRound className="h-4 w-4" />
                OpenID Connect
              </a>
            </Button>
          )}

          {config.oidcEnabled && (
            <Button
              type="button"
              variant="outline"
              className="h-auto min-h-9 w-full whitespace-normal py-2 text-center [overflow-wrap:anywhere]"
              disabled={isLoading}
              onClick={handleOIDCLogin}
            >
              <KeyRound className="h-4 w-4" />
              {config.oidcButtonLabel || t('auth.loginWithSso')}
            </Button>
          )}

          {config.proxyEnabled && (
            <Button
              asChild
              variant="outline"
              className="h-auto min-h-9 w-full whitespace-normal py-2 text-center [overflow-wrap:anywhere]"
            >
              <a
                aria-disabled={isLoading || undefined}
                href={isLoading ? undefined : `${config.basePath}/proxy-login`}
              >
                <ShieldCheck className="h-4 w-4" />
                {config.proxyButtonLabel || t('auth.continueWithSso')}
              </a>
            </Button>
          )}
        </>
      )}
    </AuthLayout>
  );
}
