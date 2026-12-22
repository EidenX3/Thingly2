import { useEffect, useState, type FormEvent } from 'react';
import { BadgeCheck, KeyRound, MailCheck, RotateCcw } from 'lucide-react';
import { ActionCodeOperation, applyActionCode, checkActionCode, confirmPasswordReset, verifyPasswordResetCode } from 'firebase/auth';
import { authActionPath, parseEmailAction } from '../lib/auth-action-link.ts';
import { requireFirebaseAuth } from '../lib/firebase.ts';

type Stage = 'checking' | 'ready' | 'invalid' | 'done';

export function EmailActionPage() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const update = () => setHash(window.location.hash);
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  return <EmailActionForm key={hash} action={parseEmailAction(new URLSearchParams(hash.slice(1)))} />;
}

function EmailActionForm({ action }: { action: ReturnType<typeof parseEmailAction> }) {
  const [stage, setStage] = useState<Stage>(action ? 'checking' : 'invalid');
  const [dark, setDark] = useState(false);
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [message, setMessage] = useState('');
  const resetting = action?.mode === 'resetPassword';

  useEffect(() => {
    document.title = (resetting ? 'Reset your password' : 'Verify your email') + ' | Thingly';
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => {
      let preference: string | null = null;
      try { preference = localStorage.getItem('thingly_theme_v1'); } catch { /* Use device theme. */ }
      const resolved = preference === 'dark' || (preference !== 'light' && media.matches);
      document.documentElement.dataset.theme = resolved ? 'dark' : 'light';
      setDark(resolved);
    };
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [resetting]);

  useEffect(() => {
    if (!action) return;
    let active = true;
    async function check() {
      if (!action) return;
      try {
        const auth = requireFirebaseAuth();
        if (action.mode === 'resetPassword') {
          await verifyPasswordResetCode(auth, action.code);
        } else {
          const details = await checkActionCode(auth, action.code);
          if (details.operation !== ActionCodeOperation.VERIFY_EMAIL) throw new Error('Wrong action');
        }
        if (active) setStage('ready');
      } catch (error) {
        if (!active) return;
        if ((error as { code?: string }).code === 'auth/network-request-failed') {
          setMessage('We couldn’t reach the account service. Check your connection and reload this page.');
        }
        setStage('invalid');
      }
    }
    void check();
    return () => { active = false; };
  }, [action?.mode, action?.code]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || busy || stage !== 'ready') return;
    setMessage('');
    if (resetting && password !== confirmation) {
      setMessage('Enter the same password in both fields.');
      return;
    }
    setBusy(true);
    try {
      const auth = requireFirebaseAuth();
      if (resetting) await confirmPasswordReset(auth, action.code, password);
      else await applyActionCode(auth, action.code);
      setPassword('');
      setConfirmation('');
      window.history.replaceState(null, '', authActionPath);
      setStage('done');
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === 'auth/expired-action-code' || code === 'auth/invalid-action-code' || code === 'auth/user-disabled' || code === 'auth/user-not-found') {
        setStage('invalid');
      } else {
        setMessage(code === 'auth/weak-password' || code === 'auth/password-does-not-meet-requirements'
          ? 'Choose a stronger password and try again.'
          : 'We couldn’t complete that request. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  const Icon = stage === 'done' ? BadgeCheck : stage === 'invalid' ? RotateCcw : resetting ? KeyRound : MailCheck;
  const title = stage === 'done' ? (resetting ? 'Password updated' : 'Email verified')
    : stage === 'invalid' ? 'This link isn’t available'
    : resetting ? 'Choose a new password' : 'Verify your email address';
  const description = stage === 'done'
    ? (resetting ? 'You can now sign in to Thingly with your new password.' : 'Your email is verified. Sign in to use your Thingly account.')
    : stage === 'invalid'
      ? message || 'The link may have expired or already been used. Return to your account for a new email.'
      : resetting ? 'Use a password you haven’t used elsewhere.' : 'Confirm this email address to finish setting up your Thingly account.';

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#FAFAFA] px-4 py-10 sm:px-8">
      <section aria-labelledby="email-action-title" className="w-full max-w-md overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="h-1.5 bg-[#4F46E5]" />
        <div className="p-6 sm:p-9">
          <div className="flex items-center justify-between gap-4">
            <a href="/" className="rounded focus-visible:outline-2 focus-visible:outline-indigo-500" aria-label="Thingly home">
              <img src={dark ? '/thingly-logo-dark.svg' : '/thingly-logo-light.svg'} className="h-10 w-auto" alt="Thingly" />
            </a>
            <div className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-[#4F46E5]">
              <Icon size={22} aria-hidden="true" />
            </div>
          </div>
          <h1 id="email-action-title" className="mt-6 text-2xl font-bold leading-tight text-gray-900">{title}</h1>
          <p className="mt-2 text-sm leading-relaxed text-gray-600" role={stage === 'done' ? 'status' : undefined}>{description}</p>
          {stage === 'checking' && <p role="status" className="mt-6 text-sm text-gray-600">Checking your secure link…</p>}
          {stage === 'ready' && (
            <form onSubmit={submit} className="mt-6 space-y-4">
              {resetting && <>
                <label className="block space-y-1.5 text-sm font-medium text-gray-700">
                  <span>New password</span>
                  <input type="password" autoComplete="new-password" minLength={6} maxLength={4096}
                    required disabled={busy} value={password} onChange={event => setPassword(event.target.value)}
                    className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5" />
                </label>
                <label className="block space-y-1.5 text-sm font-medium text-gray-700">
                  <span>Confirm new password</span>
                  <input type="password" autoComplete="new-password" minLength={6} maxLength={4096}
                    required disabled={busy} value={confirmation} onChange={event => setConfirmation(event.target.value)}
                    className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5" />
                </label>
              </>}
              {message && <p role="alert" className="text-sm font-medium text-red-700">{message}</p>}
              <button type="submit" disabled={busy}
                className="w-full rounded-lg bg-[#4F46E5] px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:opacity-60">
                {busy ? 'Please wait…' : resetting ? 'Save new password' : 'Verify email address'}
              </button>
            </form>
          )}
          {(stage === 'done' || stage === 'invalid') && (
            <a href="/account" className="mt-6 inline-flex w-full justify-center rounded-lg bg-[#4F46E5] px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-700">
              {stage === 'done' ? 'Continue to your account' : 'Return to your account'}
            </a>
          )}
        </div>
        <div className="border-t border-gray-200 bg-gray-50 px-6 py-3 text-xs text-gray-500 sm:px-9">Thingly account security</div>
      </section>
    </main>
  );
}
