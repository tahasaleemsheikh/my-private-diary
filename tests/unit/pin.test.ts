import { describe, expect, it } from 'vitest';
import {
  MAX_PIN_TRIES,
  PinError,
  disablePin,
  enablePin,
  getPinStatus,
  pinProblem,
  renewPin,
  setPinPeriod,
  unlockWithPin,
} from '../../src/lib/pin';
import { Vault, openDiaryDB } from '../../src/lib/vault';

const OPTS = { iterations: 1000, recoveryIterations: 1000 };
const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 11, 1);

async function diaryWithPin(pin = '2580') {
  const db = await openDiaryDB('pin-' + Math.random().toString(36).slice(2));
  const { vault } = await Vault.create(db, 'a long password', OPTS);
  await vault.put({ id: 'n1', kind: 'note', createdAt: 1, updatedAt: 1, title: 't', body: 'secret', pinned: false, color: 'default', checklist: null });
  await enablePin(vault, pin, { iterations: 1000, now: T0 });
  return { db, vault };
}

async function pinErr(p: Promise<unknown>): Promise<PinError> {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  );
  expect(e).toBeInstanceOf(PinError);
  return e as PinError;
}

describe('pinProblem', () => {
  it('accepts ordinary PINs and refuses easy guesses', () => {
    for (const ok of ['2580', '7391', '0429', '8064']) expect(pinProblem(ok)).toBeNull();
    for (const bad of ['123', '12345', 'abcd', '1111', '1234', '4321', '6789', '1212', '1998', '2024']) {
      expect(pinProblem(bad)).not.toBeNull();
    }
  });
});

describe('PIN unlock', () => {
  it('opens the diary with the right PIN', async () => {
    const { db } = await diaryWithPin();
    const v = await unlockWithPin(db, '2580', T0 + DAY);
    const { records } = await v.loadAll();
    expect(records.find((r) => r.id === 'n1')).toMatchObject({ body: 'secret' });
  });

  it('counts wrong PINs and removes the PIN after the last try', async () => {
    const { db } = await diaryWithPin();
    for (let i = 1; i < MAX_PIN_TRIES; i++) {
      const e = await pinErr(unlockWithPin(db, '0000', T0));
      expect(e.code).toBe('wrong');
      expect(e.triesLeft).toBe(MAX_PIN_TRIES - i);
    }
    const last = await pinErr(unlockWithPin(db, '0000', T0));
    expect(last.code).toBe('locked');
    expect((await getPinStatus(db, T0)).enabled).toBe(false);
    // Even the right PIN no longer works; the password still does.
    expect((await pinErr(unlockWithPin(db, '2580', T0))).code).toBe('missing');
    await expect(Vault.unlock(db, 'a long password')).resolves.toBeInstanceOf(Vault);
  });

  it('a right PIN resets the wrong-try count', async () => {
    const { db } = await diaryWithPin();
    await pinErr(unlockWithPin(db, '0000', T0));
    await pinErr(unlockWithPin(db, '0000', T0));
    await unlockWithPin(db, '2580', T0);
    expect((await getPinStatus(db, T0)).triesLeft).toBe(MAX_PIN_TRIES);
  });

  it('expires after its period until the password renews it', async () => {
    const { db } = await diaryWithPin();
    const later = T0 + 8 * DAY;
    expect((await getPinStatus(db, later)).expired).toBe(true);
    expect((await pinErr(unlockWithPin(db, '2580', later))).code).toBe('expired');
    await renewPin(db, later);
    await expect(unlockWithPin(db, '2580', later + DAY)).resolves.toBeInstanceOf(Vault);
  });

  it('the period can be changed', async () => {
    const { db } = await diaryWithPin();
    await setPinPeriod(db, 1, T0);
    expect((await getPinStatus(db, T0 + 2 * DAY)).expired).toBe(true);
    await setPinPeriod(db, 30, T0);
    expect((await getPinStatus(db, T0 + 20 * DAY)).expired).toBe(false);
  });

  it('the stored slot does not contain the PIN or the data key in the clear', async () => {
    const { db, vault } = await diaryWithPin();
    const all = JSON.stringify(await db.getAll('meta'));
    expect(all).not.toContain('2580');
    const raw = await vault.exportRawKey();
    expect(all).not.toContain(Buffer.from(raw).toString('base64'));
  });

  it('turning it off removes it', async () => {
    const { db } = await diaryWithPin();
    await disablePin(db);
    expect((await getPinStatus(db)).enabled).toBe(false);
    expect((await pinErr(unlockWithPin(db, '2580'))).code).toBe('missing');
  });

  it('refuses an easy PIN when setting it', async () => {
    const db = await openDiaryDB('pin-' + Math.random().toString(36).slice(2));
    const { vault } = await Vault.create(db, 'a long password', OPTS);
    await expect(enablePin(vault, '1234', { iterations: 1000 })).rejects.toBeInstanceOf(PinError);
  });
});
