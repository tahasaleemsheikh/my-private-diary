import { describe, expect, it } from 'vitest';
import { APK_URL, installMode, isAndroid, isIOS, isIOSSafari, isStandalone, offerApk, type NavLike } from '../../src/lib/install';

const UA = {
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  iphoneInstagram:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0',
  ipadOS:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  android:
    'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  windows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
};

const nav = (userAgent: string, extra: Partial<NavLike> = {}): NavLike => ({ userAgent, platform: '', maxTouchPoints: 0, ...extra });

describe('device detection', () => {
  it('recognises iPhone and iPad (including iPadOS that looks like a Mac)', () => {
    expect(isIOS(nav(UA.iphoneSafari))).toBe(true);
    expect(isIOS(nav(UA.iphoneChrome))).toBe(true);
    expect(isIOS(nav(UA.ipadOS, { platform: 'MacIntel', maxTouchPoints: 5 }))).toBe(true);
    expect(isIOS(nav(UA.ipadOS, { platform: 'MacIntel', maxTouchPoints: 0 }))).toBe(false); // a real Mac
    expect(isIOS(nav(UA.android))).toBe(false);
    expect(isIOS(nav(UA.windows))).toBe(false);
    expect(isIOS(null)).toBe(false);
  });

  it('tells Safari apart from other iOS browsers and in-app browsers', () => {
    expect(isIOSSafari(nav(UA.iphoneSafari))).toBe(true);
    expect(isIOSSafari(nav(UA.ipadOS, { platform: 'MacIntel', maxTouchPoints: 5 }))).toBe(true);
    expect(isIOSSafari(nav(UA.iphoneChrome))).toBe(false);
    expect(isIOSSafari(nav(UA.iphoneInstagram))).toBe(false);
    expect(isIOSSafari(nav(UA.android))).toBe(false);
  });

  it('knows when it runs as the installed app', () => {
    expect(isStandalone(nav(UA.iphoneSafari, { standalone: true }), () => false)).toBe(true);
    expect(isStandalone(nav(UA.android), (q) => q === '(display-mode: standalone)')).toBe(true);
    expect(isStandalone(nav(UA.android), () => false)).toBe(false);
    expect(isStandalone(nav(UA.windows), null)).toBe(false);
  });
});

describe('install mode', () => {
  it('picks the right help for each device', () => {
    expect(installMode({ standalone: true, canPrompt: true, nav: nav(UA.android) })).toBe('installed');
    expect(installMode({ standalone: false, canPrompt: true, nav: nav(UA.android) })).toBe('prompt');
    expect(installMode({ standalone: false, canPrompt: false, nav: nav(UA.iphoneSafari) })).toBe('ios-safari');
    expect(installMode({ standalone: false, canPrompt: false, nav: nav(UA.iphoneChrome) })).toBe('ios-other');
    expect(installMode({ standalone: false, canPrompt: false, nav: nav(UA.windows) })).toBe('manual');
  });
});

describe('Android app (APK) download', () => {
  it('is offered in an Android browser tab only', () => {
    expect(isAndroid(nav(UA.android))).toBe(true);
    expect(offerApk(nav(UA.android), false)).toBe(true);
    expect(offerApk(nav(UA.android), true)).toBe(false); // already running as the app
    expect(offerApk(nav(UA.iphoneSafari), false)).toBe(false);
    expect(offerApk(nav(UA.windows), false)).toBe(false);
    expect(offerApk(null, false)).toBe(false);
  });

  it('points at the file the site serves', () => {
    expect(APK_URL).toMatch(/download\/my-private-diary\.apk$/);
  });
});
