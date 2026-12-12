import type {
  ApiErrorBody,
  BlobListRes,
  ChangePasswordReq,
  ChangeRecoveryReq,
  DeleteAccountReq,
  ErrorCode,
  LoginReq,
  MeRes,
  PlansRes,
  PreloginRes,
  PullRes,
  PushKeyRes,
  PushReq,
  PushRes,
  PushSubscribeReq,
  RecoverFinishReq,
  RecoverStartRes,
  RegisterReq,
  SessionRes,
  SessionsRes,
} from '../../../shared/api';
import type { Bytes, Sealed } from '../crypto';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type ApiErrorCode = ErrorCode | 'offline';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: ApiErrorCode,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function isApiError(e: unknown, code?: ApiErrorCode): e is ApiError {
  return e instanceof ApiError && (code === undefined || e.code === code);
}

const env = (import.meta as { env?: Record<string, string | undefined> }).env;

/** Full base URL of the sync API, e.g. https://api.example.com/api/v1. Same origin by default. */
export const DEFAULT_API_BASE: string = (env?.VITE_API_URL || '/api/v1').replace(/\/+$/, '');

const STATUS_CODES: Record<number, ErrorCode> = {
  400: 'bad_request',
  401: 'unauthorized',
  402: 'payment_required',
  403: 'forbidden',
  404: 'not_found',
  409: 'email_taken',
  413: 'too_large',
  429: 'rate_limited',
};

const FRIENDLY: Record<ApiErrorCode, string> = {
  offline: "Can't reach the sync server. Check your internet connection.",
  bad_request: 'Something in the request was not right.',
  unauthorized: 'This device was signed out. Please sign in again.',
  invalid_credentials: 'Wrong email or password.',
  email_taken: 'An account with this email already exists. Sign in instead.',
  forbidden: 'Not allowed.',
  not_found: 'Not found.',
  payment_required: 'Sync needs Premium. Your data is safe on this device.',
  too_large: 'That is too large to upload (or your storage is full).',
  rate_limited: 'Too many attempts. Please wait a minute and try again.',
  server_error: 'The sync server had a problem. Please try again later.',
};

/** A short, human message for any error thrown by the sync code. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return FRIENDLY[e.code] ?? e.message;
  if (e instanceof Error && e.name === 'WrongKeyError') return 'Wrong password.';
  return (e as Error)?.message || 'Something went wrong.';
}

export interface ApiOptions {
  base?: string;
  token?: string | null;
  fetch?: FetchLike;
}

/** Typed client for shared/api.ts. Immutable: withToken() returns a new client. */
export class SyncApi {
  readonly base: string;
  readonly token: string | null;
  private readonly fetchFn: FetchLike;

  constructor(opts: ApiOptions = {}) {
    this.base = (opts.base ?? DEFAULT_API_BASE).replace(/\/+$/, '');
    this.token = opts.token ?? null;
    this.fetchFn = opts.fetch ?? ((input, init) => fetch(input, init));
  }

  withToken(token: string | null): SyncApi {
    return new SyncApi({ base: this.base, token, fetch: this.fetchFn });
  }

  private async send(method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}): Promise<Response> {
    const h: Record<string, string> = { ...headers };
    if (this.token) h.authorization = 'Bearer ' + this.token;
    let res: Response;
    try {
      res = await this.fetchFn(this.base + path, { method, body, headers: h });
    } catch {
      throw new ApiError(FRIENDLY.offline, 'offline', 0);
    }
    if (!res.ok) {
      let code: ErrorCode = STATUS_CODES[res.status] ?? 'server_error';
      let message = '';
      try {
        const err = (await res.json()) as Partial<ApiErrorBody>;
        if (err.code) code = err.code;
        message = err.error ?? '';
      } catch {
        /* not JSON */
      }
      throw new ApiError(message || FRIENDLY[code], code, res.status);
    }
    return res;
  }

  private async json<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.send(
      method,
      path,
      body === undefined ? undefined : JSON.stringify(body),
      body === undefined ? {} : { 'content-type': 'application/json' },
    );
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  // -- auth -----------------------------------------------------------------
  prelogin(email: string) {
    return this.json<PreloginRes>('POST', '/auth/prelogin', { email });
  }
  register(req: RegisterReq) {
    return this.json<SessionRes>('POST', '/auth/register', req);
  }
  login(req: LoginReq) {
    return this.json<SessionRes>('POST', '/auth/login', req);
  }
  logout() {
    return this.json<void>('POST', '/auth/logout');
  }
  me() {
    return this.json<MeRes>('GET', '/auth/me');
  }
  changePassword(req: ChangePasswordReq) {
    return this.json<void>('POST', '/auth/password', req);
  }
  changeRecovery(req: ChangeRecoveryReq) {
    return this.json<void>('POST', '/auth/recovery', req);
  }
  recoverStart(email: string) {
    return this.json<RecoverStartRes>('POST', '/auth/recover/start', { email });
  }
  recoverFinish(req: RecoverFinishReq) {
    return this.json<SessionRes>('POST', '/auth/recover/finish', req);
  }
  deleteAccount(req: DeleteAccountReq) {
    return this.json<void>('POST', '/account/delete', req);
  }

  // -- devices --------------------------------------------------------------
  sessions() {
    return this.json<SessionsRes>('GET', '/sessions');
  }
  revokeSession(id: string) {
    return this.json<void>('DELETE', '/sessions/' + encodeURIComponent(id));
  }

  // -- sync -----------------------------------------------------------------
  pull(since: number, limit: number) {
    return this.json<PullRes>('GET', `/sync/pull?since=${since}&limit=${limit}`);
  }
  push(req: PushReq) {
    return this.json<PushRes>('POST', '/sync/push', req);
  }

  async putBlob(id: string, mime: string, data: Sealed): Promise<void> {
    const body = new Uint8Array(data.iv.length + data.ct.length);
    body.set(data.iv, 0);
    body.set(data.ct, data.iv.length);
    await this.send('PUT', '/blobs/' + encodeURIComponent(id), body, {
      'content-type': 'application/octet-stream',
      'x-blob-mime': mime,
    });
  }

  /** Returns null when the server does not have it. */
  async getBlob(id: string): Promise<{ mime: string; data: Sealed } | null> {
    let res: Response;
    try {
      res = await this.send('GET', '/blobs/' + encodeURIComponent(id));
    } catch (e) {
      if (isApiError(e, 'not_found')) return null;
      throw e;
    }
    const all = new Uint8Array(await res.arrayBuffer()) as Bytes;
    if (all.length < 13) return null;
    return {
      mime: res.headers.get('x-blob-mime') || 'application/octet-stream',
      data: { iv: all.slice(0, 12), ct: all.slice(12) },
    };
  }

  listBlobs() {
    return this.json<BlobListRes>('GET', '/blobs');
  }
  deleteBlob(id: string) {
    return this.json<void>('DELETE', '/blobs/' + encodeURIComponent(id));
  }

  // -- billing --------------------------------------------------------------
  plans() {
    return this.json<PlansRes>('GET', '/billing/plans');
  }
  redeem(code: string) {
    return this.json<MeRes>('POST', '/billing/redeem', { code });
  }

  // -- push reminders -------------------------------------------------------
  pushKey() {
    return this.json<PushKeyRes>('GET', '/push/key');
  }
  pushSubscribe(req: PushSubscribeReq) {
    return this.json<void>('POST', '/push/subscribe', req);
  }
  pushUnsubscribe(endpoint: string) {
    return this.json<void>('POST', '/push/unsubscribe', { endpoint });
  }
}
