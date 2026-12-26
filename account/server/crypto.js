// Passwords and session tokens. Pure functions on Web Crypto, so the same
// code runs in the Worker, in Node (tests) and in scripts/reset-password.mjs.
//
// Passwords are stored as "pbkdf2-sha256$<iterations>$<salt>$<hash>" (base64).
// 100,000 iterations is the most Cloudflare Workers allow.

export const ITERATIONS = 100000;

const enc = new TextEncoder();
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

export async function hashPassword(password, { iterations = ITERATIONS, salt = crypto.getRandomValues(new Uint8Array(16)) } = {}) {
  return `pbkdf2-sha256$${iterations}$${b64(salt)}$${b64(await derive(password, salt, iterations))}`;
}

// Compares in constant time, so the time taken doesn't hint at the hash.
export async function verifyPassword(password, stored) {
  const [scheme, iter, salt, hash] = String(stored || '').split('$');
  if (scheme !== 'pbkdf2-sha256' || !salt || !hash) return false;
  const got = await derive(password, unb64(salt), Number(iter));
  const want = unb64(hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

// A session token for the cookie, and the hash of it kept in the database
// (so a leaked database can't be used to sign in).
export function newToken() {
  return b64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function hashToken(token) {
  return b64(await crypto.subtle.digest('SHA-256', enc.encode(token)));
}

// Household usernames: 3–30 letters, digits, dots, dashes or underscores,
// starting with a letter or digit. Not case-sensitive.
export function checkUsername(raw) {
  const username = String(raw || '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,29}$/.test(username)) {
    return { error: 'Usernames are 3 to 30 letters or numbers (dots, dashes and underscores are fine too).' };
  }
  return { username, key: username.toLowerCase() };
}

export function checkPassword(raw) {
  const password = String(raw || '');
  if (password.length < 8) return { error: 'Passwords need at least 8 characters.' };
  if (password.length > 200) return { error: 'That password is too long.' };
  return { password };
}

export function cleanName(raw) {
  return String(raw || '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);
}
