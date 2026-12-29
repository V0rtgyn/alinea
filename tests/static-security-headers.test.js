import { test, expect } from 'bun:test';

process.env.SESSION_SECRET = '0123456789abcdef0123456789abcdef';
process.env.SESSION_VERSION = '1';
// Pastikan RLRadius terkonfigurasi bila berkas ini memuat server.js terlebih dahulu
// (cache modul dibagikan antar berkas tes oleh bun test).
process.env.RLRADIUS_API_KEY = 'test-key-qa';
process.env.RLRADIUS_SECRET = 'test-secret-qa';

const { appFetch } = await import('../server.js');

test('404 response menyertakan security headers', async () => {
  const req = new Request('http://localhost/halaman-tidak-ada.html');
  const res = await appFetch(req);
  expect(res.status).toBe(404);
  expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
  expect(res.headers.get('X-Frame-Options')).toBe('SAMEORIGIN');
  expect(res.headers.get('Content-Security-Policy')).toBeTruthy();
});

test('405 response menyertakan security headers', async () => {
  const req = new Request('http://localhost/', { method: 'POST' });
  const res = await appFetch(req);
  expect(res.status).toBe(405);
  expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
  expect(res.headers.get('X-Frame-Options')).toBe('SAMEORIGIN');
  expect(res.headers.get('Content-Security-Policy')).toBeTruthy();
});
