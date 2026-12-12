import { useState, type FormEvent, type ReactNode } from 'react';
import { isValidEmail } from '../../lib/sync/account';
import { PasswordField } from '../PasswordField';
import { Field, Spinner } from '../ui';

/** Email + password form used for "Sign in" (on a new device and from Account). */
export function SignInForm({
  onSubmit,
  busy,
  error,
  passwordLabel = 'Password',
  submitLabel = 'Sign in',
  busyLabel = 'Signing in…',
  footer,
}: {
  onSubmit: (email: string, password: string) => void;
  busy: boolean;
  error: string | null;
  passwordLabel?: string;
  submitLabel?: string;
  busyLabel?: string;
  footer?: ReactNode;
}) {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const valid = isValidEmail(email) && pw.length > 0;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    onSubmit(email, pw);
  }

  return (
    <form className="stack" onSubmit={submit}>
      <Field label="Email">
        <input
          className="input"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="off"
          spellCheck={false}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={busy}
          autoFocus
        />
      </Field>
      <PasswordField label={passwordLabel} value={pw} onChange={setPw} autoComplete="current-password" disabled={busy} />
      {error && (
        <div className="field-error" role="alert">
          {error}
        </div>
      )}
      {busy ? (
        <Spinner label={busyLabel} />
      ) : (
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={!valid}>
          {submitLabel}
        </button>
      )}
      {footer}
    </form>
  );
}
