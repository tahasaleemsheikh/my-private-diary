import type { ErrorCode } from '../../shared/api.ts';

export type Status = 400 | 401 | 402 | 403 | 404 | 409 | 413 | 429 | 500;

/** An error that becomes the uniform JSON body { error, code }. */
export class ApiError extends Error {
  status: Status;
  code: ErrorCode;
  constructor(status: Status, code: ErrorCode, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (message = 'Invalid request') => new ApiError(400, 'bad_request', message);
export const unauthorized = (message = 'Please sign in again') => new ApiError(401, 'unauthorized', message);
export const invalidCredentials = () => new ApiError(401, 'invalid_credentials', 'Wrong email or password');
export const notFound = (message = 'Not found') => new ApiError(404, 'not_found', message);
export const paymentRequired = () =>
  new ApiError(402, 'payment_required', 'Sync needs Premium. Your data on the server is still safe and can be downloaded.');
export const tooLarge = (message = 'Too large') => new ApiError(413, 'too_large', message);
export const rateLimited = () => new ApiError(429, 'rate_limited', 'Too many attempts. Please wait a minute and try again.');
