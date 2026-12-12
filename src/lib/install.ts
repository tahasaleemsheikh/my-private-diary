import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());

/** Must run early (imported from main.tsx) so the browser's install event is not missed. */
export function captureInstallPrompt(): void {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    emit();
  });
}

/** The parts of `navigator` the checks below read (so tests can pass fakes). */
export interface NavLike {
  userAgent: string;
  platform?: string;
  maxTouchPoints?: number;
  standalone?: boolean;
}

const realNav = (): NavLike | null => (typeof navigator === 'undefined' ? null : (navigator as unknown as NavLike));

/** iPhone, iPod or iPad (iPadOS reports itself as a Mac with a touch screen). */
export function isIOS(nav: NavLike | null = realNav()): boolean {
  if (!nav) return false;
  if (/iPhone|iPad|iPod/i.test(nav.userAgent)) return true;
  return (nav.platform === 'MacIntel' || /Macintosh/.test(nav.userAgent)) && (nav.maxTouchPoints ?? 0) > 1;
}

/** Safari itself on iOS (not Chrome, Firefox, Edge or an app's built-in browser). */
export function isIOSSafari(nav: NavLike | null = realNav()): boolean {
  if (!nav || !isIOS(nav)) return false;
  return /Safari/.test(nav.userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|YaBrowser|DuckDuckGo|FBAN|FBAV|Instagram|Line\//.test(nav.userAgent);
}

/** Android phone or tablet. */
export function isAndroid(nav: NavLike | null = realNav()): boolean {
  return !!nav && /Android/i.test(nav.userAgent);
}

/** Where the website offers the Android app file (built by android/build-apk.mjs). */
export const APK_URL = `${import.meta.env.BASE_URL}download/my-private-diary.apk`;

/** Offer the APK download in an Android browser tab, not inside the installed app. */
export function offerApk(nav: NavLike | null = realNav(), standalone: boolean = isStandalone(nav)): boolean {
  return isAndroid(nav) && !standalone;
}

/** Running as an installed app (home screen / Start menu), not in a browser tab. */
export function isStandalone(
  nav: NavLike | null = realNav(),
  match: ((q: string) => boolean) | null = typeof matchMedia === 'undefined' ? null : (q) => matchMedia(q).matches,
): boolean {
  if (nav?.standalone === true) return true;
  return !!match && (match('(display-mode: standalone)') || match('(display-mode: fullscreen)'));
}

/** Same as isStandalone(), for existing callers. */
export const isInstalled = (): boolean => isStandalone();

/**
 * How this device can install the app:
 * - installed:  already running as the app
 * - prompt:     the browser offers a one-tap install (Chrome / Edge / Android)
 * - ios-safari: iPhone/iPad Safari: Share → Add to Home Screen
 * - ios-other:  another browser on iPhone/iPad: open in Safari (or its Share menu)
 * - manual:     anything else: show general instructions
 */
export type InstallMode = 'installed' | 'prompt' | 'ios-safari' | 'ios-other' | 'manual';

export function installMode(opts: { standalone: boolean; canPrompt: boolean; nav: NavLike | null }): InstallMode {
  if (opts.standalone) return 'installed';
  if (opts.canPrompt) return 'prompt';
  if (isIOS(opts.nav)) return isIOSSafari(opts.nav) ? 'ios-safari' : 'ios-other';
  return 'manual';
}

/** `canInstall` is true when the browser offers an install prompt (Chrome / Edge / Android). */
export function useInstallPrompt(): {
  canInstall: boolean;
  installed: boolean;
  mode: InstallMode;
  /** iPhone/iPad, not installed yet: the user must add it from the Share menu. */
  needsIOSHelp: boolean;
  install: () => Promise<boolean>;
} {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    listeners.add(f);
    return () => {
      listeners.delete(f);
    };
  }, []);
  const installed = isStandalone();
  const mode = installMode({ standalone: installed, canPrompt: !!deferred, nav: realNav() });
  return {
    canInstall: !!deferred,
    installed,
    mode,
    needsIOSHelp: mode === 'ios-safari' || mode === 'ios-other',
    async install() {
      if (!deferred) return false;
      await deferred.prompt();
      const { outcome } = await deferred.userChoice;
      deferred = null;
      emit();
      return outcome === 'accepted';
    },
  };
}
