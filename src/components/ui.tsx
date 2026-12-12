import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ArrowLeft, Check, Plus, X } from 'lucide-react';
import { MOODS } from '../lib/defaults';
import { formatMoney } from '../lib/money';
import { goBack } from '../lib/router';
import { useDiary } from '../lib/store';
import type { Mood } from '../lib/types';

// ---------------------------------------------------------------------------
// Toasts

interface ToastOptions {
  tone?: 'default' | 'error';
  action?: { label: string; onClick: () => void };
  duration?: number;
}
interface ToastItem extends ToastOptions {
  id: number;
  message: string;
}

const ToastCtx = createContext<(message: string, opts?: ToastOptions) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const dismiss = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const toast = useCallback(
    (message: string, opts: ToastOptions = {}) => {
      const id = nextId.current++;
      setItems((xs) => [...xs.slice(-2), { id, message, ...opts }]);
      setTimeout(() => dismiss(id), opts.duration ?? (opts.action ? 6000 : 3000));
    },
    [dismiss],
  );
  return (
    <ToastCtx.Provider value={toast}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={'toast' + (t.tone === 'error' ? ' toast-error' : '')}>
            <span>{t.message}</span>
            {t.action && (
              <button
                className="toast-action"
                onClick={() => {
                  t.action!.onClick();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------------------------------------------------------------------------
// Modal + confirm dialog

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current();
    window.addEventListener('keydown', onKey);
    const first = ref.current?.querySelector<HTMLElement>('input, textarea, select, button.btn-primary');
    first?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' modal-wide' : '')} role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref}>
        <div className="modal-head">
          <h2 id={titleId}>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

const ConfirmCtx = createContext<(o: ConfirmOptions) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const confirm = useCallback(
    (o: ConfirmOptions) => new Promise<boolean>((resolve) => setState({ ...o, resolve })),
    [],
  );
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <Modal
        open={!!state}
        onClose={() => close(false)}
        title={state?.title ?? ''}
        footer={
          <>
            <button className="btn" onClick={() => close(false)}>
              {state?.cancelLabel ?? 'Cancel'}
            </button>
            <button className={'btn ' + (state?.danger ? 'btn-danger' : 'btn-primary')} onClick={() => close(true)}>
              {state?.confirmLabel ?? 'OK'}
            </button>
          </>
        }
      >
        {typeof state?.message === 'string' ? <p className="muted">{state.message}</p> : state?.message}
      </Modal>
    </ConfirmCtx.Provider>
  );
}

// ---------------------------------------------------------------------------
// Layout pieces

/** Screen header. `back` is the fallback path used when there is no in-app history. */
export function TopBar({
  title,
  back,
  actions,
  subtitle,
}: {
  title: ReactNode;
  back?: string;
  actions?: ReactNode;
  subtitle?: ReactNode;
}) {
  return (
    <header className="topbar">
      {back !== undefined && (
        <button className="icon-btn" onClick={() => goBack(back)} aria-label="Back">
          <ArrowLeft size={22} />
        </button>
      )}
      <div className="topbar-title">
        <h1>{title}</h1>
        {subtitle && <div className="topbar-sub">{subtitle}</div>}
      </div>
      {actions && <div className="topbar-actions">{actions}</div>}
    </header>
  );
}

export function Fab({ onClick, label, icon }: { onClick: () => void; label: string; icon?: ReactNode }) {
  return (
    <button className="fab" onClick={onClick} aria-label={label} title={label}>
      {icon ?? <Plus size={26} />}
    </button>
  );
}

export function EmptyState({
  icon,
  title,
  text,
  action,
}: {
  icon?: ReactNode;
  title: string;
  text?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      {icon && <div className="empty-icon">{icon}</div>}
      <h3>{title}</h3>
      {text && <p className="muted">{text}</p>}
      {action}
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="spinner-wrap" role="status">
      <span className="spinner" aria-hidden="true" />
      {label && <span>{label}</span>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Controls

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: { value: T; label: ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  ariaLabel: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={ariaLabel}>
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={o.value === value}
          className={o.value === value ? 'active' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Chip({
  active,
  onClick,
  children,
  onRemove,
}: {
  active?: boolean;
  onClick?: () => void;
  children: ReactNode;
  onRemove?: () => void;
}) {
  return (
    <span className={'chip' + (active ? ' chip-active' : '')}>
      {onClick ? (
        <button className="chip-btn" onClick={onClick} aria-pressed={active}>
          {children}
        </button>
      ) : (
        <span className="chip-btn">{children}</span>
      )}
      {onRemove && (
        <button className="chip-x" onClick={onRemove} aria-label="Remove">
          <X size={14} />
        </button>
      )}
    </span>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
}) {
  const id = useId();
  return (
    <label className="switch-row" htmlFor={id}>
      <span className="grow">
        <span className="switch-label">{label}</span>
        {description && <span className="small muted block">{description}</span>}
      </span>
      <input id={id} type="checkbox" role="switch" className="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function MoodPicker({
  value,
  onChange,
  compact,
}: {
  value: Mood | null;
  onChange: (m: Mood | null) => void;
  compact?: boolean;
}) {
  return (
    <div className={'mood-picker' + (compact ? ' mood-compact' : '')} role="radiogroup" aria-label="Mood">
      {MOODS.map((m) => (
        <button
          key={m.value}
          role="radio"
          aria-checked={value === m.value}
          aria-label={m.label}
          title={m.label}
          className={'mood-btn' + (value === m.value ? ' active' : '')}
          data-mood={m.value}
          onClick={() => onChange(value === m.value ? null : m.value)}
        >
          <span className="mood-emoji">{m.emoji}</span>
          {!compact && <span className="mood-label">{m.label}</span>}
        </button>
      ))}
    </div>
  );
}

export function moodOf(m: Mood | null | undefined) {
  return m ? MOODS.find((x) => x.value === m) ?? null : null;
}

export function SavedBadge({ state }: { state: SaveState }) {
  if (state === 'idle') return null;
  return (
    <span className="saved-badge" aria-live="polite">
      {state === 'saving' ? 'Saving…' : (
        <>
          <Check size={14} /> Saved
        </>
      )}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Hooks

export type SaveState = 'idle' | 'saving' | 'saved';

/**
 * Saves `value` a short while after it stops changing, when leaving the screen,
 * and right before the app locks. `save` should create or update the record.
 */
export function useAutosave<T>(value: T, save: (v: T) => Promise<void>, delay = 700): { state: SaveState; flush: () => Promise<void> } {
  const { registerFlush } = useDiary();
  const [state, setState] = useState<SaveState>('idle');
  const latest = useRef(value);
  const saveRef = useRef(save);
  const dirty = useRef(false);
  const first = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(true);
  saveRef.current = save;

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (!dirty.current) return;
    dirty.current = false;
    if (mounted.current) setState('saving');
    try {
      await saveRef.current(latest.current);
      if (mounted.current) setState('saved');
    } catch (e) {
      dirty.current = true;
      console.error(e);
      if (mounted.current) setState('idle');
    }
  }, []);

  useEffect(() => {
    latest.current = value;
    if (first.current) {
      first.current = false;
      return;
    }
    dirty.current = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), delay);
  }, [value, delay, flush]);

  useEffect(() => {
    mounted.current = true;
    const unregister = registerFlush(flush);
    return () => {
      mounted.current = false;
      unregister();
      void flush();
    };
  }, [registerFlush, flush]);

  return { state, flush };
}

/** Formats money in the user's currency, respecting the "hide amounts" setting when asked. */
export function useMoney() {
  const { settings } = useDiary();
  return useCallback(
    (minor: number, opts: { compact?: boolean; signed?: boolean; maskable?: boolean } = {}) =>
      opts.maskable && settings.hideAmounts ? '•••••' : formatMoney(minor, settings.currency, opts),
    [settings.currency, settings.hideAmounts],
  );
}

// Decrypted photo URLs are cached in memory and dropped when the app locks.
const urlCache = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();
if (typeof window !== 'undefined') {
  window.addEventListener('diary:locked', () => {
    for (const u of urlCache.values()) URL.revokeObjectURL(u);
    urlCache.clear();
    pending.clear();
  });
}

export function useBlobUrl(id: string | null | undefined): string | null {
  const { vault } = useDiary();
  const [url, setUrl] = useState<string | null>(() => (id ? urlCache.get(id) ?? null : null));
  useEffect(() => {
    if (!id || !vault) return setUrl(null);
    const hit = urlCache.get(id);
    if (hit) return setUrl(hit);
    let alive = true;
    let p = pending.get(id);
    if (!p) {
      p = vault
        .getBlob(id)
        .then((b) => {
          if (!b) return null;
          const u = URL.createObjectURL(b);
          urlCache.set(id, u);
          return u;
        })
        .catch(() => null)
        .finally(() => pending.delete(id));
      pending.set(id, p);
    }
    void p.then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [id, vault]);
  return url;
}

/** Shows an encrypted photo. Uses the small thumbnail unless `full` is set. */
export function Photo({ id, full, alt = '', className }: { id: string; full?: boolean; alt?: string; className?: string }) {
  const url = useBlobUrl(full ? id : 'th_' + id);
  return url ? <img src={url} alt={alt} className={className} draggable={false} /> : <span className={'photo-ph ' + (className ?? '')} />;
}
