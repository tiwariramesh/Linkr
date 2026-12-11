import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { LockIcon, MailIcon, UserIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api';
import { login, register, useStore } from '@/store/store';

// Sign in and sign up: a brand picture on the left (the app peeking out), the form on the right.
// On phones the picture is left out and the form fills the screen.

function Showcase() {
  return (
    <div
      aria-hidden
      className="relative hidden overflow-hidden bg-[linear-gradient(150deg,#ffe600_0%,#ff9500_45%,#f04400_100%)] md:block"
    >
      <div className="absolute top-[14%] left-[12%] h-[78%] w-[110%] rounded-2xl bg-white/85 p-5 text-sm text-stone-600 shadow-[0_20px_60px_rgba(120,40,0,.3)] [mask-image:linear-gradient(180deg,#000_55%,transparent)]">
        <div className="flex items-center gap-2 text-base font-semibold text-stone-900">
          <img src="/logo.svg" alt="" className="size-6" /> Linkr
        </div>
        <p className="mt-4 mb-1 px-2 text-xs font-medium tracking-wide text-stone-500 uppercase">Spaces</p>
        <p className="rounded-md bg-orange-50 px-2 py-1.5 font-semibold text-[#cc440c]">Personal</p>
        <p className="px-2 py-1.5">Course team · Shared</p>
        <p className="mt-4 mb-1 px-2 text-xs font-medium tracking-wide text-stone-500 uppercase">Week 3</p>
        {['MDN · Closures', 'Lecture notes', 'Reading list.pdf', 'Session plan', 'Linked notes'].map((t) => (
          <p key={t} className="px-2 py-1.5">
            {t}
          </p>
        ))}
      </div>
      <p className="absolute bottom-8 left-8 max-w-[70%] text-lg font-semibold text-white [text-shadow:0_1px_8px_rgba(0,0,0,.25)]">
        Links, notes and files, sorted into spaces that sync on every device.
      </p>
    </div>
  );
}

function AuthLayout({ title, subtitle, children }: { title: string; subtitle: ReactNode; children: ReactNode }) {
  return (
    <div className="bg-background grid min-h-svh md:grid-cols-[1.1fr_1fr]">
      <Showcase />
      <main className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="animate-in fade-in slide-in-from-bottom-1 grid w-full max-w-sm gap-6 duration-200">
          <img src="/logo.svg" alt="Linkr" className="size-10" />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
            <p className="text-muted-foreground mt-1.5 text-[15px]">{subtitle}</p>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}

function Field(props: {
  id: string;
  label: string;
  icon: ReactNode;
  type?: string;
  autoComplete: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  extra?: ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={props.id} className="flex items-baseline justify-between text-sm font-medium">
        {props.label}
        {props.hint && <span className="text-muted-foreground text-xs font-normal">{props.hint}</span>}
      </label>
      <div className="border-input bg-background focus-within:border-primary focus-within:ring-primary/20 text-muted-foreground flex h-11 items-center gap-2.5 rounded-lg border px-3 transition-shadow focus-within:ring-3">
        {props.icon}
        <input
          id={props.id}
          type={props.type ?? 'text'}
          autoComplete={props.autoComplete}
          autoCapitalize="none"
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
          required
          className="text-foreground min-w-0 flex-1 bg-transparent text-[15px] outline-none"
        />
      </div>
      {props.extra}
    </div>
  );
}

function strength(password: string) {
  if (!password) return 0;
  let score = Math.min(password.length, 16) / 16;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 0.15;
  if (/\d/.test(password)) score += 0.15;
  if (/[^A-Za-z0-9]/.test(password)) score += 0.2;
  return Math.min(1, password.length < 8 ? Math.min(score, 0.3) : score);
}

function StrengthMeter({ password }: { password: string }) {
  const value = strength(password);
  const label = !password ? '' : value < 0.4 ? 'Weak' : value < 0.75 ? 'Fair' : 'Strong';
  const colour = value < 0.4 ? 'bg-destructive' : value < 0.75 ? 'bg-amber-500' : 'bg-emerald-600';
  return (
    <div className="flex items-center gap-2" aria-live="polite">
      <div className="bg-muted h-1 flex-1 overflow-hidden rounded-full">
        <div className={`${colour} h-full transition-[width] duration-200`} style={{ width: `${value * 100}%` }} />
      </div>
      <span className="text-muted-foreground w-12 text-right text-xs">{label}</span>
    </div>
  );
}

function GoogleButton() {
  const enabled = useStore((state) => !!state.appInfo?.google);
  const [busy, setBusy] = useState(false);
  if (!enabled) return null;
  const start = async () => {
    setBusy(true);
    try {
      const response = await fetch('/api/auth/sign-in/social', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ provider: 'google', callbackURL: `${location.origin}/` }),
      });
      const data = (await response.json()) as { url?: string; message?: string };
      if (!data.url) throw new Error(data.message || 'Google sign-in is not available right now');
      location.href = data.url;
    } catch (err) {
      setBusy(false);
      toast.error("Couldn't reach Google", { description: (err as Error).message });
    }
  };
  return (
    <>
      <div className="text-muted-foreground before:bg-border after:bg-border flex items-center gap-3 text-xs tracking-widest before:h-px before:flex-1 after:h-px after:flex-1">
        OR
      </div>
      <Button type="button" variant="outline" size="lg" className="h-11" disabled={busy} onClick={start}>
        <svg viewBox="0 0 48 48" className="size-[18px]" aria-hidden>
          <path
            fill="#FFC107"
            d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.4-.4-3.5z"
          />
          <path
            fill="#FF3D00"
            d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
          />
          <path
            fill="#4CAF50"
            d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
          />
          <path
            fill="#1976D2"
            d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
          />
        </svg>
        Continue with Google
      </Button>
    </>
  );
}

function Legal({ action }: { action: string }) {
  return (
    <p className="text-muted-foreground text-[13px] leading-relaxed">
      By {action}, you agree to the{' '}
      <Link to="/terms" className="hover:text-foreground underline underline-offset-4">
        Terms of Service
      </Link>{' '}
      and{' '}
      <Link to="/privacy" className="hover:text-foreground underline underline-offset-4">
        Privacy Policy
      </Link>
      .
    </p>
  );
}

const linkClass = 'text-primary inline-flex items-center gap-1 font-semibold underline-offset-4 hover:underline';

function useSubmit(action: () => Promise<void>, failTitle: string) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Something went wrong. Try again.';
      setError(message);
      toast.error(failTitle, { description: message });
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, onSubmit };
}

function ErrorLine({ error }: { error: string }) {
  return error ? (
    <p role="alert" className="text-destructive text-sm">
      {error}
    </p>
  ) : null;
}

export function LoginPage() {
  const registrationOpen = useStore((state) => state.appInfo?.registrationOpen !== false);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const { error, busy, onSubmit } = useSubmit(async () => {
    await login(name.trim(), password);
    toast.success('Signed in', { description: 'Welcome back.' });
  }, "Couldn't sign in");

  return (
    <AuthLayout
      title="Sign in to Linkr"
      subtitle={
        registrationOpen ? (
          <>
            New to Linkr?{' '}
            <Link to="/register" className={linkClass}>
              Create an account →
            </Link>
          </>
        ) : (
          'Sign in with your username or email.'
        )
      }
    >
      <form onSubmit={onSubmit} className="grid gap-4">
        <Field
          id="login"
          label="Email or username"
          icon={<MailIcon className="size-[18px]" />}
          autoComplete="username"
          value={name}
          onChange={setName}
        />
        <Field
          id="password"
          label="Password"
          icon={<LockIcon className="size-[18px]" />}
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
        />
        <ErrorLine error={error} />
        <Button type="submit" size="lg" className="h-11" disabled={busy}>
          {busy ? 'Signing in…' : 'Continue'}
        </Button>
        <GoogleButton />
        <Legal action="signing in" />
      </form>
    </AuthLayout>
  );
}

export function RegisterPage() {
  const registrationOpen = useStore((state) => state.appInfo?.registrationOpen !== false);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { error, busy, onSubmit } = useSubmit(async () => {
    await register({ username: username.trim(), email: email.trim(), password });
    toast.success('Account created', { description: 'Your Personal space is ready.' });
  }, "Couldn't create the account");

  if (!registrationOpen) {
    return (
      <AuthLayout title="Registration is closed" subtitle="Ask the owner of this Linkr server for an account.">
        <Link to="/login" className={linkClass}>
          ← Back to sign in
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create your Linkr account"
      subtitle={
        <>
          Already have an account?{' '}
          <Link to="/login" className={linkClass}>
            Sign in →
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="grid gap-4">
        <Field
          id="username"
          label="Username"
          hint="letters, numbers, . and _"
          icon={<UserIcon className="size-[18px]" />}
          autoComplete="username"
          value={username}
          onChange={setUsername}
        />
        <Field
          id="email"
          label="Email"
          icon={<MailIcon className="size-[18px]" />}
          type="email"
          autoComplete="email"
          value={email}
          onChange={setEmail}
        />
        <Field
          id="new-password"
          label="Password"
          hint="at least 8 characters"
          icon={<LockIcon className="size-[18px]" />}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
          extra={<StrengthMeter password={password} />}
        />
        <ErrorLine error={error} />
        <Button type="submit" size="lg" className="h-11" disabled={busy}>
          {busy ? 'Creating account…' : 'Create account'}
        </Button>
        <GoogleButton />
        <Legal action="creating an account" />
      </form>
    </AuthLayout>
  );
}
