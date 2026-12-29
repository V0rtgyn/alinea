import { test, expect } from 'bun:test';

// Nilai dummy untuk uji (bukan kredensial asli). session.js menuntut
// SESSION_SECRET minimal 32 karakter dan SESSION_VERSION untuk pembanding versi.
const TEST_SECRET = '0123456789abcdef0123456789abcdef'; // 32 karakter
const TEST_SECRET_LAIN = 'fedcba9876543210fedcba9876543210'; // 32 karakter, berbeda

process.env.SESSION_SECRET = TEST_SECRET;
process.env.SESSION_VERSION = '1';

const { seal, open, sessionCookie } = await import('../lib/session.js');

function sealDalamProsesLain(envTambahan = {}) {
  const script = `import { seal } from '/root/alinea/lib/session.js'; console.log(seal({ user: 'qa-engineer' }));`;
  return Bun.spawnSync(['bun', '-e', script], {
    env: { ...process.env, ...envTambahan },
  });
}

test('seal()/open() roundtrip mengembalikan data utuh', () => {
  const now = Math.floor(Date.now() / 1000);
  const token = seal({ user: 'qa-engineer', role: 'admin' });
  const data = open(token);

  expect(data).not.toBeNull();
  expect(data.user).toBe('qa-engineer');
  expect(data.role).toBe('admin');
  expect(data.v).toBe('1');
  expect(typeof data.jti).toBe('string');
  expect(typeof data.iat).toBe('number');
  expect(typeof data.exp).toBe('number');
  expect(data.iat).toBe(now);
  expect(data.exp).toBeGreaterThanOrEqual(now);
});

test('open() mengembalikan null untuk token yang diubah 1 karakter (payload)', () => {
  const token = seal({ user: 'x' });
  const raw = Buffer.from(token, 'base64url');
  const tampered = Buffer.from(raw);
  tampered[12] ^= 0xff; // ubah satu byte ciphertext (payload)
  expect(open(tampered.toString('base64url'))).toBeNull();
});

test('open() mengembalikan null untuk token yang diubah 1 karakter (auth tag GCM)', () => {
  const token = seal({ user: 'x' });
  const raw = Buffer.from(token, 'base64url');
  const tampered = Buffer.from(raw);
  tampered[raw.length - 1] ^= 0xff; // ubah satu byte auth tag (16 byte terakhir)
  expect(open(tampered.toString('base64url'))).toBeNull();
});

test('open() mengembalikan null untuk sesi kedaluwarsa (ttl negatif)', () => {
  const token = seal({ user: 'x' }, -1);
  expect(open(token)).toBeNull();
});

test('open() mengembalikan null untuk token yang dibentuk proses lain dengan SESSION_SECRET berbeda', () => {
  const hasil = sealDalamProsesLain({ SESSION_SECRET: TEST_SECRET_LAIN });
  expect(hasil.exitCode).toBe(0);
  const tokenLain = String(hasil.stdout).trim();
  expect(tokenLain.length).toBeGreaterThan(0);
  // Kunci enkripsi berasal dari secret yang berbeda, sehingga tidak dapat dibuka.
  expect(open(tokenLain)).toBeNull();
});

test('token yang dibentuk proses lain dengan secret dan versi yang sama masih bisa dibuka (kontrol positif)', () => {
  const hasil = sealDalamProsesLain();
  expect(hasil.exitCode).toBe(0);
  const data = open(String(hasil.stdout).trim());
  expect(data).not.toBeNull();
  expect(data.user).toBe('qa-engineer');
});

test('Jika SESSION_VERSION diatur, open() mengembalikan null untuk token dengan versi yang berbeda', () => {
  const hasil = sealDalamProsesLain({ SESSION_VERSION: '2' });
  expect(hasil.exitCode).toBe(0);
  const tokenVersiLain = String(hasil.stdout).trim();
  // Proses ini pakai SESSION_VERSION='1', token dibentuk dengan versi '2'.
  expect(open(tokenVersiLain)).toBeNull();
});

test('sessionCookie() menyertakan HttpOnly, SameSite=Lax, Max-Age, dan Secure saat secure=true', () => {
  const cookie = sessionCookie('dummy-token-123', 3600, true);
  expect(cookie).toContain('alinea_session=');
  expect(cookie).toContain('HttpOnly');
  expect(cookie).toContain('SameSite=Lax');
  expect(cookie).toContain('Max-Age=3600');
  expect(cookie).toContain('Secure');
});

test('sessionCookie() tidak menyertakan Secure saat secure=false', () => {
  const cookie = sessionCookie('dummy-token-123', 3600, false);
  expect(cookie).toContain('HttpOnly');
  expect(cookie).toContain('SameSite=Lax');
  expect(cookie).toContain('Max-Age=3600');
  expect(cookie).not.toContain('Secure');
});
