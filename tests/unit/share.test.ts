import { describe, expect, it } from 'vitest';
import {
  captureShare,
  clearPendingShare,
  parseShareParams,
  peekPendingShare,
  shareToEntry,
  takePendingShare,
} from '../../src/lib/share';

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    size: () => m.size,
  };
}

function fakeHistory() {
  const urls: string[] = [];
  return {
    state: { depth: 0 },
    replaceState(_s: unknown, _t: string, url?: string | URL | null) {
      urls.push(String(url));
    },
    urls,
  };
}

describe('share parameters', () => {
  it('reads title, text and url', () => {
    expect(parseShareParams('?share_title=Hello&share_text=Some%20text&share_url=https%3A%2F%2Fx.com')).toEqual({
      title: 'Hello',
      text: 'Some text',
      url: 'https://x.com',
    });
  });

  it('ignores empty or missing values', () => {
    expect(parseShareParams('')).toBeNull();
    expect(parseShareParams('?share_title=%20%20&share_text=')).toBeNull();
    expect(parseShareParams('?other=1')).toBeNull();
    expect(parseShareParams('?share_text=Only%20text')).toEqual({ text: 'Only text' });
  });

  it('caps very long text', () => {
    const long = 'a'.repeat(30_000);
    expect(parseShareParams('?share_text=' + long)!.text!.length).toBe(20_000);
  });
});

describe('captureShare', () => {
  it('parks shared content and opens a new entry', () => {
    const storage = memoryStorage();
    const hist = fakeHistory();
    captureShare({ search: '?share_text=Hi%20there', pathname: '/diary/' }, storage, hist);
    expect(hist.urls).toEqual(['/diary/#/entry/new?share=1']);
    expect(peekPendingShare(storage)).toEqual({ text: 'Hi there' });
    // peek does not forget; take does.
    expect(takePendingShare(storage)).toEqual({ text: 'Hi there' });
    expect(takePendingShare(storage)).toBeNull();
  });

  it('does nothing on a normal start', () => {
    const storage = memoryStorage();
    const hist = fakeHistory();
    captureShare({ search: '', pathname: '/' }, storage, hist);
    expect(hist.urls).toEqual([]);
    expect(storage.size()).toBe(0);
  });

  it('survives blocked storage and bad stored data', () => {
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(() => captureShare({ search: '?share_text=x', pathname: '/' }, throwing, fakeHistory())).not.toThrow();
    expect(peekPendingShare(throwing)).toBeNull();
    expect(() => clearPendingShare(throwing)).not.toThrow();

    const storage = memoryStorage();
    storage.setItem('mpd-share', '{not json');
    expect(peekPendingShare(storage)).toBeNull();
  });
});

describe('shareToEntry', () => {
  it('uses a short title and puts text and link in the body', () => {
    expect(shareToEntry({ title: 'Recipe', text: 'Try this', url: 'https://x.com/r' })).toEqual({
      title: 'Recipe',
      body: 'Try this\n\nhttps://x.com/r',
    });
  });

  it('does not repeat a link that is already in the text', () => {
    expect(shareToEntry({ text: 'Look https://x.com/a', url: 'https://x.com/a' }).body).toBe('Look https://x.com/a');
  });

  it('keeps a long title in the body instead of dropping it', () => {
    const title = 'T'.repeat(120);
    expect(shareToEntry({ title })).toEqual({ title: '', body: title });
  });

  it('skips a title that equals the text', () => {
    expect(shareToEntry({ title: 'Same', text: 'Same' })).toEqual({ title: '', body: 'Same' });
  });
});
