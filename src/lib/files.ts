import type { Bytes } from './crypto';
import { formatLong } from './dates';
import { formatMoney, toInputString } from './money';
import type { Category, Entry, Expense, Journal } from './types';
import { MOODS } from './defaults';

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** On phones this opens the share sheet (save to Drive, WhatsApp, etc.); elsewhere it downloads. */
export async function shareOrDownload(filename: string, blob: Blob): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], filename, { type: blob.type });
  const isTouch = matchMedia('(pointer: coarse)').matches;
  if (isTouch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
    }
  }
  downloadBlob(filename, blob);
  return 'downloaded';
}

export function pickFile(accept: string, multiple = false): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}

export interface ProcessedImage {
  bytes: Bytes;
  w: number;
  h: number;
  mime: string;
}

/** Resizes a photo and re-encodes it as JPEG (this also strips location data from the camera). */
export async function processImage(file: Blob, maxDim: number, quality = 0.82): Promise<ProcessedImage> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await new Promise<Blob>((res, rej) =>
    canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not read image'))), 'image/jpeg', quality),
  );
  return { bytes: new Uint8Array(await blob.arrayBuffer()), w, h, mime: 'image/jpeg' };
}

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function expensesToCsv(expenses: Expense[], categories: Category[], currency: string): string {
  const cats = new Map(categories.map((c) => [c.id, c.name]));
  const rows = [['Date', 'Type', 'Category', 'Amount', 'Currency', 'Method', 'Why', 'Note']];
  for (const x of [...expenses].sort((a, b) => a.date.localeCompare(b.date))) {
    rows.push([
      x.date,
      x.type,
      cats.get(x.categoryId) ?? 'Uncategorised',
      (x.type === 'expense' ? '-' : '') + toInputString(x.amount, currency),
      currency,
      x.method ?? '',
      x.reason ?? '',
      x.note,
    ]);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

export function entriesToMarkdown(entries: Entry[], journals: Journal[]): string {
  const names = new Map(journals.map((j) => [j.id, j.name]));
  const sorted = [...entries].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  return sorted
    .map((e) => {
      const mood = e.mood ? MOODS.find((m) => m.value === e.mood) : null;
      const meta = [
        `${formatLong(e.date)} · ${e.time}`,
        names.get(e.journalId),
        mood ? `${mood.emoji} ${mood.label}` : null,
        e.tags.length ? e.tags.map((t) => '#' + t).join(' ') : null,
      ]
        .filter(Boolean)
        .join(' · ');
      return `## ${e.title || 'Untitled'}\n\n_${meta}_\n\n${e.body}\n`;
    })
    .join('\n---\n\n');
}

export function moneyLine(x: Expense, currency: string): string {
  return (x.type === 'expense' ? '−' : '+') + formatMoney(x.amount, currency);
}
