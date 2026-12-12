import type { Wallet } from '../../lib/types';

/** One-tap wallet choice for a transaction. Tapping the selected wallet again clears it. */
export function WalletPicker({
  wallets,
  value,
  onChange,
  labelId,
}: {
  wallets: Wallet[];
  value: string | null;
  onChange: (id: string | null) => void;
  labelId: string;
}) {
  return (
    <div className="row-wrap wallet-picker" role="group" aria-labelledby={labelId}>
      {wallets.map((w) => {
        const active = value === w.id;
        return (
          <button
            key={w.id}
            type="button"
            className={'chip wallet-chip' + (active ? ' chip-active' : '')}
            aria-label={w.name}
            aria-pressed={active}
            onClick={() => onChange(active ? null : w.id)}
          >
            <span aria-hidden="true">{w.emoji}</span>
            <span aria-hidden="true">{w.name}</span>
          </button>
        );
      })}
    </div>
  );
}

export const WALLET_EMOJIS = ['💵', '🏦', '📱', '💳', '👛', '💰', '🪙', '🏧', '💼', '🐷', '🌍', '🧾'];

/** Quick wallets offered when the user has none yet. */
export const WALLET_SUGGESTIONS: { name: string; emoji: string }[] = [
  { name: 'Cash', emoji: '💵' },
  { name: 'Bank', emoji: '🏦' },
  { name: 'JazzCash', emoji: '📱' },
  { name: 'Easypaisa', emoji: '📱' },
  { name: 'Card', emoji: '💳' },
];

/** A row of emoji buttons plus a text box for any other emoji. */
export function EmojiChoice({
  value,
  onChange,
  options,
  label = 'Emoji',
}: {
  value: string;
  onChange: (v: string) => void;
  options: string[];
  label?: string;
}) {
  return (
    <div className="emoji-choice">
      <label className="field">
        <span className="field-label">{label}</span>
        <input
          className="input emoji-input"
          value={value}
          maxLength={8}
          onChange={(e) => onChange(e.target.value)}
          aria-describedby="emoji-hint"
        />
      </label>
      <div className="emoji-options" role="group" aria-label={`Pick ${label.toLowerCase()}`}>
        {options.map((e) => (
          <button
            key={e}
            type="button"
            className={'emoji-opt' + (value === e ? ' active' : '')}
            aria-label={`Use ${e}`}
            aria-pressed={value === e}
            onClick={() => onChange(e)}
          >
            {e}
          </button>
        ))}
      </div>
      <span id="emoji-hint" className="sr-only">
        Type any emoji or pick one below.
      </span>
    </div>
  );
}
