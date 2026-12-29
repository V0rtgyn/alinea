import crypto from 'node:crypto';

const COOKIE_NAME = 'alinea_session';
const SESSION_SECRET = String(process.env.SESSION_SECRET || '');
if (SESSION_SECRET.length < 32) {
  throw new Error('SESSION_SECRET wajib diisi minimal 32 karakter. Server dihentikan demi keamanan sesi.');
}
const KEY = crypto.createHash('sha256').update(SESSION_SECRET).digest();

// --- Session versioning / server-side revocation ---
const SESSION_VERSION_ENV = process.env.SESSION_VERSION;
let SESSION_VERSION = SESSION_VERSION_ENV || '1';
if (!SESSION_VERSION_ENV) {
  console.warn('[session] SESSION_VERSION tidak diatur di environment; menggunakan default "1". ' +
    'Atur SESSION_VERSION (mis. "1") agar rotasi dan cabut semua sesi dapat bekerja.');
}

// Revoked token list (in-memory; dapat diganti dengan Redis di masa depan).
const REVOKED_TOKENS = new Set();

function b64url(buf) {
  return Buffer.from(buf).toString('base64url');
}

/** Enkripsi payload sesi dengan AES-256-GCM. Menambahkan `v` (version) dan `jti` (token id). */
export function seal(payload, ttlSeconds = 60 * 60 * 12) {
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ ...payload, iat: now, exp: now + ttlSeconds, v: SESSION_VERSION, jti: crypto.randomUUID() }), 'utf8');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const enc = Buffer.concat([cipher.update(body), cipher.final()]);
  const tag = cipher.getAuthTag();
  return b64url(Buffer.concat([iv, enc, tag]));
}

/** Buka payload sesi. Mengembalikan null bila tidak valid/kedaluwarsa/versi lama/dicabut. */
export function open(token) {
  try {
    const raw = Buffer.from(String(token), 'base64url');
    if (raw.length < 29) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(raw.length - 16);
    const enc = raw.subarray(12, raw.length - 16);
    const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, iv);
    decipher.setAuthTag(tag);
    const dec = Buffer.concat([decipher.update(enc), decipher.final()]);
    const data = JSON.parse(dec.toString('utf8'));
    if (!data || typeof data.exp !== 'number' || data.exp < Math.floor(Date.now() / 1000)) return null;
    if (data.v !== SESSION_VERSION) return null;
    if (data.jti && isTokenRevoked(data.jti)) return null;
    return data;
  } catch {
    return null;
  }
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    if (!k) continue;
    out[k] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

export function sessionCookie(token, maxAge = 60 * 60 * 12, secure = true) {
  const bits = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  if (secure) bits.push('Secure');
  return bits.join('; ');
}

export function clearCookie(secure = true) {
  const bits = [`${COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (secure) bits.push('Secure');
  return bits.join('; ');
}

export function readSession(req) {
  const cookies = parseCookies(req.headers.get('cookie'));
  const token = cookies[COOKIE_NAME];
  if (!token) return null;
  return open(token);
}

/** Ganti versi sesi. Semua sesi yang dibentuk dengan versi lama otomatis invalid saat dibuka. */
export function rotateSessionVersion(newVersion) {
  SESSION_VERSION = String(newVersion);
}

/** Tandai satu token (jti) sebagai dicabut. */
export function revokeToken(tokenId) {
  REVOKED_TOKENS.add(String(tokenId));
}

/** Cek apakah satu token (jti) tercantum dalam daftar cabutan. */
export function isTokenRevoked(tokenId) {
  return REVOKED_TOKENS.has(String(tokenId));
}

export { COOKIE_NAME, SESSION_VERSION };

/*
 * CATATAN INTEGRASI DENGAN server.js
 *
 * 1. Rotasi SESSION_SECRET / SESSION_VERSION
 *    Saat SESSION_SECRET diganti (mis. setelah rotasi kredensial), server.js sebaiknya
 *    memanggil rotateSessionVersion(baruVersi) saat startup, sehingga versi baru
 *    disimpan dan semua cookie yang dikunci dengan versi lama menjadi invalid.
 *    Contoh:
 *
 *      import { rotateSessionVersion } from './lib/session.js';
 *      rotateSessionVersion(String(process.env.SESSION_VERSION || '1'));
 *
 *    Karena open() membandingkan data.v dengan SESSION_VERSION, setiap sesi yang
 *    dibuat dengan versi lama akan dikembalikan null dan paksa login ulang.
 *
 * 2. Cabut sesi per-token (ke masa depan)
 *    Setelah readSession() (atau open()) berhasil, server.js boleh memanggil
 *    isTokenRevoked(session.jti) dan mengembalikan null jika token tercantum:
 *
 *      if (session && session.jti && isTokenRevoked(session.jti)) return null;
 *
 *    Untuk cabut satu token tertentu (mis. setelah kecurangan terduga), panggil
 *    revokeToken(session.jti) dari endpoint admin. Implementasi saat ini in-memory
 *    (Set); untuk produksi multi-instance ganti dengan Redis (mis. SISMEMBER/SADD
 *    pada kunci "alinea:revoked_tokens").
 */
