import { test, expect } from 'bun:test';

process.env.SESSION_SECRET = '0123456789abcdef0123456789abcdef';
process.env.SESSION_VERSION = '1';
// Pastikan RLRadius terkonfigurasi bila berkas ini memuat server.js terlebih dahulu
// (cache modul dibagikan antar berkas tes oleh bun test).
process.env.RLRADIUS_API_KEY = 'test-key-qa';
process.env.RLRADIUS_SECRET = 'test-secret-qa';

const { clientIp } = await import('../server.js');

function buatRequest(headers = {}) {
  return new Request('http://localhost/', { headers });
}

test('cf-connecting-ip dengan format valid diterima', () => {
  expect(clientIp(buatRequest({ 'cf-connecting-ip': '1.2.3.4' }))).toBe('1.2.3.4');
  expect(clientIp(buatRequest({ 'cf-connecting-ip': '2400:cb00::1' }))).toBe('2400:cb00::1');
});

test('x-forwarded-for dengan format valid diterima (ambil IP pertama)', () => {
  expect(clientIp(buatRequest({ 'x-forwarded-for': '5.6.7.8, 9.9.9.9' }))).toBe('5.6.7.8');
});

test('IP palsu dengan format invalid ditolak (mengembalikan local)', () => {
  expect(clientIp(buatRequest({ 'cf-connecting-ip': 'bukan-ip' }))).toBe('local');
  expect(clientIp(buatRequest({ 'x-forwarded-for': 'invalid ip!' }))).toBe('local');
  expect(clientIp(buatRequest({ 'cf-connecting-ip': '' }))).toBe('local');
});

test('TRUSTED_PROXY_IPS dikonfigurasi dan tidak ada indikasi proxy → local', () => {
  const sebelumnya = process.env.TRUSTED_PROXY_IPS;
  process.env.TRUSTED_PROXY_IPS = '10.0.0.5';
  try {
    expect(clientIp(buatRequest({}))).toBe('local');
  } finally {
    process.env.TRUSTED_PROXY_IPS = sebelumnya;
  }
});
