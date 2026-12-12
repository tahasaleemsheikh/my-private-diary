import { useEffect, useState } from 'react';

export interface Route {
  /** e.g. "/entry/abc" */
  path: string;
  parts: string[];
  query: URLSearchParams;
}

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, '') || '/';
  const [path, qs = ''] = raw.split('?');
  const clean = path.startsWith('/') ? path : '/' + path;
  return { path: clean, parts: clean.split('/').filter(Boolean), query: new URLSearchParams(qs) };
}

const EVENT = 'diary:route';

function depth(): number {
  return (history.state as { depth?: number } | null)?.depth ?? 0;
}

// Plain <a href="#/…"> links create history entries without our depth marker.
// Give them one, so the in-app back button works after any kind of link.
if (typeof window !== 'undefined') {
  let lastDepth = depth();
  if (history.state == null) history.replaceState({ depth: 0 }, '');
  const stamp = () => {
    if (history.state == null) history.replaceState({ depth: lastDepth + 1 }, '');
    lastDepth = depth();
  };
  window.addEventListener('popstate', stamp);
  window.addEventListener('hashchange', stamp);
  window.addEventListener(EVENT, () => {
    lastDepth = depth();
  });
}

export function navigate(to: string, opts: { replace?: boolean } = {}): void {
  const url = '#' + to;
  if (opts.replace) history.replaceState({ depth: depth() }, '', url);
  else history.pushState({ depth: depth() + 1 }, '', url);
  window.dispatchEvent(new Event(EVENT));
}

/** Goes back inside the app, or to the fallback if the page was opened directly. */
export function goBack(fallback = '/'): void {
  if (depth() > 0) history.back();
  else navigate(fallback, { replace: true });
}

export function useRoute(): Route {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    window.addEventListener('hashchange', update);
    window.addEventListener('popstate', update);
    window.addEventListener(EVENT, update);
    return () => {
      window.removeEventListener('hashchange', update);
      window.removeEventListener('popstate', update);
      window.removeEventListener(EVENT, update);
    };
  }, []);
  return parseHash(hash);
}
