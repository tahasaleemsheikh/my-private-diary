import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LIMITS } from '../../shared/api.ts';
import { b64, call, createTestServer, item, json, register, type TestServer } from './helpers.ts';

let s: TestServer;
beforeAll(async () => {
  s = await createTestServer();
});
afterAll(async () => {
  await s.close();
});

const DAY = 86_400_000;

async function push(token: string, items: unknown[]) {
  return call(s, 'POST', '/sync/push', { token, body: { items } });
}
async function pull(token: string, since = 0, limit?: number) {
  return json(await call(s, 'GET', `/sync/pull?since=${since}${limit ? `&limit=${limit}` : ''}`, { token }));
}
async function storageUsed(token: string): Promise<number> {
  return (await json(await call(s, 'GET', '/auth/me', { token }))).user.storageUsed;
}

describe('push and pull', () => {
  it('round-trips encrypted items exactly as sent', async () => {
    const r = await register(s);
    const a = item('entry-1', 1000, 1);
    const res = await push(r.token, [a, { id: 'gone', updatedAt: 500, tomb: true }]);
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.accepted).toEqual(['entry-1', 'gone']);
    expect(body.conflicts).toEqual([]);
    expect(body.cursor).toBeGreaterThan(0);

    const p = await pull(r.token);
    expect(p.more).toBe(false);
    expect(p.items).toHaveLength(2);
    expect(p.items[0]).toEqual({ ...a, seq: expect.any(Number) });
    expect(p.items[1]).toEqual({ id: 'gone', updatedAt: 500, tomb: true, seq: expect.any(Number) });
    expect(p.cursor).toBe(p.items[1].seq);

    const again = await pull(r.token, p.cursor);
    expect(again).toEqual({ items: [], cursor: p.cursor, more: false });
  });

  it('keeps users apart', async () => {
    const a = await register(s);
    const b = await register(s);
    await push(a.token, [item('shared-id', 1)]);
    const p = await pull(b.token);
    expect(p.items).toEqual([]);
    await push(b.token, [item('shared-id', 5, 9)]);
    const pa = await pull(a.token);
    expect(pa.items[0].ct).toBe(item('shared-id', 1).ct);
  });

  it('pages with the cursor', async () => {
    const r = await register(s);
    await push(r.token, [1, 2, 3, 4, 5].map((n) => item('p' + n, n)));
    const page1 = await pull(r.token, 0, 2);
    expect(page1.items.map((x: { id: string }) => x.id)).toEqual(['p1', 'p2']);
    expect(page1.more).toBe(true);
    const page2 = await pull(r.token, page1.cursor, 2);
    expect(page2.items.map((x: { id: string }) => x.id)).toEqual(['p3', 'p4']);
    const page3 = await pull(r.token, page2.cursor, 2);
    expect(page3.items.map((x: { id: string }) => x.id)).toEqual(['p5']);
    expect(page3.more).toBe(false);
  });

  it('newest change wins; older or different same-time changes come back as conflicts', async () => {
    const r = await register(s);
    await push(r.token, [item('n1', 100, 1)]);
    const newer = await json(await push(r.token, [item('n1', 200, 2)]));
    expect(newer.accepted).toEqual(['n1']);

    const older = await json(await push(r.token, [item('n1', 150, 3)]));
    expect(older.accepted).toEqual([]);
    expect(older.conflicts).toEqual([{ ...item('n1', 200, 2), seq: expect.any(Number) }]);

    const sameTimeDifferent = await json(await push(r.token, [item('n1', 200, 4)]));
    expect(sameTimeDifferent.conflicts).toHaveLength(1);

    const resend = await json(await push(r.token, [item('n1', 200, 2)]));
    expect(resend.accepted).toEqual(['n1']);
    expect(resend.conflicts).toEqual([]);
  });

  it('an updated item moves to the end of the change feed', async () => {
    const r = await register(s);
    await push(r.token, [item('x', 1), item('y', 1)]);
    const first = await pull(r.token);
    await push(r.token, [item('x', 2, 5)]);
    const next = await pull(r.token, first.cursor);
    expect(next.items.map((i: { id: string }) => i.id)).toEqual(['x']);
  });

  it('tombstones drop the content and free the storage', async () => {
    const r = await register(s);
    await push(r.token, [item('t1', 1, 1, 300)]);
    const used = await storageUsed(r.token);
    expect(used).toBe(b64(300, 1).length);
    await push(r.token, [{ id: 't1', updatedAt: 2, tomb: true }]);
    expect(await storageUsed(r.token)).toBe(0);
    const p = await pull(r.token);
    expect(p.items).toEqual([{ id: 't1', updatedAt: 2, tomb: true, seq: expect.any(Number) }]);
    const [row] = await s.db.query<{ iv: string | null; ct: string | null }>(
      'SELECT iv, ct FROM items WHERE user_id = $1 AND id = $2',
      [r.user.id, 't1'],
    );
    expect(row).toEqual({ iv: null, ct: null });
  });

  it('validates items', async () => {
    const r = await register(s);
    expect((await push(r.token, [{ id: 'a', updatedAt: 1 }])).status).toBe(400);
    expect((await push(r.token, [{ id: 'a', updatedAt: 1, iv: b64(8, 1), ct: b64(40, 1) }])).status).toBe(400);
    expect((await push(r.token, [{ id: '', updatedAt: 1, tomb: true }])).status).toBe(400);
    expect((await push(r.token, [{ id: 'a', updatedAt: -1, tomb: true }])).status).toBe(400);
    const huge = { id: 'big', updatedAt: 1, iv: b64(12, 1), ct: 'A'.repeat(LIMITS.itemBytes + 4) };
    expect((await push(r.token, [huge])).status).toBe(400);
    const tooMany = Array.from({ length: LIMITS.pushItems + 1 }, (_, i) => ({ id: 'm' + i, updatedAt: 1, tomb: true }));
    expect((await push(r.token, tooMany)).status).toBe(400);
    expect((await call(s, 'POST', '/sync/push', { token: r.token, body: { nope: true } })).status).toBe(400);
  });

  it('needs a session', async () => {
    expect((await call(s, 'GET', '/sync/pull')).status).toBe(401);
    expect((await call(s, 'POST', '/sync/push', { body: { items: [] } })).status).toBe(401);
  });

  it('is rejected when the storage is full', async () => {
    const r = await register(s);
    await s.db.query('UPDATE users SET storage_used = $1 WHERE id = $2', [LIMITS.trialStorage - 10, r.user.id]);
    const res = await push(r.token, [item('full', 1)]);
    expect(res.status).toBe(413);
    expect((await json(res)).code).toBe('too_large');
    expect((await pull(r.token)).items).toEqual([]);
  });
});

describe('when the trial ends', () => {
  it('push needs Premium (402) but the data can still be downloaded', async () => {
    const start = s.clock.now();
    const r = await register(s);
    await push(r.token, [item('kept', 1)]);
    s.clock.advance(15 * DAY);
    try {
      const me = (await json(await call(s, 'GET', '/auth/me', { token: r.token }))).user;
      expect(me).toMatchObject({ plan: 'free', syncEnabled: false, storageLimit: 0 });
      const res = await push(r.token, [item('new', 2)]);
      expect(res.status).toBe(402);
      expect((await json(res)).code).toBe('payment_required');
      const p = await pull(r.token);
      expect(p.items.map((i: { id: string }) => i.id)).toEqual(['kept']);
    } finally {
      s.clock.set(start);
    }
  });
});
