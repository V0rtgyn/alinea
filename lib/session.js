import crypto from 'node:crypto';

const COOKIE_NAME = 'alinea_session';
const SESSION_SECRET = String(process.env.SESSION_SECRET || '');
if (SESSION_SECRET.length < 32) {
  throw new Error('SESSION_SECRET wajib diisi minimal 32 karakter. Server dihentikan demi keamanan sesi.');
}
const KEY = crypto.createHash('sha256').update(SESSION_SECRET).digest();

function b64url(buf) {
  return Buffer.from(buf).toString('base64url');
}

/** Enkripsi payload sesi dengan AES-256-GCM. */
export function seal(payload, ttlSeconds = 60 * 60 * 12) {
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ ...payload, iat: now, exp: now + ttlSeconds }), 'utf8');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const enc = Buffer.concat([cipher.update(body), cipher.final()]);
  const tag = cipher.getAuthTag();
  return b64url(Buffer.concat([iv, enc, tag]));
}

/** Buka payload sesi. Mengembalikan null bila tidak valid/kedaluwarsa. */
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

export { COOKIE_NAME };
