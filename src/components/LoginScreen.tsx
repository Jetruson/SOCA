import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  Mail,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { AuthState } from '../hooks/useAuth';

interface LoginScreenProps {
  auth: AuthState;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

type AuthMode = 'signin' | 'register' | 'forgot';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const LoginScreen: React.FC<LoginScreenProps> = ({
  auth,
  theme,
  onToggleTheme,
}) => {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [resetSentTo, setResetSentTo] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState<number>(0);
  const [resendSuccess, setResendSuccess] = useState(false);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setLocalError(null);
    setResetSentTo(null);
    auth.clearError();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    auth.clearError();

    const trimmedEmail = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setLocalError('Enter a valid company Outlook email address (e.g., name@company.com).');
      return;
    }

    if (mode === 'forgot') {
      const ok = await auth.sendPasswordReset(trimmedEmail);
      if (ok) {
        setResetSentTo(trimmedEmail);
      }
      return;
    }

    if (mode === 'register') {
      if (fullName.trim().length < 2) {
        setLocalError('Enter your full name so teammates know who completed each branch audit.');
        return;
      }
      if (password.length < 8) {
        setLocalError('Password must be at least 8 characters long.');
        return;
      }
      const ok = await auth.register(fullName, trimmedEmail, password);
      if (ok) {
        setResendCooldown(60);
      }
      return;
    }

    if (!password) {
      setLocalError('Enter your password to sign in.');
      return;
    }
    await auth.signIn(trimmedEmail, password);
  };

  const activeError = localError || auth.error;

  // Dedicated Email Verification Gate when user is signed in but not yet verified
  if (auth.user && !auth.isVerified) {
    return (
      <div className="min-h-screen bg-[#F3F5F8] text-[#1E293B] dark:bg-[#0B1220] dark:text-slate-100 flex flex-col">
        <header className="flex h-16 items-center justify-between border-b border-slate-200/90 bg-[#FCFDFE] px-5 lg:px-8 dark:border-slate-800 dark:bg-[#131D2E]">
          <span className="font-display text-xl font-extrabold tracking-tight text-[#0F2942] dark:text-sky-300 whitespace-nowrap">
            SOCA
          </span>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to Soft Daylight mode' : 'Switch to Dark Mode'}
            className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border border-slate-200/90 bg-[#F3F5F8] text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-slate-800/80 dark:text-amber-300 dark:hover:bg-slate-700 transition-colors"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </header>

        <main className="flex flex-1 items-center justify-center px-4 py-10">
          <div className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-[#FCFDFE] p-6 sm:p-8 space-y-6 dark:border-slate-800 dark:bg-[#131D2E]">
            <div className="space-y-2">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#0F2942]/10 text-[#0F2942] dark:bg-sky-500/15 dark:text-sky-300">
                <Mail className="h-6 w-6" />
              </div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Verify your company Outlook email
              </h1>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                We sent a verification link to{' '}
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  {auth.email}
                </strong>
                . Open your Outlook inbox, click the link to confirm your account, then return here
                and tap Continue.
              </p>
            </div>

            {activeError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/80 px-3.5 py-3 text-xs leading-relaxed text-red-900 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                <span>{activeError}</span>
              </div>
            )}

            {resendSuccess && (
              <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-3 text-xs leading-relaxed text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-200">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>Verification email sent again. Check your Outlook Inbox or Junk folder.</span>
              </div>
            )}

            <div className="space-y-3">
              <button
                type="button"
                disabled={auth.isCheckingVerification}
                onClick={async () => {
                  setResendSuccess(false);
                  await auth.refreshVerification();
                }}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F2942] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors disabled:opacity-60"
              >
                {auth.isCheckingVerification ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Checking verification…
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    I&apos;ve Verified — Continue
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={auth.isSubmitting || resendCooldown > 0}
                onClick={async () => {
                  setResendSuccess(false);
                  const ok = await auth.resendVerification();
                  if (ok) {
                    setResendCooldown(60);
                    setResendSuccess(true);
                  }
                }}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-200 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {resendCooldown > 0
                  ? `Resend Verification Email (${resendCooldown}s)`
                  : 'Resend Verification Email'}
              </button>

              <button
                type="button"
                onClick={() => void auth.signOutUser()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-200/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out and use a different email
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F3F5F8] text-[#1E293B] dark:bg-[#0B1220] dark:text-slate-100 grid grid-cols-1 lg:grid-cols-12 lg:items-stretch">
      {/* Desktop Executive Brand Panel (Left 5 columns) */}
      <aside className="hidden lg:col-span-5 lg:flex flex-col justify-between bg-[#0F2942] px-10 py-10 text-white dark:bg-[#091526] border-r border-slate-800/40">
        <div className="flex items-center gap-3">
          <img
            src="/pwa-192x192.png"
            alt="SOCA monogram"
            className="h-10 w-10 rounded-xl border border-white/15"
          />
          <span className="font-display text-xl font-extrabold tracking-tight text-white">
            SOCA
          </span>
        </div>

        <div className="space-y-8 max-w-md">
          <div className="space-y-3">
            <h1 className="font-display text-3xl font-bold leading-tight tracking-tight text-white [text-wrap:balance]">
              Store Operations Compliance Audit
            </h1>
            <p className="text-sm leading-relaxed text-slate-300">
              Sign in with your company Outlook email to conduct weighted branch inspections, sync
              compressed evidence photos to Cloud Firestore, and review team compliance results from
              any device.
            </p>
          </div>

          <div className="space-y-5 border-t border-white/12 pt-6 text-sm">
            <div>
              <p className="font-semibold text-white">Shared Team Visibility</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                Every signed-in colleague can inspect completed branch scorecards, evidence photos,
                and export PowerPoint or Excel decks immediately.
              </p>
            </div>
            <div>
              <p className="font-semibold text-white">Author-Protected Records</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                Only the auditor who recorded an inspection can modify scores, notes, or delete the
                saved record—enforced directly at the database layer.
              </p>
            </div>
            <div>
              <p className="font-semibold text-white">Field-Ready PWA Capture</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                Works smoothly on mobile store floors with 1:1 square camera capture, local offline
                drafting, and one-tap sync to team cloud.
              </p>
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-400">
          SOCA Operations Platform · Verified Email Access
        </p>
      </aside>

      {/* Right Authentication Workspace (7 columns on desktop, full screen on mobile) */}
      <div className="lg:col-span-7 flex flex-col">
        {/* Top Utility Bar */}
        <header className="flex h-16 items-center justify-between px-5 lg:px-10">
          <div className="flex items-center gap-2.5 lg:hidden">
            <img
              src="/pwa-192x192.png"
              alt="SOCA monogram"
              className="h-8 w-8 rounded-lg border border-slate-200/80 dark:border-slate-700"
            />
            <span className="font-display text-lg font-extrabold tracking-tight text-[#0F2942] dark:text-sky-300">
              SOCA
            </span>
          </div>
          <div className="hidden lg:block" />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to Soft Daylight mode' : 'Switch to Dark Mode'}
            className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border border-slate-200/90 bg-[#FCFDFE] text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-[#131D2E] dark:text-amber-300 dark:hover:bg-slate-800 transition-colors"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </header>

        <main className="flex flex-1 items-center justify-center px-4 pb-12 pt-4 sm:px-6 lg:px-10">
          <div className="w-full max-w-md space-y-6">
            <div className="space-y-1.5">
              <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
                {mode === 'signin'
                  ? 'Sign in with company email'
                  : mode === 'register'
                  ? 'Create auditor account'
                  : 'Reset your password'}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {mode === 'signin'
                  ? 'Use your company Outlook email and password to access shared branch audits.'
                  : mode === 'register'
                  ? 'Register with your company Outlook email to save and view team audits.'
                  : 'Enter your company Outlook email and we will send a password reset link.'}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/90 bg-[#FCFDFE] p-5 sm:p-7 space-y-5 dark:border-slate-800 dark:bg-[#131D2E]">
              {/* Sign In / Create Account Mode Tabs */}
              {mode !== 'forgot' ? (
                <div
                  className="grid grid-cols-2 gap-1 rounded-xl bg-[#EEF2F6] p-1 dark:bg-[#0F172A]"
                  role="tablist"
                  aria-label="Account access mode"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'signin'}
                    onClick={() => switchMode('signin')}
                    className={`min-h-[42px] rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      mode === 'signin'
                        ? 'bg-[#FCFDFE] text-[#0F2942] shadow-xs dark:bg-[#1E293B] dark:text-sky-300'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'register'}
                    onClick={() => switchMode('register')}
                    className={`min-h-[42px] rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      mode === 'register'
                        ? 'bg-[#FCFDFE] text-[#0F2942] shadow-xs dark:bg-[#1E293B] dark:text-sky-300'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    Create Account
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-semibold text-[#0F2942] dark:text-sky-300 hover:underline"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to Sign In
                </button>
              )}

              {activeError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50/80 p-3.5 text-xs leading-relaxed text-red-900 space-y-2 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-200"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                    <span>{activeError}</span>
                  </div>

                  {auth.needsProviderSetup && (
                    <ol className="list-decimal space-y-1 pl-6 text-[11px] text-red-800 dark:text-red-200/90">
                      <li>Open your Firebase Console project and select <strong>Authentication</strong>.</li>
                      <li>Open the <strong>Sign-in method</strong> tab and click <strong>Add new provider</strong>.</li>
                      <li>Choose <strong>Email/Password</strong>, enable it, click <strong>Save</strong>, then sign in here again.</li>
                    </ol>
                  )}
                </div>
              )}

              {resetSentTo && (
                <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-3 text-xs leading-relaxed text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-200">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    Password reset email sent to <strong>{resetSentTo}</strong>. Check your Outlook
                    inbox and follow the link to choose a new password.
                  </span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                {mode === 'register' && (
                  <div>
                    <label
                      htmlFor="login-full-name"
                      className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Full Name
                    </label>
                    <input
                      id="login-full-name"
                      type="text"
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g., Maria Santos"
                      className="w-full min-h-[48px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="login-email"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Company Outlook Email
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.com"
                    className="w-full min-h-[48px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                  />
                </div>

                {mode !== 'forgot' && (
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <label
                        htmlFor="login-password"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                      >
                        Password
                      </label>
                      {mode === 'signin' && (
                        <button
                          type="button"
                          onClick={() => switchMode('forgot')}
                          className="text-xs font-medium text-[#0F2942] dark:text-sky-300 hover:underline"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={
                          mode === 'register' ? 'At least 8 characters' : 'Enter your password'
                        }
                        className="w-full min-h-[48px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] pl-3.5 pr-12 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={auth.isSubmitting}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F2942] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors disabled:opacity-60"
                >
                  {auth.isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {mode === 'signin'
                        ? 'Signing in…'
                        : mode === 'register'
                        ? 'Creating account…'
                        : 'Sending reset link…'}
                    </>
                  ) : mode === 'signin' ? (
                    'Sign In to SOCA'
                  ) : mode === 'register' ? (
                    'Create Account & Verify Email'
                  ) : (
                    'Send Password Reset Link'
                  )}
                </button>
              </form>

              <div className="flex items-start gap-2 border-t border-slate-200/80 pt-4 text-[11px] leading-relaxed text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F2942] dark:text-sky-400" />
                <span>
                  Branch audits saved to Firestore are viewable and exportable by verified team
                  members. Only the original auditor can edit or delete their saved records.
                </span>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};
