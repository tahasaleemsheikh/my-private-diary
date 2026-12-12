import type { ReactNode } from 'react';

export function FilterChip({
  active,
  onClick,
  label,
  children,
}: {
  active: boolean;
  onClick: () => void;
  /** Accessible name when the visible content is only an emoji or icon. */
  label?: string;
  children: ReactNode;
}) {
  return (
    <span className={'chip' + (active ? ' chip-active' : '')}>
      <button className="chip-btn" aria-pressed={active} aria-label={label} title={label} onClick={onClick}>
        {children}
      </button>
    </span>
  );
}
