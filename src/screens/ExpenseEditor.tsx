import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Repeat, Trash2 } from 'lucide-react';
import { Chip, EmptyState, Field, Segmented, Switch, TopBar, useToast } from '../components/ui';
import { addDays, addMonths, monthOf, todayStr } from '../lib/dates';
import { PAY_METHODS, newId } from '../lib/defaults';
import { parseAmount, toInputString } from '../lib/money';
import { goBack, navigate } from '../lib/router';
import { useDiary } from '../lib/store';
import type { Expense, MoneyType, PayMethod, Recurring } from '../lib/types';
import '../styles/money.css';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function currencySymbol(code: string): string {
  try {
    return (
      new Intl.NumberFormat(undefined, { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' })
        .formatToParts(0)
        .find((p) => p.type === 'currency')?.value ?? code
    );
  } catch {
    return code;
  }
}

export default function ExpenseEditor({ id, query }: { id: string | null; query: URLSearchParams }) {
  const { get, save, saveMany, moveToTrash, restoreFromTrash, settings } = useDiary();
  const toast = useToast();
  const today = todayStr();

  const found = id ? get(id) : undefined;
  const existing = found?.kind === 'expense' && !found.deletedAt ? found : undefined;

  const [type, setType] = useState<MoneyType>(() =>
    existing ? existing.type : query.get('type') === 'income' ? 'income' : 'expense',
  );
  const [amountStr, setAmountStr] = useState(() => (existing ? toInputString(existing.amount, settings.currency) : ''));
  const [categoryId, setCategoryId] = useState<string | null>(() => existing?.categoryId ?? null);
  const [date, setDate] = useState(() => {
    if (existing) return existing.date;
    const q = query.get('date') ?? '';
    return DATE_RE.test(q) ? q : today;
  });
  const [note, setNote] = useState(existing?.note ?? '');
  const [method, setMethod] = useState<PayMethod | null>(existing?.method ?? null);
  const [repeat, setRepeat] = useState(false);
  const [busy, setBusy] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);

  const categories = useMemo(() => settings.categories.filter((c) => c.type === type), [settings.categories, type]);
  const amount = parseAmount(amountStr, settings.currency);
  const valid = amount !== null && !!categoryId && DATE_RE.test(date);
  const symbol = currencySymbol(settings.currency);

  if (id && !existing) {
    return (
      <div className="screen">
        <TopBar title="Transaction" back="/money" />
        <div className="content">
          <EmptyState title="This transaction was not found" text="It may have been deleted." />
        </div>
      </div>
    );
  }

  const changeType = (t: MoneyType) => {
    setType(t);
    const cat = settings.categories.find((c) => c.id === categoryId);
    if (cat && cat.type !== t) setCategoryId(null);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || busy || amount === null || !categoryId) {
      if (amount === null) amountRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const now = Date.now();
      if (existing) {
        await save({ ...existing, type, amount, categoryId, date, note: note.trim(), method });
      } else {
        const recs: (Expense | Recurring)[] = [];
        let recurringId: string | null = null;
        if (repeat) {
          recurringId = newId('r-');
          recs.push({
            id: recurringId,
            kind: 'recurring',
            type,
            amount,
            categoryId,
            note: note.trim(),
            method,
            day: Number(date.slice(8, 10)),
            startMonth: addMonths(monthOf(date), 1),
            lastMonth: monthOf(date),
            active: true,
            createdAt: now,
            updatedAt: now,
          });
        }
        recs.push({
          id: newId('x-'),
          kind: 'expense',
          type,
          amount,
          categoryId,
          date,
          note: note.trim(),
          method,
          recurringId,
          createdAt: now,
          updatedAt: now,
        });
        await saveMany(recs);
      }
      toast('Saved');
      goBack('/money');
    } catch (err) {
      console.error(err);
      toast('Could not save. Please try again.', { tone: 'error' });
      setBusy(false);
    }
  };

  const onDelete = async () => {
    if (!existing) return;
    await moveToTrash(existing.id);
    toast(type === 'income' ? 'Income moved to trash' : 'Expense moved to trash', {
      action: { label: 'Undo', onClick: () => void restoreFromTrash(existing.id) },
    });
    goBack('/money');
  };

  const title = existing ? (type === 'income' ? 'Edit income' : 'Edit expense') : type === 'income' ? 'Add income' : 'Add expense';

  return (
    <div className="screen">
      <TopBar
        title={title}
        back="/money"
        actions={
          existing && (
            <button className="icon-btn" aria-label="Delete" title="Delete" onClick={() => void onDelete()}>
              <Trash2 size={21} />
            </button>
          )
        }
      />
      <form className="content expense-form" onSubmit={(e) => void onSubmit(e)} noValidate>
        <div className="expense-type">
          <Segmented
            ariaLabel="Type"
            value={type}
            onChange={changeType}
            options={[
              { value: 'expense', label: 'Expense' },
              { value: 'income', label: 'Income' },
            ]}
          />
        </div>

        <label className={'amount-box' + (type === 'income' ? ' income' : '')}>
          <span className="amount-symbol" aria-hidden="true">
            {symbol}
          </span>
          <input
            ref={amountRef}
            className="amount-input num"
            aria-label="Amount"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            autoFocus={!existing}
            value={amountStr}
            onChange={(e) => setAmountStr(e.target.value.replace(/[^\d.,]/g, ''))}
          />
        </label>

        <section aria-label="Category">
          <div className="section-title">Category</div>
          <div className="cat-grid">
            {categories.map((c) => (
              <button
                type="button"
                key={c.id}
                className={'cat-tile' + (categoryId === c.id ? ' active' : '')}
                aria-label={c.name}
                aria-pressed={categoryId === c.id}
                onClick={() => setCategoryId(c.id)}
              >
                <span className="cat-emoji" aria-hidden="true">
                  {c.emoji}
                </span>
                <span className="cat-name" aria-hidden="true">
                  {c.name}
                </span>
              </button>
            ))}
          </div>
          <a className="card-link small" href="#/settings/categories">
            Edit categories
          </a>
        </section>

        <div className="stack">
          <Field label="Date">
            <input className="input" type="date" value={date} max="9999-12-31" onChange={(e) => setDate(e.target.value)} />
          </Field>
          <div className="row-wrap">
            <Chip active={date === today} onClick={() => setDate(today)}>
              Today
            </Chip>
            <Chip active={date === addDays(today, -1)} onClick={() => setDate(addDays(today, -1))}>
              Yesterday
            </Chip>
          </div>

          <Field label="Note">
            <input
              className="input"
              value={note}
              maxLength={200}
              placeholder={type === 'income' ? 'e.g. December salary' : 'e.g. Lunch with Ali'}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>

          <div>
            <div className="field-label" id="method-label">
              Paid with
            </div>
            <div className="row-wrap method-row" role="group" aria-labelledby="method-label">
              {PAY_METHODS.map((m) => (
                <Chip key={m.value} active={method === m.value} onClick={() => setMethod(method === m.value ? null : m.value)}>
                  {m.label}
                </Chip>
              ))}
            </div>
          </div>

          {!existing && (
            <Switch
              checked={repeat}
              onChange={setRepeat}
              label="Repeat every month"
              description={`Adds this automatically on day ${Number(date.slice(8, 10)) || 1} of each month`}
            />
          )}
          {existing?.recurringId && (
            <div className="banner banner-info">
              <Repeat size={18} aria-hidden="true" />
              <span className="grow">This is part of a monthly repeat.</span>
              <button type="button" className="card-link" onClick={() => navigate('/recurring')}>
                Manage
              </button>
            </div>
          )}
        </div>

        <div className="editor-actions">
          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={!valid || busy}>
            Save
          </button>
        </div>
      </form>
    </div>
  );
}
