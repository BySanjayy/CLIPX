'use client';

import type { ErrorEnvelope, SuccessEnvelope } from '@clipx/contracts';

/** Error thrown for non-2xx API responses, carrying the MS §30 error envelope. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
    /** Full error.details from the API (e.g. reason, currentVersion, retryAfterSeconds). */
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

function readCookie(name: string): string | undefined {
  return document.cookie
    .split('; ')
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

async function csrfToken(): Promise<string> {
  const existing = readCookie('clipx_csrf');
  if (existing) return decodeURIComponent(existing);
  const res = await fetch('/api/v1/auth/csrf', { credentials: 'same-origin' });
  const body = (await res.json()) as SuccessEnvelope<{ csrfToken: string }>;
  // If a parallel response minted the cookie last, the cookie is what the API compares.
  const minted = readCookie('clipx_csrf');
  return minted ? decodeURIComponent(minted) : body.data.csrfToken;
}

let refreshing: Promise<boolean> | null = null;
function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const res = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-CSRF-Token': await csrfToken() },
      });
      return res.ok;
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  /** Skip the automatic refresh-and-retry on 401 (used by auth forms). */
  noRefresh?: boolean;
}

/**
 * Same-origin API client. Sends the CSRF header on mutations, and on a 401
 * tries one silent refresh-token rotation before giving up.
 */
export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  return (await apiWithMeta<T>(path, opts)).data;
}

export interface ApiResult<T> {
  data: T;
  meta: SuccessEnvelope<T>['meta'] | null;
}

/** Same as api() but also returns the envelope meta (e.g. meta.pagination.nextCursor). */
export async function apiWithMeta<T>(
  path: string,
  opts: RequestOptions = {},
): Promise<ApiResult<T>> {
  const method = opts.method ?? 'GET';
  const doFetch = async () =>
    fetch(`/api/v1${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(method !== 'GET' ? { 'X-CSRF-Token': await csrfToken() } : {}),
        ...opts.headers,
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });

  let res = await doFetch();
  if (res.status === 401 && !opts.noRefresh && (await refreshSession())) res = await doFetch();
  if (res.status === 204) return { data: undefined as T, meta: null };
  const body = (await res.json().catch(() => null)) as SuccessEnvelope<T> | ErrorEnvelope | null;
  if (!res.ok || !body || body.success === false) {
    const err = body && body.success === false ? body.error : null;
    throw new ApiError(
      res.status,
      err?.code ?? 'INTERNAL_ERROR',
      err?.message ?? 'Something went wrong. Please try again.',
      (err?.details?.fields as Record<string, string> | undefined) ?? {},
      err?.details ?? {},
    );
  }
  return { data: body.data, meta: body.meta };
}

/** New idempotency key per user action (MS §39). */
export const idempotencyKey = () => crypto.randomUUID();
