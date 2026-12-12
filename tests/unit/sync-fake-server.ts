/**
 * A small in-memory server that follows shared/api.ts, for testing the app's sync code
 * without the real server. Plug it in with `new SyncApi({ base: FAKE_BASE, fetch: server.fetch })`.
 */
import type { ErrorCode, KeyBundle, SessionRes, SyncItem, SyncItemOut, UserInfo } from '../../shared/api';
import { SyncApi, type FetchLike } from '../../src/lib/sync/api';

export const FAKE_BASE = 'http://fake.test/api/v1';

interface FakeUser {
  id: string;
  email: string;
  authKey: string;
  keyBundle: KeyBundle;
  recovery: KeyBundle;
  recoveryAuth: string;
  syncEnabled: boolean;
  createdAt: number;
  items: Map<string, SyncItemOut>;
  blobs: Map<string, { mime: string; bytes: Uint8Array<ArrayBuffer> }>;
}

interface FakeSession {
  id: string;
  userId: string;
  deviceName: string;
  createdAt: number;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const empty = () => new Response(null, { status: 204 });
const fail = (status: number, code: ErrorCode, error = code) => json(status, { error, code });

export class FakeServer {
  users = new Map<string, FakeUser>();
  sessions = new Map<string, FakeSession>();
  private seq = 0;
  private n = 0;
  /** Every request made, e.g. "POST /sync/push" */
  log: string[] = [];
  /** When true, every request fails as if the network were down. */
  offline = false;

  readonly fetch: FetchLike = (input, init) => this.handle(input, init);

  api(): SyncApi {
    return new SyncApi({ base: FAKE_BASE, fetch: this.fetch });
  }

  user(email: string): FakeUser {
    const u = this.users.get(email);
    if (!u) throw new Error('no such user ' + email);
    return u;
  }

  private info(u: FakeUser): UserInfo {
    let used = 0;
    for (const b of u.blobs.values()) used += b.bytes.length;
    return {
      id: u.id,
      email: u.email,
      createdAt: u.createdAt,
      plan: u.syncEnabled ? 'trial' : 'free',
      trialEndsAt: u.syncEnabled ? Date.now() + 14 * 86_400_000 : null,
      premiumUntil: null,
      syncEnabled: u.syncEnabled,
      storageUsed: used,
      storageLimit: 1024 * 1024 * 1024,
    };
  }

  private newSession(u: FakeUser, deviceName: string): SessionRes {
    const token = 'tok-' + ++this.n;
    this.sessions.set(token, { id: 'ses-' + this.n, userId: u.id, deviceName, createdAt: Date.now() });
    return { token, user: this.info(u), keyBundle: u.keyBundle, recovery: u.recovery };
  }

  private byId(id: string): FakeUser | undefined {
    for (const u of this.users.values()) if (u.id === id) return u;
    return undefined;
  }

  private async handle(input: string, init: RequestInit = {}): Promise<Response> {
    if (this.offline) throw new TypeError('Failed to fetch');
    const url = new URL(input);
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const method = (init.method ?? 'GET').toUpperCase();
    this.log.push(`${method} ${path}`);
    const headers = (init.headers ?? {}) as Record<string, string>;
    const token = headers.authorization?.replace(/^Bearer /, '');
    const ses = token ? this.sessions.get(token) : undefined;
    const me = ses ? this.byId(ses.userId) : undefined;
    const body = () => JSON.parse(String(init.body ?? '{}'));

    // ---- public
    if (method === 'POST' && path === '/auth/prelogin') {
      const u = this.users.get(body().email);
      return json(200, u ? { salt: u.keyBundle.salt, iterations: u.keyBundle.iterations } : { salt: btoa(String(body().email).padEnd(16, '#').slice(0, 16)), iterations: 1000 });
    }
    if (method === 'POST' && path === '/auth/register') {
      const b = body();
      if (this.users.has(b.email)) return fail(409, 'email_taken');
      const { authKey: recoveryAuth, ...recovery } = b.recovery;
      const u: FakeUser = {
        id: 'usr-' + ++this.n,
        email: b.email,
        authKey: b.authKey,
        keyBundle: b.keyBundle,
        recovery,
        recoveryAuth,
        syncEnabled: true,
        createdAt: Date.now(),
        items: new Map(),
        blobs: new Map(),
      };
      this.users.set(u.email, u);
      return json(201, this.newSession(u, b.deviceName));
    }
    if (method === 'POST' && path === '/auth/login') {
      const b = body();
      const u = this.users.get(b.email);
      if (!u || u.authKey !== b.authKey) return fail(401, 'invalid_credentials');
      return json(200, this.newSession(u, b.deviceName));
    }
    if (method === 'POST' && path === '/auth/recover/start') {
      const u = this.users.get(body().email);
      return json(200, { recovery: u ? u.recovery : { salt: 'AAAAAAAAAAAAAAAAAAAAAA==', iterations: 1000, iv: 'AAAAAAAAAAAAAAAA', ct: 'AAAA' } });
    }
    if (method === 'POST' && path === '/auth/recover/finish') {
      const b = body();
      const u = this.users.get(b.email);
      if (!u || u.recoveryAuth !== b.recoveryAuthKey) return fail(401, 'invalid_credentials');
      u.authKey = b.newAuthKey;
      u.keyBundle = b.keyBundle;
      for (const [t, s] of this.sessions) if (s.userId === u.id) this.sessions.delete(t);
      return json(200, this.newSession(u, b.deviceName));
    }
    if (method === 'GET' && path === '/billing/plans') {
      return json(200, { plans: [{ id: 'monthly', name: 'Monthly', price: '$2.99 / month', days: 31 }], checkoutUrl: null, trialDays: 14 });
    }

    // ---- signed in
    if (!me || !token) return fail(401, 'unauthorized');

    if (method === 'POST' && path === '/auth/logout') {
      this.sessions.delete(token);
      return empty();
    }
    if (method === 'GET' && path === '/auth/me') return json(200, { user: this.info(me) });
    if (method === 'POST' && path === '/auth/password') {
      const b = body();
      if (b.authKey !== me.authKey) return fail(401, 'invalid_credentials');
      me.authKey = b.newAuthKey;
      me.keyBundle = b.keyBundle;
      return empty();
    }
    if (method === 'POST' && path === '/auth/recovery') {
      const b = body();
      if (b.authKey !== me.authKey) return fail(401, 'invalid_credentials');
      const { authKey: recoveryAuth, ...recovery } = b.recovery;
      me.recovery = recovery;
      me.recoveryAuth = recoveryAuth;
      return empty();
    }
    if (method === 'POST' && path === '/account/delete') {
      if (body().authKey !== me.authKey) return fail(401, 'invalid_credentials');
      this.users.delete(me.email);
      for (const [t, s] of this.sessions) if (s.userId === me.id) this.sessions.delete(t);
      return empty();
    }
    if (method === 'GET' && path === '/sessions') {
      return json(200, {
        sessions: [...this.sessions.entries()]
          .filter(([, s]) => s.userId === me.id)
          .map(([t, s]) => ({ id: s.id, deviceName: s.deviceName, createdAt: s.createdAt, lastUsedAt: Date.now(), current: t === token })),
      });
    }
    const sesMatch = path.match(/^\/sessions\/(.+)$/);
    if (method === 'DELETE' && sesMatch) {
      for (const [t, s] of this.sessions) if (s.id === decodeURIComponent(sesMatch[1]) && s.userId === me.id) this.sessions.delete(t);
      return empty();
    }
    if (method === 'GET' && path === '/sync/pull') {
      const since = Number(url.searchParams.get('since') ?? 0);
      const limit = Number(url.searchParams.get('limit') ?? 500);
      const all = [...me.items.values()].filter((i) => i.seq > since).sort((a, b) => a.seq - b.seq);
      const items = all.slice(0, limit);
      return json(200, { items, cursor: items.length ? items[items.length - 1].seq : since, more: all.length > limit });
    }
    if (method === 'POST' && path === '/sync/push') {
      if (!me.syncEnabled) return fail(402, 'payment_required');
      const accepted: string[] = [];
      const conflicts: SyncItemOut[] = [];
      for (const it of body().items as SyncItem[]) {
        const cur = me.items.get(it.id);
        const same = cur && cur.updatedAt === it.updatedAt && !!cur.tomb === !!it.tomb && cur.ct === it.ct;
        if (!cur || it.updatedAt > cur.updatedAt || same) {
          if (!same) me.items.set(it.id, { ...it, seq: ++this.seq });
          accepted.push(it.id);
        } else {
          conflicts.push(cur);
        }
      }
      return json(200, { accepted, conflicts, cursor: this.seq });
    }
    if (method === 'GET' && path === '/blobs') return json(200, { ids: [...me.blobs.keys()] });
    const blobMatch = path.match(/^\/blobs\/(.+)$/);
    if (blobMatch) {
      const id = decodeURIComponent(blobMatch[1]);
      if (method === 'PUT') {
        if (!me.syncEnabled) return fail(402, 'payment_required');
        me.blobs.set(id, { mime: headers['x-blob-mime'] ?? 'application/octet-stream', bytes: new Uint8Array(init.body as Uint8Array) });
        return empty();
      }
      if (method === 'GET') {
        const b = me.blobs.get(id);
        if (!b) return fail(404, 'not_found');
        return new Response(b.bytes, { status: 200, headers: { 'x-blob-mime': b.mime } });
      }
      if (method === 'DELETE') {
        me.blobs.delete(id);
        return empty();
      }
    }
    if (method === 'POST' && path === '/billing/redeem') {
      if (body().code !== 'GOOD-CODE') return fail(404, 'not_found');
      me.syncEnabled = true;
      return json(200, { user: this.info(me) });
    }
    return fail(404, 'not_found');
  }
}
