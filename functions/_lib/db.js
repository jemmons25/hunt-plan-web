// D1 access helpers.

import { HttpError } from './http.js';

/** The D1 binding, or a 503 if the project has no DB binding configured. */
export function getDb(env) {
  if (!env || !env.DB) {
    throw new HttpError(503, 'Accounts are temporarily unavailable (database not configured)', { code: 'db_unconfigured' });
  }
  return env.DB;
}

export function now() {
  return Date.now();
}

export function iso(ms) {
  return ms == null ? null : new Date(Number(ms)).toISOString();
}

export function parseJsonColumn(text, fallback) {
  if (text == null) return fallback;
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}
