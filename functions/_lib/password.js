// Password hashing: PBKDF2-SHA256 via WebCrypto, per-user 16-byte salt.
// Cloudflare Workers caps PBKDF2 at 100,000 iterations, so that is the value used.
// Stored format: pbkdf2-sha256$<iterations>$<salt base64>$<hash base64>

import { base64ToBytes, bytesToBase64, randomBytes, timingSafeEqual } from './crypto.js';

export const ITERATIONS = 100_000;
const KEY_BITS = 256;
const encoder = new TextEncoder();

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, KEY_BITS);
  return new Uint8Array(bits);
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, ITERATIONS);
  return `pbkdf2-sha256$${ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(hash)}`;
}

export async function verifyPassword(password, stored) {
  const parts = typeof stored === 'string' ? stored.split('$') : [];
  if (parts.length !== 4 || parts[0] !== 'pbkdf2-sha256') return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > ITERATIONS) return false;
  let salt, expected;
  try {
    salt = base64ToBytes(parts[2]);
    expected = base64ToBytes(parts[3]);
  } catch {
    return false;
  }
  const actual = await derive(password, salt, iterations);
  return timingSafeEqual(actual, expected);
}

// A real hash of a random password, used so unknown-email logins take as long as real ones.
let dummyHash;
export async function burnPasswordCheck(password) {
  if (!dummyHash) dummyHash = await hashPassword(bytesToBase64(randomBytes(12)));
  await verifyPassword(password, dummyHash);
  return false;
}
