import { useState } from 'react';
import { backend } from '../lib/backend';
import type { Session } from '../lib/backend';

type Props = {
  session: Session | null;
  sessionLoading: boolean;
  /** Shown above the form after the server rejected the previous session. */
  endedMessage?: string | null;
  onSessionChange: (session: Session | null) => void;
  migrateAvailable: boolean;
  migrateCount: number;
  onMigrate: () => Promise<void>;
  onDismissMigrate: () => void;
};

type Mode = 'signin' | 'signup';

function errorMessage(code: string | undefined, fallback: string): string {
  switch (code) {
    case 'INVALID_EMAIL_OR_PASSWORD':
      return 'That email and password do not match an account.';
    case 'PASSWORD_TOO_SHORT':
      return 'That password is too short.';
    case 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL':
      return 'That email is already registered. Sign in instead.';
    case 'EMAIL_PASSWORD_SIGN_UP_DISABLED':
      return 'New sign-ups are disabled on this backend.';
    default:
      return fallback;
  }
}

async function readSession(): Promise<Session | null> {
  const { data } = await backend().auth.getSession();
  const user = data?.session?.user;
  if (!user) return null;
  return { user: { id: user.id, email: user.email, name: user.name } };
}

export function AuthPanel({
  session,
  sessionLoading,
  endedMessage,
  onSessionChange,
  migrateAvailable,
  migrateCount,
  onMigrate,
  onDismissMigrate,
}: Props) {
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [migrating, setMigrating] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = mode === 'signup'
        ? await backend().auth.signUp.email({ email, password, name: email })
        : await backend().auth.signIn.email({ email, password });
      if (r.error) {
        setError(errorMessage(r.error.code, r.error.message));
        return;
      }
      onSessionChange(await readSession());
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reach the server.');
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError(null);
    try {
      await backend().auth.signOut();
      onSessionChange(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign out.');
    } finally {
      setBusy(false);
    }
  }

  async function doMigrate() {
    setMigrating(true);
    setError(null);
    try {
      await onMigrate();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not copy the days.');
    } finally {
      setMigrating(false);
    }
  }

  if (!session) {
    return (
      <div className="auth" aria-labelledby="auth-title">
        <h3 id="auth-title">Sign in to save across devices</h3>
        {endedMessage && (
          <p className="hint auth-ended" role="status">{endedMessage}</p>
        )}
        <p className="hint">
          Guest mode keeps your days in this browser only. Sign in to see them from any device.
          {sessionLoading && ' Checking sign-in…'}
        </p>
        <form onSubmit={(e) => void submit(e)} className="auth-form">
          <label className="field auth-field">
            <span>Email</span>
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label className="field auth-field">
            <span>Password</span>
            <input
              type="password"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <div className="auth-actions">
            <button type="submit" className="primary" disabled={busy}>
              {busy ? 'Working…' : mode === 'signup' ? 'Create account' : 'Sign in'}
            </button>
            <button
              type="button"
              className="link"
              onClick={() => { setMode(mode === 'signup' ? 'signin' : 'signup'); setError(null); }}
              disabled={busy}
            >
              {mode === 'signup' ? 'I already have an account' : 'Create an account'}
            </button>
          </div>
          {error && <p className="hint auth-error" role="alert">{error}</p>}
        </form>
      </div>
    );
  }

  return (
    <div className="auth">
      <h3>Signed in as {session.user.email ?? session.user.name ?? 'your account'}</h3>
      {migrateAvailable && (
        <p className="hint auth-migrate">
          You have {migrateCount} day{migrateCount === 1 ? '' : 's'} saved in this browser from guest mode.{' '}
          <button type="button" className="link" onClick={() => void doMigrate()} disabled={migrating}>
            {migrating ? 'Copying…' : 'Copy them into this account'}
          </button>{' '}
          (existing account days are kept.){' '}
          <button type="button" className="link" onClick={onDismissMigrate} disabled={migrating}>
            Not now
          </button>
        </p>
      )}
      <div className="auth-actions">
        <button type="button" onClick={() => void signOut()} disabled={busy}>
          {busy ? 'Working…' : 'Sign out'}
        </button>
      </div>
      {error && <p className="hint auth-error" role="alert">{error}</p>}
    </div>
  );
}
