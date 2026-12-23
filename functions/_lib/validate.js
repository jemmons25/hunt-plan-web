// Input validation. Each helper returns the cleaned value or throws HttpError(400).

import { HttpError } from './http.js';
import { STATE_SLUGS } from './states.js';

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

function bad(field, message) {
  return new HttpError(400, message, { field });
}

export function email(value, field = 'email') {
  if (typeof value !== 'string') throw bad(field, 'Enter your email address');
  const v = value.trim().toLowerCase();
  if (v.length > 254 || !EMAIL_RE.test(v)) throw bad(field, 'Enter a valid email address');
  return v;
}

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 256;

export function password(value, field = 'password') {
  if (typeof value !== 'string' || value.length < PASSWORD_MIN) {
    throw bad(field, `Password must be at least ${PASSWORD_MIN} characters`);
  }
  if (value.length > PASSWORD_MAX) throw bad(field, `Password must be at most ${PASSWORD_MAX} characters`);
  return value;
}

/** Trimmed string. `required: false` returns null for empty/missing. `multiline` allows newlines/tabs. */
export function string(value, field, { min = 1, max = 200, required = true, multiline = false } = {}) {
  if (value == null || (typeof value === 'string' && value.trim() === '')) {
    if (required) throw bad(field, `${field} is required`);
    return null;
  }
  if (typeof value !== 'string') throw bad(field, `${field} must be text`);
  const v = value.trim();
  if (v.length < min) throw bad(field, `${field} must be at least ${min} characters`);
  if (v.length > max) throw bad(field, `${field} must be at most ${max} characters`);
  if (CONTROL_RE.test(v) || (!multiline && /[\r\n\t]/.test(v))) throw bad(field, `${field} contains invalid characters`);
  return v;
}

export function integer(value, field, { min = -Infinity, max = Infinity, required = true } = {}) {
  if (value == null || value === '') {
    if (required) throw bad(field, `${field} is required`);
    return null;
  }
  const n = typeof value === 'string' && /^-?\d+$/.test(value.trim()) ? Number(value) : value;
  if (!Number.isInteger(n) || n < min || n > max) throw bad(field, `${field} must be a whole number between ${min} and ${max}`);
  return n;
}

export function number(value, field, { min = -Infinity, max = Infinity, required = false } = {}) {
  if (value == null || value === '') {
    if (required) throw bad(field, `${field} is required`);
    return null;
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw bad(field, `${field} must be a number between ${min} and ${max}`);
  }
  return value;
}

export function oneOf(value, field, allowed, { required = true } = {}) {
  if (value == null || value === '') {
    if (required) throw bad(field, `${field} is required`);
    return null;
  }
  if (!allowed.includes(value)) throw bad(field, `${field} must be one of: ${allowed.join(', ')}`);
  return value;
}

export function stateSlug(value, field = 'state', { required = true } = {}) {
  return oneOf(value, field, STATE_SLUGS, { required });
}

export function httpUrl(value, field, { required = false, max = 1000 } = {}) {
  const v = string(value, field, { required, max });
  if (v == null) return null;
  let u;
  try {
    u = new URL(v);
  } catch {
    throw bad(field, `${field} must be a full http(s) link`);
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw bad(field, `${field} must be a full http(s) link`);
  return u.toString();
}

export function stringArray(value, field, { maxItems = 50, maxLength = 60, allowed } = {}) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > maxItems) throw bad(field, `${field} must be a list of at most ${maxItems} items`);
  const out = [];
  for (const item of value) {
    const v = string(item, field, { max: maxLength });
    if (allowed && !allowed.includes(v)) throw bad(field, `${field} contains an unknown value: ${v}`);
    if (!out.includes(v)) out.push(v);
  }
  return out;
}

export function plainObject(value, field) {
  if (value == null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw bad(field, `${field} must be an object`);
  return value;
}

/** Hunt ids look like `<state>-<year>-<huntCode>`; accept a conservative character set. */
export function huntId(value, field = 'huntId') {
  const v = string(value, field, { max: 120 });
  if (!/^[A-Za-z0-9][A-Za-z0-9._:\- ]*$/.test(v)) throw bad(field, `${field} contains invalid characters`);
  return v;
}
