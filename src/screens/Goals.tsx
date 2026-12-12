import { useState, type FormEvent } from 'react';
import { AlertTriangle, Archive, ArchiveRestore, Minus, Pencil, PiggyBank, Plus, Trash2, X } from 'lucide-react';
import { GoalMeter } from '../components/money/GoalMeter';
import { EmojiChoice } from '../components/money/WalletPicker';
import { EmptyState, Fab, Field, Modal, TopBar, useConfirm, useMoney, useToast } from '../components/ui';
import { formatMedium, friendlyDate, todayStr } from '../lib/dates';
import { newId } from '../lib/defaults';
import { parseAmount, toInputString } from '../lib/money';
import { useDiary } from '../lib/store';
import type { Goal } from '../lib/types';
import { goalReached, goalSaved, monthlyNeeded } from '../lib/wallets';
import '../styles/money.css';
import '../styles/goals.css';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const GOAL_EMOJIS = ['🎯', '🚲', '📱', '💻', '🚗', '🏠', '✈️', '🎓', '💍', '🕋', '🏥', '🎁', '🛋️', '📷', '🐷', '💰'];

type Modals =
  | { kind: 'edit'; goal: Goal | null }
  | { kind: 'money'; goal: Goal; withdraw: boolean }
  | null;

export default function Goals(_props: { parts: string[] }) {
  const { goals, save } = useDiary();
  const money = useMoney();
  const toast = useToast();
  const [modal, setModal] = useState<Modals>(null);
  const [showArchived, setShowArchived] = useState(false);
  const today = todayStr();

  const live = goals.filter((g) => !g.archived);
  const archived = goals.filter((g) => g.archived);
  const totalSaved = live.reduce((s, g) => s + Math.max(0, goalSaved(g)), 0);

  const removeContribution = async (goal: Goal, cid: string) => {
    await save({ ...goal, contributions: goal.contributions.filter((c) => c.id !== cid) });
    toast('Removed');
  };

  return (
    <div className="screen">
      <TopBar title="Savings goals" back="/money" />
      <div className="content stack-lg">
        {live.length === 0 && archived.length === 0 ? (
          <EmptyState
            icon={<PiggyBank size={30} />}
            title="No savings goals yet"
            text="Saving for a bike, a phone or Hajj? Set a target and track every rupee you put aside."
            action={
              <button className="btn btn-primary" onClick={() => setModal({ kind: 'edit', goal: null })}>
                Create your first goal
              </button>
            }
          />
        ) : (
          <>
            {live.length > 0 && (
              <div className="goals-total small muted">
                Saved so far: <strong className="num">{money(totalSaved)}</strong> across {live.length} goal{live.length === 1 ? '' : 's'}
              </div>
            )}
            <div className="goal-list">
              {live.map((g) => (
                <GoalCard
                  key={g.id}
                  goal={g}
                  today={today}
                  onEdit={() => setModal({ kind: 'edit', goal: g })}
                  onAdd={() => setModal({ kind: 'money', goal: g, withdraw: false })}
                  onWithdraw={() => setModal({ kind: 'money', goal: g, withdraw: true })}
                  onRemoveContribution={(cid) => void removeContribution(g, cid)}
                />
              ))}
            </div>
            {archived.length > 0 && (
              <details className="archived" open={showArchived} onToggle={(e) => setShowArchived((e.target as HTMLDetailsElement).open)}>
                <summary className="section-title">Archived ({archived.length})</summary>
                <div className="list">
                  {archived.map((g) => (
                    <button key={g.id} className="list-row" onClick={() => setModal({ kind: 'edit', goal: g })}>
                      <span className="list-icon" aria-hidden="true">
                        {g.emoji}
                      </span>
                      <span className="grow truncate">{g.name}</span>
                      <span className="small muted num">
                        {money(Math.max(0, goalSaved(g)))} / {money(g.target)}
                      </span>
                    </button>
                  ))}
                </div>
              </details>
            )}
          </>
        )}
      </div>

      <Fab label="New goal" onClick={() => setModal({ kind: 'edit', goal: null })} />

      {modal?.kind === 'edit' && <GoalModal goal={modal.goal} onClose={() => setModal(null)} />}
      {modal?.kind === 'money' && <MoneyModal goal={modal.goal} withdraw={modal.withdraw} onClose={() => setModal(null)} />}
    </div>
  );
}

function GoalCard({
  goal,
  today,
  onEdit,
  onAdd,
  onWithdraw,
  onRemoveContribution,
}: {
  goal: Goal;
  today: string;
  onEdit: () => void;
  onAdd: () => void;
  onWithdraw: () => void;
  onRemoveContribution: (id: string) => void;
}) {
  const money = useMoney();
  const need = monthlyNeeded(goal, today);
  const reached = goalReached(goal);
  const saved = goalSaved(goal);
  const history = [...goal.contributions].sort((a, b) => b.date.localeCompare(a.date));
  const signed = (v: number) => (v < 0 ? '−' + money(-v) : '+' + money(v));

  return (
    <section className={'card goal-card' + (reached ? ' reached' : '')} aria-label={goal.name}>
      <div className="goal-top">
        <span className="goal-emoji" aria-hidden="true">
          {goal.emoji}
        </span>
        <div className="grow">
          <h2 className="goal-name">{goal.name}</h2>
          {goal.deadline && <div className="small muted">By {formatMedium(goal.deadline)}</div>}
        </div>
        <button className="icon-btn" aria-label={`Edit ${goal.name}`} title="Edit" onClick={onEdit}>
          <Pencil size={19} />
        </button>
      </div>

      <GoalMeter goal={goal} format={(v) => money(v)} />

      {need && !need.overdue && (
        <p className="goal-plan small">
          Save <strong className="num">{money(need.perMonth)}</strong> / month to reach it by {formatMedium(goal.deadline!)}.
        </p>
      )}
      {need?.overdue && (
        <p className="goal-plan small goal-late">
          <AlertTriangle size={15} aria-hidden="true" /> The deadline has passed · {money(need.perMonth)} still to go
        </p>
      )}
      {reached && saved > goal.target && (
        <p className="goal-plan small muted">{money(saved - goal.target)} more than your target. Well done!</p>
      )}

      <div className="goal-actions">
        <button className="btn btn-primary btn-sm" aria-label={`Add money to ${goal.name}`} onClick={onAdd}>
          <Plus size={16} aria-hidden="true" /> Add money
        </button>
        <button className="btn btn-sm" aria-label={`Withdraw from ${goal.name}`} onClick={onWithdraw} disabled={saved <= 0}>
          <Minus size={16} aria-hidden="true" /> Withdraw
        </button>
      </div>

      {history.length > 0 && (
        <details className="goal-history">
          <summary className="small">History ({history.length})</summary>
          <ul>
            {history.map((c) => (
              <li key={c.id}>
                <span className="small muted">{friendlyDate(c.date, today)}</span>
                <span className={'num' + (c.amount > 0 ? ' good' : '')}>{signed(c.amount)}</span>
                <button
                  className="icon-btn"
                  aria-label={`Remove ${signed(c.amount)} on ${friendlyDate(c.date, today)}`}
                  onClick={() => onRemoveContribution(c.id)}
                >
                  <X size={16} />
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function GoalModal({ goal, onClose }: { goal: Goal | null; onClose: () => void }) {
  const { save, settings, moveToTrash, restoreFromTrash } = useDiary();
  const toast = useToast();
  const confirm = useConfirm();
  const [name, setName] = useState(goal?.name ?? '');
  const [emoji, setEmoji] = useState(goal?.emoji ?? '🎯');
  const [targetStr, setTargetStr] = useState(goal ? toInputString(goal.target, settings.currency) : '');
  const [deadline, setDeadline] = useState(goal?.deadline ?? '');
  const [busy, setBusy] = useState(false);

  const target = parseAmount(targetStr, settings.currency);
  const valid = !!name.trim() && target !== null && (deadline === '' || DATE_RE.test(deadline));

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!valid || busy || target === null) return;
    setBusy(true);
    const now = Date.now();
    const rec: Goal = goal
      ? { ...goal, name: name.trim(), emoji: emoji.trim() || '🎯', target, deadline: deadline || null }
      : {
          id: newId('g-'),
          kind: 'goal',
          name: name.trim(),
          emoji: emoji.trim() || '🎯',
          target,
          deadline: deadline || null,
          contributions: [],
          archived: false,
          createdAt: now,
          updatedAt: now,
        };
    try {
      await save(rec);
      toast(goal ? 'Goal saved' : 'Goal created');
      onClose();
    } catch (err) {
      console.error(err);
      toast('Could not save. Please try again.', { tone: 'error' });
      setBusy(false);
    }
  };

  const archive = async () => {
    if (!goal) return;
    await save({ ...goal, archived: !goal.archived });
    toast(goal.archived ? 'Goal restored' : 'Goal archived');
    onClose();
  };

  const remove = async () => {
    if (!goal) return;
    const ok = await confirm({
      title: `Delete "${goal.name}"?`,
      message: 'You can restore it from the trash for 30 days.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    await moveToTrash(goal.id);
    toast('Goal moved to trash', { action: { label: 'Undo', onClick: () => void restoreFromTrash(goal.id) } });
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={goal ? 'Edit goal' : 'New goal'}
      footer={
        <>
          {goal && (
            <>
              <button type="button" className="icon-btn danger-text" aria-label="Delete goal" title="Delete goal" onClick={() => void remove()}>
                <Trash2 size={19} />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={goal.archived ? 'Unarchive goal' : 'Archive goal'}
                title={goal.archived ? 'Unarchive' : 'Archive'}
                onClick={() => void archive()}
              >
                {goal.archived ? <ArchiveRestore size={19} /> : <Archive size={19} />}
              </button>
            </>
          )}
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={!valid || busy} onClick={() => void submit()}>
            Save goal
          </button>
        </>
      }
    >
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <Field label="Goal name">
          <input className="input" value={name} maxLength={60} placeholder="e.g. New bike" onChange={(e) => setName(e.target.value)} />
        </Field>
        <EmojiChoice value={emoji} onChange={setEmoji} options={GOAL_EMOJIS} />
        <Field label="Target amount">
          <input
            className="input num"
            inputMode="decimal"
            placeholder="0"
            value={targetStr}
            onChange={(e) => setTargetStr(e.target.value.replace(/[^\d.,]/g, ''))}
          />
        </Field>
        <Field label="Deadline" hint="Optional. We'll work out how much to save each month.">
          <input className="input" type="date" value={deadline} min={todayStr()} max="9999-12-31" onChange={(e) => setDeadline(e.target.value)} />
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function MoneyModal({ goal, withdraw, onClose }: { goal: Goal; withdraw: boolean; onClose: () => void }) {
  const { save, settings } = useDiary();
  const money = useMoney();
  const toast = useToast();
  const today = todayStr();
  const [amountStr, setAmountStr] = useState('');
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);

  const saved = Math.max(0, goalSaved(goal));
  const amount = parseAmount(amountStr, settings.currency);
  const tooMuch = withdraw && amount !== null && amount > saved;
  const valid = amount !== null && !tooMuch && DATE_RE.test(date);

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!valid || busy || amount === null) return;
    setBusy(true);
    const wasReached = goalReached(goal);
    const next: Goal = {
      ...goal,
      contributions: [...goal.contributions, { id: newId('c-'), date, amount: withdraw ? -amount : amount }],
    };
    try {
      await save(next);
      toast(!withdraw && !wasReached && goalReached(next) ? `🎉 You reached "${goal.name}"!` : withdraw ? 'Withdrawn' : 'Added');
      onClose();
    } catch (err) {
      console.error(err);
      toast('Could not save. Please try again.', { tone: 'error' });
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={withdraw ? `Withdraw from ${goal.name}` : `Add money to ${goal.name}`}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={!valid || busy} onClick={() => void submit()}>
            {withdraw ? 'Withdraw' : 'Add'}
          </button>
        </>
      }
    >
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <Field label="Amount" hint={withdraw ? `Saved: ${money(saved)}` : `Saved so far: ${money(saved)} of ${money(goal.target)}`}>
          <input
            className="input num"
            inputMode="decimal"
            placeholder="0"
            value={amountStr}
            onChange={(e) => setAmountStr(e.target.value.replace(/[^\d.,]/g, ''))}
          />
        </Field>
        {tooMuch && (
          <p className="field-error" role="alert">
            You only have {money(saved)} saved for this goal.
          </p>
        )}
        <Field label="Date">
          <input className="input" type="date" value={date} max="9999-12-31" onChange={(e) => setDate(e.target.value)} />
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
