import { useMemo, useState } from 'react';
import { FileSpreadsheet, FileUp, ShieldCheck } from 'lucide-react';
import { WalletPicker } from '../components/money/WalletPicker';
import { EmptyState, Field, Segmented, Spinner, TopBar, useMoney, useToast } from '../components/ui';
import { friendlyDate, todayStr } from '../lib/dates';
import { newId } from '../lib/defaults';
import { pickFile } from '../lib/files';
import { navigate } from '../lib/router';
import {
  NOTE_MAX,
  analyzeStatement,
  existingImportKeys,
  extractRows,
  isUsableMap,
  mapColumns,
  type Analysis,
  type ColumnMap,
  type DateOrder,
  type StatementRow,
} from '../lib/statementImport';
import { useDiary } from '../lib/store';
import type { Expense } from '../lib/types';
import '../styles/import.css';

const MAX_BYTES = 10 * 1024 * 1024;

interface RowChoice {
  include?: boolean;
  categoryId?: string;
}

const FIELDS: { key: keyof ColumnMap; label: string; hint?: string }[] = [
  { key: 'date', label: 'Date' },
  { key: 'description', label: 'Description' },
  { key: 'amount', label: 'Amount', hint: 'One column; minus = money out' },
  { key: 'debit', label: 'Money out (debit)' },
  { key: 'credit', label: 'Money in (credit)' },
  { key: 'direction', label: 'Dr / Cr column' },
];

export default function ImportStatement() {
  const { expenses, trash, settings, wallets, saveMany } = useDiary();
  const money = useMoney();
  const toast = useToast();
  const today = todayStr();

  const [fileName, setFileName] = useState('');
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [headerIndex, setHeaderIndex] = useState(0);
  const [map, setMap] = useState<ColumnMap | null>(null);
  const [order, setOrder] = useState<DateOrder>('dmy');
  const [choices, setChoices] = useState<Map<string, RowChoice>>(new Map());
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showColumns, setShowColumns] = useState(false);

  const activeWallets = useMemo(() => wallets.filter((w) => !w.archived), [wallets]);
  const [walletId, setWalletId] = useState<string | null>(() =>
    settings.defaultWalletId && wallets.some((w) => w.id === settings.defaultWalletId && !w.archived)
      ? settings.defaultWalletId
      : null,
  );

  const existingKeys = useMemo(
    () => existingImportKeys([...expenses, ...trash.filter((r): r is Expense => r.kind === 'expense')]),
    [expenses, trash],
  );

  const table = analysis?.table ?? [];
  const header = table[headerIndex] ?? [];
  const columnCount = Math.max(0, ...table.slice(headerIndex, headerIndex + 30).map((r) => r.length));
  const sample = table[headerIndex + 1] ?? [];

  const { rows, skipped } = useMemo(() => {
    if (!analysis || !map || !isUsableMap(map)) return { rows: [] as StatementRow[], skipped: 0 };
    return extractRows(analysis.table, headerIndex, map, {
      currency: settings.currency,
      categories: settings.categories,
      existingKeys,
      order,
    });
  }, [analysis, map, headerIndex, order, settings.currency, settings.categories, existingKeys]);

  const included = (r: StatementRow) => choices.get(r.importKey)?.include ?? !r.duplicate;
  const categoryOf = (r: StatementRow) => choices.get(r.importKey)?.categoryId ?? r.categoryId;
  const chosen = rows.filter(included);
  const duplicates = rows.filter((r) => r.duplicate).length;
  const missingCategory = chosen.some((r) => !categoryOf(r));
  const outTotal = chosen.reduce((s, r) => s + (r.type === 'expense' ? r.amount : 0), 0);
  const inTotal = chosen.reduce((s, r) => s + (r.type === 'income' ? r.amount : 0), 0);

  const setChoice = (key: string, patch: RowChoice) =>
    setChoices((m) => new Map(m).set(key, { ...m.get(key), ...patch }));

  const selectAll = (on: boolean) =>
    setChoices((m) => {
      const next = new Map(m);
      for (const r of rows) next.set(r.importKey, { ...next.get(r.importKey), include: on && !r.duplicate });
      return next;
    });

  async function chooseFile() {
    const [file] = await pickFile('.csv,.txt,.tsv,text/csv,text/plain,text/tab-separated-values');
    if (!file) return;
    setError(null);
    if (/\.(xlsx?|pdf|ods|numbers)$/i.test(file.name)) {
      setError('This is not a CSV file. Open it in Excel or Google Sheets and save it as CSV, or download the CSV version from your bank.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('This file is too large (over 10 MB). Try exporting a shorter date range.');
      return;
    }
    setReading(true);
    try {
      const a = analyzeStatement(await file.text());
      if (!a.table.length) {
        setError('This file is empty.');
        return;
      }
      setFileName(file.name);
      setAnalysis(a);
      setHeaderIndex(a.headerIndex >= 0 ? a.headerIndex : 0);
      setMap(a.headerIndex >= 0 ? a.map : mapColumns(a.table[0]));
      setOrder(a.order);
      setChoices(new Map());
      setShowColumns(a.headerIndex < 0);
    } catch (e) {
      console.error(e);
      setError('Could not read this file.');
    } finally {
      setReading(false);
    }
  }

  function changeHeader(i: number) {
    if (!analysis) return;
    setHeaderIndex(i);
    setMap(mapColumns(analysis.table[i] ?? []));
    setChoices(new Map());
  }

  function changeColumn(key: keyof ColumnMap, value: number) {
    setMap((m) => {
      const next = { ...(m ?? mapColumns([])), [key]: value };
      // A column can only mean one thing.
      for (const f of FIELDS) if (f.key !== key && value >= 0 && next[f.key] === value) next[f.key] = -1;
      return next;
    });
  }

  async function importNow() {
    if (!chosen.length || missingCategory || saving) return;
    setSaving(true);
    try {
      const now = Date.now();
      const recs: Expense[] = chosen.map((r, i) => ({
        id: newId('x-'),
        kind: 'expense',
        type: r.type,
        amount: r.amount,
        categoryId: categoryOf(r)!,
        date: r.date,
        note: r.description.slice(0, NOTE_MAX),
        method: walletId ? null : 'bank',
        walletId,
        recurringId: null,
        importKey: r.importKey,
        createdAt: now + i,
        updatedAt: now,
      }));
      await saveMany(recs);
      toast(`Imported ${recs.length} transaction${recs.length === 1 ? '' : 's'}`);
      navigate('/money', { replace: true });
    } catch (e) {
      console.error(e);
      toast('Could not import. Please try again.', { tone: 'error' });
      setSaving(false);
    }
  }

  const colName = (i: number) => (header[i] ? header[i] : `Column ${i + 1}`);
  const usable = !!map && isUsableMap(map);

  return (
    <div className="screen">
      <TopBar title="Import bank statement" back="/money" />
      <div className="content stack-lg import-page">
        <p className="banner banner-info import-privacy">
          <ShieldCheck size={18} aria-hidden="true" />
          <span>The file is read on this device. Nothing is uploaded.</span>
        </p>

        {!analysis ? (
          <EmptyState
            icon={<FileSpreadsheet size={30} />}
            title="Add transactions from your bank"
            text="Download your statement as a CSV file from your bank's app or website, then choose it here. Works with debit/credit or single-amount columns."
            action={
              reading ? (
                <Spinner label="Reading…" />
              ) : (
                <button className="btn btn-primary btn-lg" onClick={() => void chooseFile()}>
                  <FileUp size={18} aria-hidden="true" /> Choose CSV file
                </button>
              )
            }
          />
        ) : (
          <>
            <section className="card stack" aria-labelledby="file-title">
              <div className="card-head">
                <h2 id="file-title" className="truncate">
                  {fileName}
                </h2>
                <button className="btn btn-sm" onClick={() => void chooseFile()}>
                  Change file
                </button>
              </div>
              <p className="small muted">
                {usable
                  ? `Found ${rows.length} transaction${rows.length === 1 ? '' : 's'}` +
                    (duplicates ? `, ${duplicates} already imported` : '') +
                    (skipped ? `. Skipped ${skipped} other line${skipped === 1 ? '' : 's'} (balances, totals).` : '.')
                  : 'Tell us which columns hold the date and the amount.'}
              </p>

              {analysis.ambiguousOrder && (
                <div className="stack-sm">
                  <div className="field-label">How are dates written?</div>
                  <Segmented
                    ariaLabel="Date format"
                    value={order}
                    onChange={setOrder}
                    options={[
                      { value: 'dmy', label: 'Day first (31/12)' },
                      { value: 'mdy', label: 'Month first (12/31)' },
                    ]}
                  />
                </div>
              )}

              <button
                type="button"
                className="card-link small import-toggle"
                aria-expanded={showColumns}
                onClick={() => setShowColumns((s) => !s)}
              >
                {showColumns ? 'Hide columns' : 'Columns look wrong? Change them'}
              </button>

              {showColumns && (
                <div className="import-columns">
                  <Field label="Column names are on row">
                    <select className="input" value={headerIndex} onChange={(e) => changeHeader(Number(e.target.value))}>
                      {table.slice(0, 30).map((r, i) => (
                        <option key={i} value={i}>
                          {i + 1}: {r.filter(Boolean).slice(0, 4).join(' · ').slice(0, 60)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {FIELDS.map((f) => (
                    <Field key={f.key} label={f.label} hint={f.hint}>
                      <select
                        className="input"
                        value={map?.[f.key] ?? -1}
                        onChange={(e) => changeColumn(f.key, Number(e.target.value))}
                      >
                        <option value={-1}>— None —</option>
                        {Array.from({ length: columnCount }, (_, i) => (
                          <option key={i} value={i}>
                            {colName(i)}
                            {sample[i] ? ` (e.g. ${sample[i].slice(0, 24)})` : ''}
                          </option>
                        ))}
                      </select>
                    </Field>
                  ))}
                </div>
              )}
            </section>

            {usable && rows.length > 0 && (
              <section className="stack" aria-labelledby="preview-title">
                <div className="row between">
                  <h2 id="preview-title" className="section-title" style={{ margin: '0 4px' }}>
                    Transactions
                  </h2>
                  <div className="row" style={{ gap: 4 }}>
                    <button className="btn btn-ghost btn-sm" onClick={() => selectAll(true)}>
                      Select all
                    </button>
                    <button className="btn btn-ghost btn-sm" onClick={() => selectAll(false)}>
                      None
                    </button>
                  </div>
                </div>
                <ul className="import-list" aria-label="Transactions in the file">
                  {rows.map((r) => {
                    const on = included(r);
                    const cats = settings.categories.filter((c) => c.type === r.type);
                    const label = r.description || 'No description';
                    return (
                      <li key={r.importKey} className={'import-row' + (on ? '' : ' off')}>
                        <input
                          type="checkbox"
                          className="import-check"
                          checked={on}
                          onChange={(e) => setChoice(r.importKey, { include: e.target.checked })}
                          aria-label={`Import ${label}, ${friendlyDate(r.date, today)}`}
                        />
                        <div className="import-main">
                          <div className="row between import-top">
                            <span className="truncate import-desc" title={r.description}>
                              {label}
                            </span>
                            <span className={'num import-amt' + (r.type === 'income' ? ' good' : '')}>
                              {r.type === 'income' ? '+' : '−'}
                              {money(r.amount)}
                            </span>
                          </div>
                          <div className="row import-meta">
                            <span className="small muted">{friendlyDate(r.date, today)}</span>
                            {r.duplicate && <span className="import-badge">Already imported</span>}
                            <select
                              className="input input-sm import-cat"
                              aria-label={`Category for ${label}`}
                              value={categoryOf(r) ?? ''}
                              onChange={(e) => setChoice(r.importKey, { categoryId: e.target.value, include: true })}
                            >
                              {!categoryOf(r) && <option value="">Choose a category</option>}
                              {cats.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.emoji} {c.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {usable && rows.length === 0 && (
              <p className="small muted center">
                No transactions found with these columns. Check the columns above, or the date format.
              </p>
            )}

            {rows.length > 0 && (
              <section className="card stack" aria-label="Import">
                {activeWallets.length > 0 && (
                  <div>
                    <div className="field-label" id="import-wallet-label">
                      Add to wallet
                    </div>
                    <WalletPicker
                      wallets={activeWallets}
                      value={walletId}
                      onChange={setWalletId}
                      labelId="import-wallet-label"
                    />
                  </div>
                )}
                <div className="row between small">
                  <span className="muted">Money out</span>
                  <span className="num">−{money(outTotal)}</span>
                </div>
                <div className="row between small">
                  <span className="muted">Money in</span>
                  <span className="num good">+{money(inTotal)}</span>
                </div>
                {missingCategory && (
                  <p className="field-error" role="alert">
                    Choose a category for every selected transaction.
                  </p>
                )}
                {saving ? (
                  <Spinner label="Encrypting and saving…" />
                ) : (
                  <button
                    className="btn btn-primary btn-lg btn-block"
                    disabled={!chosen.length || missingCategory}
                    onClick={() => void importNow()}
                  >
                    Import {chosen.length} transaction{chosen.length === 1 ? '' : 's'}
                  </button>
                )}
              </section>
            )}
          </>
        )}

        {error && (
          <div className="banner banner-danger" role="alert">
            <span>{error}</span>
          </div>
        )}
      </div>
    </div>
  );
}
