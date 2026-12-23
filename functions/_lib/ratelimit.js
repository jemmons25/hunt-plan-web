// Simple D1-backed fixed-window rate limiting. Keys are hashed so raw IP
// addresses and emails are never stored. Fails open if D1 is unavailable for
// the counter write (the request itself will fail later if D1 is down).

import { hmacSha256Hex } from './crypto.js';
import { getDb, now } from './db.js';
import { HttpError, clientIp } from './http.js';

export const LIMITS = {
  signup: { limit: 10, windowSec: 3600 },
  'login-ip': { limit: 30, windowSec: 900 },
  'login-email': { limit: 10, windowSec: 900 },
  'reset-request-ip': { limit: 10, windowSec: 3600 },
  'reset-request-email': { limit: 3, windowSec: 3600 },
  reset: { limit: 10, windowSec: 3600 },
  'report-data': { limit: 10, windowSec: 3600 },
};

async function hashKey(env, value) {
  return (await hmacSha256Hex(env.SESSION_SECRET || 'huntplan-rate-limit', value)).slice(0, 32);
}

/**
 * Count one hit for `bucket` and throw 429 when over the limit.
 * `subject` defaults to the client IP.
 */
export async function rateLimit(context, bucket, subject) {
  const { limit, windowSec } = LIMITS[bucket];
  const db = getDb(context.env);
  const windowMs = windowSec * 1000;
  const t = now();
  const windowStart = Math.floor(t / windowMs) * windowMs;
  const key = `${bucket}:${await hashKey(context.env, subject ?? clientIp(context.request))}`;
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
       ON CONFLICT (key, window_start) DO UPDATE SET count = count + 1
       RETURNING count`,
    )
    .bind(key, windowStart)
    .first();

  // Occasionally prune old windows.
  if (Math.random() < 0.02) {
    const prune = db.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(t - 2 * 24 * 3600 * 1000).run();
    if (typeof context.waitUntil === 'function') context.waitUntil(prune.catch(() => {}));
    else await prune.catch(() => {});
  }

  if (row && row.count > limit) {
    const retryAfter = Math.max(1, Math.ceil((windowStart + windowMs - t) / 1000));
    throw new HttpError(429, 'Too many attempts. Please wait and try again.', {
      code: 'rate_limited',
      headers: { 'retry-after': String(retryAfter) },
    });
  }
}
