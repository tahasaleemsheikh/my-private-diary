import { ArrowLeftRight, BookOpen, Notebook, Repeat, RotateCcw, StickyNote, Trash2, Wallet } from 'lucide-react';
import type { ReactNode } from 'react';
import { EmptyState, TopBar, useConfirm, useMoney, useToast } from '../components/ui';
import { formatMedium, timeAgo } from '../lib/dates';
import { TRASH_DAYS, UNKNOWN_CATEGORY } from '../lib/defaults';
import { reasonOf, type ReasonInfo } from '../lib/reasons';
import { useDiary } from '../lib/store';
import type { AnyRecord, Category } from '../lib/types';
import '../styles/money.css';
import '../styles/settings.css';

const DAY = 86_400_000;

function describe(
  r: AnyRecord,
  cats: Map<string, Category>,
  money: (minor: number) => string,
): { icon: ReactNode; title: string; sub: string; kind: string; why?: ReasonInfo } {
  switch (r.kind) {
    case 'entry':
      return {
        icon: <BookOpen size={20} />,
        title: r.title || 'Untitled entry',
        sub: formatMedium(r.date),
        kind: 'Diary entry',
      };
    case 'note': {
      const first = r.body.split('\n').find((l) => l.trim()) ?? r.checklist?.[0]?.text ?? '';
      return { icon: <StickyNote size={20} />, title: r.title || first || 'Untitled note', sub: '', kind: 'Note' };
    }
    case 'expense': {
      const c = cats.get(r.categoryId) ?? UNKNOWN_CATEGORY;
      return {
        icon: <span aria-hidden="true">{c.emoji}</span>,
        title: r.note || c.name,
        sub: `${r.type === 'income' ? '+' : '−'}${money(r.amount)} · ${formatMedium(r.date)}`,
        kind: r.type === 'income' ? 'Income' : 'Expense',
        why: r.type === 'expense' ? reasonOf(r.reason) : undefined,
      };
    }
    case 'journal':
      return { icon: <Notebook size={20} />, title: r.name, sub: '', kind: 'Journal' };
    case 'recurring': {
      const c = cats.get(r.categoryId) ?? UNKNOWN_CATEGORY;
      return { icon: <Repeat size={20} />, title: r.note || c.name, sub: money(r.amount), kind: 'Recurring payment' };
    }
    case 'wallet':
      return { icon: <span aria-hidden="true">{r.emoji}</span>, title: r.name, sub: '', kind: 'Wallet' };
    case 'transfer':
      return {
        icon: <ArrowLeftRight size={20} />,
        title: r.note || 'Transfer',
        sub: `${money(r.amount)} · ${formatMedium(r.date)}`,
        kind: 'Transfer',
      };
    case 'goal':
      return { icon: <span aria-hidden="true">{r.emoji}</span>, title: r.name, sub: money(r.target), kind: 'Savings goal' };
    default:
      return { icon: <Wallet size={20} />, title: 'Item', sub: '', kind: '' };
  }
}

export default function Trash() {
  const { trash, settings, restoreFromTrash, deleteForever, get } = useDiary();
  const toast = useToast();
  const confirm = useConfirm();
  const money = useMoney();
  const cats = new Map(settings.categories.map((c) => [c.id, c]));
  const now = Date.now();

  async function restore(r: AnyRecord) {
    await restoreFromTrash(r.id);
    // An entry needs its journal back too.
    if (r.kind === 'entry') {
      const j = get(r.journalId);
      if (j?.deletedAt) await restoreFromTrash(j.id);
    }
    toast('Restored');
  }

  async function removeOne(r: AnyRecord, title: string) {
    const ok = await confirm({
      title: 'Delete forever?',
      message: `"${title}" will be permanently deleted. This cannot be undone.`,
      confirmLabel: 'Delete forever',
      danger: true,
    });
    if (!ok) return;
    await deleteForever([r.id]);
    toast('Deleted forever');
  }

  async function emptyTrash() {
    const ok = await confirm({
      title: 'Empty trash?',
      message: `${trash.length} ${trash.length === 1 ? 'item' : 'items'} will be permanently deleted. This cannot be undone.`,
      confirmLabel: 'Empty trash',
      danger: true,
    });
    if (!ok) return;
    await deleteForever(trash.map((r) => r.id));
    toast('Trash emptied');
  }

  return (
    <div className="screen">
      <TopBar
        title="Trash"
        back="/more"
        actions={
          trash.length > 0 && (
            <button type="button" className="btn btn-sm btn-ghost danger-text" onClick={() => void emptyTrash()}>
              Empty trash
            </button>
          )
        }
      />
      <div className="content set-page">
        {trash.length === 0 ? (
          <EmptyState
            icon={<Trash2 size={30} />}
            title="Trash is empty"
            text={`Deleted items stay here for ${TRASH_DAYS} days, so you can bring them back.`}
          />
        ) : (
          <>
            <p className="muted small set-intro">
              Items are deleted forever {TRASH_DAYS} days after you move them here.
            </p>
            <ul className="list trash-list">
              {trash.map((r) => {
                const d = describe(r, cats, (m) => money(m));
                const left = Math.max(0, TRASH_DAYS - Math.floor((now - (r.deletedAt ?? now)) / DAY));
                return (
                  <li key={r.id} className="list-row trash-row">
                    <span className="list-icon">{d.icon}</span>
                    <div className="grow trash-info">
                      <span className="set-label truncate block">
                        {d.title}
                        {d.why && (
                          <span className="tx-reason" role="img" aria-label={'Why: ' + d.why.label} title={d.why.label}>
                            {d.why.emoji}
                          </span>
                        )}
                      </span>
                      <span className="small muted block">
                        {d.kind}
                        {d.sub && ` · ${d.sub}`}
                      </span>
                      <span className="tiny faint block">
                        Deleted {timeAgo(r.deletedAt ?? now, now)} · {left === 0 ? 'removed today' : `removed in ${left} day${left === 1 ? '' : 's'}`}
                      </span>
                    </div>
                    <div className="trash-actions">
                      <button type="button" className="btn btn-sm" onClick={() => void restore(r)}>
                        <RotateCcw size={15} /> Restore
                      </button>
                      <button type="button" className="btn btn-sm btn-ghost danger-text" onClick={() => void removeOne(r, d.title)}>
                        Delete forever
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
