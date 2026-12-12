import { useId, useState, type InputHTMLAttributes, type Ref } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { passwordStrength } from '../lib/crypto';
import '../styles/lock.css';

/** Password input with a show/hide toggle. The toggle's name avoids the word "password". */
export function PasswordField({
  label,
  value,
  onChange,
  hint,
  error,
  showStrength,
  inputRef,
  ...rest
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  error?: string | null;
  showStrength?: boolean;
  inputRef?: Ref<HTMLInputElement>;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>) {
  const id = useId();
  const [show, setShow] = useState(false);
  const strength = showStrength ? passwordStrength(value) : null;
  return (
    <div className="field">
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <div className="pw-wrap">
        <input
          id={id}
          ref={inputRef}
          className="input pw-input"
          type={show ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          {...rest}
        />
        <button
          type="button"
          className="icon-btn pw-toggle"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? 'Hide characters' : 'Show characters'}
          aria-pressed={show}
          title={show ? 'Hide' : 'Show'}
        >
          {show ? <EyeOff size={19} /> : <Eye size={19} />}
        </button>
      </div>
      {strength && value && (
        <div className="pw-strength" data-score={strength.score}>
          <div className="pw-bars" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={i < Math.max(1, strength.score) ? 'on' : ''} />
            ))}
          </div>
          <span className="small">{strength.label}</span>
        </div>
      )}
      {error ? (
        <span className="field-error" role="alert">
          {error}
        </span>
      ) : (
        hint && <span className="field-hint">{hint}</span>
      )}
    </div>
  );
}

/** Big, readable recovery key with copy and download buttons. */
export function RecoveryKeyBox({
  recoveryKey,
  onCopy,
  onDownload,
}: {
  recoveryKey: string;
  onCopy: () => void;
  onDownload: () => void;
}) {
  return (
    <div className="rk-box">
      <code className="rk-key" data-testid="recovery-key">
        {recoveryKey.split('-').map((g, i) => (
          <span key={i} className="rk-group">
            {i > 0 && <span className="rk-dash">-</span>}
            {g}
          </span>
        ))}
      </code>
      <div className="rk-actions">
        <button type="button" className="btn" onClick={onCopy}>
          Copy
        </button>
        <button type="button" className="btn" onClick={onDownload}>
          Download
        </button>
      </div>
    </div>
  );
}

export function recoveryKeyText(key: string, appName: string): string {
  const date = new Date().toLocaleString();
  return [
    `${appName} — Recovery key`,
    '',
    key,
    '',
    'If you forget your password, this key is the ONLY way to open your diary.',
    'Keep it somewhere safe and private (written on paper, or in a password manager).',
    'Anyone with this key and your device or backup can read your diary.',
    '',
    `Created: ${date}`,
    '',
  ].join('\r\n');
}
