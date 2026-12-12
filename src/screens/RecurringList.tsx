import { useState } from 'react';
import { Repeat } from 'lucide-react';
import { EmptyState, Field, Modal, TopBar, useConfirm, useMoney, useToast } from '../components/ui';
import { addMonths, daysInMonth, formatMedium, monthOf, todayStr } from '../lib/dates';
import { UNKNOWN_CATEGORY } from '../lib/defaults';
import { parseAmount, toInputString } from '../lib/money';
import { useDiary } from '../lib/store';
import type { Recurring } from '../lib/types';
import '../styles/money.css';

const dayIn = (month: string, day: number) => `${month}-${String(Math.min(Math.max(1, day), daysInMonth(month))).padStart(2, '0')}`;

/** The next date this rule will add a transaction. */
export function nextDue(rule: Recurring): string {
  const month = rule.lastMonth ? addMonths(rule.lastMonth, 1) : rule.startMonth;
  return dayIn(month, rule.day);
}

export default function RecurringList() {
  const { recurring, settings, save, moveToTrash } = useDiary();
  const money = useMoney();
  const toast = useToast();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<Recurring | null>(null);
  const [amountStr, setAmountStr] = useState('');
  const [note, setNote] = useState('');
  const [dayStr, setDayStr] = useState('1');

  const cats = new Map(settings.categories.map((c) => [c.id, c]));
  const rules = [...recurring].sort((a, b) => Number(b.active) - Number(a.active) || a.day - b.day);
  const monthlyOut = rules.filter((r) => r.active && r.type === 'expense').reduce((s, r) => s + r.amount, 0);
  const monthlyIn = rules.filter((r) => r.active && r.type === 'income').reduce((s, r) => s + r.amount, 0);

  const openEdit = (r: Recurring) => {
    setEditing(r);
    setAmountStr(toInputString(r.amount, settings.currency));
    setNote(r.note);
    setDayStr(String(r.day));
  };

  const toggle = async (r: Recurring, active: boolean) => {
    let lastMonth = r.lastMonth;
    if (active) {
      // Don't back-fill the months it was paused for.
      const today = todayStr();
      const cur = monthOf(today);
      const skipTo = dayIn(cur, r.day) <= today ? cur : addMonths(cur, -1);
      if (!lastMonth || lastMonth < skipTo) lastMonth = skipTo;
    }
    await save({ ...r, active, lastMonth });
    toast(active ? 'Resumed' : 'Paused');
  };

  const amount = parseAmount(amountStr, settings.currency);
  const day = Number(dayStr);
  const validEdit = amount !== null && Number.isInteger(day) && day >= 1 && day <= 31;

  const saveEdit = async () => {
    if (!editing || !validEdit || amount === null) return;
    await save({ ...editing, amount, note: note.trim(), day });
    setEditing(null);
    toast('Saved');
  };

  const remove = async () => {
    if (!editing) return;
    const ok = await confirm({
      title: 'Stop this repeat?',
      message: 'Transactions already added stay in your history. No new ones will be added.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    await moveToTrash(editing.id);
    setEditing(null);
    toast('Repeat deleted');
  };

  return (
    <div className="screen">
      <TopBar title="Recurring payments" back="/money" />
      <div className="content stack-lg">
        {rules.length === 0 ? (
          <EmptyState
            icon={<Repeat size={30} />}
            title="No recurring payments"
            text="Turn on 'Repeat every month' when adding an expense, for rent, bills or your salary. It will be added for you each month."
          />
        ) : (
          <>
            <div className="grid-2">
              <div className="stat-tile">
                <span className="stat-label">Each month out</span>
                <span className="stat-value">{money(monthlyOut)}</span>
              </div>
              <div className="stat-tile">
                <span className="stat-label">Each month in</span>
                <span className={'stat-value' + (monthlyIn > 0 ? ' good' : '')}>{money(monthlyIn)}</span>
              </div>
            </div>
            <div className="list">
              {rules.map((r) => {
                const cat = cats.get(r.categoryId) ?? UNKNOWN_CATEGORY;
                const title = r.note || cat.name;
                return (
                  <div key={r.id} className={'list-row rec-row' + (r.active ? '' : ' paused')}>
                    <button className="rec-main" onClick={() => openEdit(r)} aria-label={`Edit ${title}`}>
                      <span className="list-icon" aria-hidden="true">
                        {cat.emoji}
                      </span>
                      <span className="grow">
                        <span className="block truncate tx-title">{title}</span>
                        <span className="block small muted">
                          Every month on day {r.day}
                          {r.active ? ` · Next ${formatMedium(nextDue(r))}` : ' · Paused'}
                        </span>
                      </span>
                      <span className={'tx-amt num' + (r.type === 'income' ? ' good' : '')}>
                        {r.type === 'income' ? '+' : '−'}
                        {money(r.amount)}
                      </span>
                    </button>
                    <input
                      type="checkbox"
                      role="switch"
                      className="switch"
                      checked={r.active}
                      aria-label={`Active: ${title}`}
                      onChange={(e) => void toggle(r, e.target.checked)}
                    />
                  </div>
                );
              })}
            </div>
            <p className="small muted">
              Repeats are added automatically when you open the app on or after their day. Pause one to skip it.
            </p>
          </>
        )}
      </div>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title="Edit repeat"
        footer={
          <>
            <button className="btn btn-ghost danger-text" onClick={() => void remove()}>
              Delete
            </button>
            <span className="grow" />
            <button className="btn" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button className="btn btn-primary" disabled={!validEdit} onClick={() => void saveEdit()}>
              Save
            </button>
          </>
        }
      >
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void saveEdit();
          }}
        >
          <Field label="Amount">
            <input className="input num" inputMode="decimal" value={amountStr} onChange={(e) => setAmountStr(e.target.value.replace(/[^\d.,]/g, ''))} />
          </Field>
          <Field label="Note">
            <input className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <Field label="Day of month" hint="If a month is shorter, it is added on the last day.">
            <input className="input num" type="number" min={1} max={31} inputMode="numeric" value={dayStr} onChange={(e) => setDayStr(e.target.value)} />
          </Field>
          <button type="submit" hidden />
        </form>
      </Modal>
    </div>
  );
}
