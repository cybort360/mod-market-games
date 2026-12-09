// Structured, client-safe errors. Every API failure is serialized from an AppError;
// anything else is treated as an internal fault and never leaks its message.
export const ERROR_STATUS = {
  VALIDATION_FAILED: 400,
  INVALID_JSON: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  UPSTREAM_UNAVAILABLE: 502,
  UPSTREAM_INVALID: 502,
  PROVIDER_REJECTED: 502,
  PLAN_RESTRICTED: 502,
  DATA_UNAVAILABLE: 422,
  LIVE_DATA_NOT_CONFIGURED: 502,
  SERVICE_UNAVAILABLE: 503,
  BUDGET_EXHAUSTED: 503,
  STORAGE_LIMIT: 507,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export interface ErrorDetail {
  path: string;
  message: string;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details: readonly ErrorDetail[] | undefined;
  readonly retryAfterSeconds: number | undefined;

  constructor(code: ErrorCode, message: string, options: { details?: readonly ErrorDetail[]; retryAfterSeconds?: number; cause?: unknown } = {}) {
    super(message, { cause: options.cause });
    this.name = 'AppError';
    this.code = code;
    this.status = ERROR_STATUS[code];
    this.details = options.details;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export const isAppError = (e: unknown): e is AppError => e instanceof AppError;

/** Wire format. `error` stays a human-readable string for v0.2 client compatibility. */
export interface ErrorBody {
  error: string;
  code: ErrorCode;
  details?: readonly ErrorDetail[];
  requestId?: string;
}

export function toErrorBody(e: unknown, requestId?: string): { status: number; body: ErrorBody } {
  const err = isAppError(e) ? e : new AppError('INTERNAL', 'Internal server error');
  const body: ErrorBody = { error: err.message, code: err.code };
  if (err.details?.length) body.details = err.details;
  if (requestId) body.requestId = requestId;
  return { status: err.status, body };
}
