import { test, expect, afterAll } from 'bun:test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

fs.mkdirSync('/tmp/opencode', { recursive: true });
const TMP = fs.mkdtempSync(path.join('/tmp/opencode', 'hotspot-test-'));

process.env.HOTSPOT_DATA_DIR = TMP;
process.env.HOTSPOT_ENABLED = 'true';
process.env.HOTSPOT_PUBLIC_URL = 'https://hotspot.test';
process.env.HOTSPOT_ADMIN_TOKEN = 'test-admin-token';
process.env.HOTSPOT_ADMIN_USER = 'admin';
process.env.HOTSPOT_ADMIN_PASSWORD = 'rahasia-dashboard-uji';
process.env.TRISTANPAY_MODE = 'mock';
process.env.TRISTANPAY_API_KEY = 'tp_test_dummy';
process.env.TRISTANPAY_WEBHOOK_SECRET = 'test-webhook-secret';
process.env.ADMIN_WHATSAPP = '6282249337310';

const store = await import('../lib/hotspot/store.js');
const service = await import('../lib/hotspot/service.js');
const provider = await import('../lib/hotspot/tristanpay.js');
const { handleHotspotApi } = await import('../lib/hotspot/router.js');

const helpers = {
  json(data, status = 200, extra = {}) {
    return new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', ...extra },
    });
  },
  async readJson(req, limit = 16 * 1024) {
    const text = await req.text();
    if (Buffer.byteLength(text) > limit) {
      throw Object.assign(new Error('Payload terlalu besar.'), { status: 413 });
    }
    if (!text) return {};
    try {
      return JSON.parse(text);
    } catch {
      throw Object.assign(new Error('Body JSON tidak valid.'), { status: 400 });
    }
  },
  rateLimit() {
    return true;
  },
  clientIp() {
    return '127.0.0.1';
  },
};

const orderIds = [];

afterAll(() => {
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('seed paket default berupa bundel yang memenuhi minimum gateway', async () => {
  await store.initHotspotStore();
  const packages = await store.listPackages();
  expect(packages.map((p) => p.id)).toEqual(['1jam', '3jam', '1hari', '7hari']);
  expect(packages.find((p) => p.id === '1hari').popular).toBe(true);

  const small = packages.find((p) => p.id === '1jam');
  expect(small.unitPrice).toBe(2000);
  expect(small.quantity).toBe(5);
  expect(small.price).toBe(10000);

  for (const pkg of packages) {
    expect(pkg.price).toBe(pkg.unitPrice * pkg.quantity);
    expect(pkg.price).toBeGreaterThanOrEqual(10000);
  }
});

test('paket lama tanpa quantity dimigrasi menjadi bundel', async () => {
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'hotspot-migrate-'));
  const previous = process.env.HOTSPOT_DATA_DIR;
  process.env.HOTSPOT_DATA_DIR = dir;
  try {
    fs.writeFileSync(
      path.join(dir, 'packages.json'),
      JSON.stringify([{ id: 'lama', name: 'Lama', price: 3000, profile: 'LAMA', active: true }]),
    );
    const packages = await store.listPackages();
    const migrated = packages.find((p) => p.id === 'lama');
    expect(migrated.unitPrice).toBe(3000);
    expect(migrated.quantity).toBe(4);
    expect(migrated.price).toBe(12000);
  } finally {
    process.env.HOTSPOT_DATA_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('impor voucher, validasi, dan deduplikasi kode', async () => {
  const result = await store.importVouchers(
    [
      { code: 'abc123', profile: '3jam', price: 3000 },
      { code: 'ABC123', profile: '3JAM' },
      { code: 'XYZ_1', profile: '3JAM' },
      { code: 'DEF456', profile: '3JAM' },
      { code: 'GHI789', profile: '3JAM' },
      { code: '!!', profile: '3JAM' },
      { code: 'OK99', profile: '' },
    ],
    'batch-1',
  );

  expect(result.imported).toBe(4);
  expect(result.skipped).toBe(3);

  const vouchers = await store.getVouchers();
  expect(vouchers.length).toBe(4);
  expect(vouchers.every((v) => v.code === v.code.toUpperCase())).toBe(true);

  const stock = await store.getStockCounts();
  expect(stock.byProfile['3JAM']).toBe(4);
  expect(stock.available).toBe(4);
});

test('buat order mock tetap PENDING saat dipoll', async () => {
  const created = await service.createOrder(
    { packageId: '3jam', name: 'Budi Santoso', phone: '0812-3456-7890' },
    '127.0.0.1',
  );

  expect(created.ok).toBe(true);
  expect(created.order.status).toBe('PENDING');
  expect(created.order.amount).toBe(12000);
  expect(created.order.quantity).toBe(4);
  expect(created.order.qrImageUrl).toBe(`/api/hotspot/orders/${created.order.id}/qr`);
  orderIds.push(created.order.id);

  const polled = await service.getOrderPublic(created.order.id);
  expect(polled.ok).toBe(true);
  expect(polled.order.status).toBe('PENDING');
});

test('mock pay assign semua voucher bundel sekali, idempoten', async () => {
  const id = orderIds[0];
  const paid = await service.markMockPaid(id);
  expect(paid.ok).toBe(true);
  expect(paid.order.status).toBe('PAID');
  expect(paid.order.fulfillment).toBe('assigned');
  expect(paid.order.voucherCode).toBe('ABC123');
  expect(paid.order.voucherCodes).toEqual(['ABC123', 'XYZ_1', 'DEF456', 'GHI789']);

  const stockAfter = await store.getStockCounts();
  expect(stockAfter.byProfile['3JAM'] || 0).toBe(0);
  expect(stockAfter.sold).toBe(4);

  const again = await service.markMockPaid(id);
  expect(again.ok).toBe(true);
  expect(again.order.voucherCodes).toEqual(['ABC123', 'XYZ_1', 'DEF456', 'GHI789']);

  const stockAgain = await store.getStockCounts();
  expect(stockAgain.sold).toBe(4);
});

test('webhook valid idempoten tidak menjual voucher ganda', async () => {
  const id = orderIds[0];
  const raw = JSON.stringify({
    event: 'payment.paid',
    environment: 'sandbox',
    data: {
      id: `mock-${id}`,
      order_id: id,
      status: 'paid',
      amount: 12000,
    },
  });
  const timestamp = String(Date.now());
  const signature = crypto
    .createHmac('sha256', 'test-webhook-secret')
    .update(timestamp + raw)
    .digest('hex');

  const result = await service.handleWebhook(raw, { signature, timestamp });
  expect(result.ok).toBe(true);
  expect(result.httpStatus).toBe(200);

  const order = await store.getOrder(id);
  expect(order.status).toBe('PAID');
  expect(order.voucherCode).toBe('ABC123');
  expect(order.voucherCodes.length).toBe(4);

  const stock = await store.getStockCounts();
  expect(stock.byProfile['3JAM'] || 0).toBe(0);
  expect(stock.sold).toBe(4);
});

test('verifikasi tanda tangan webhook dengan vektor HMAC', () => {
  const body = '{"event":"payment.paid"}';
  const timestamp = String(Date.now());
  const expected = crypto
    .createHmac('sha256', 'test-webhook-secret')
    .update(timestamp + body)
    .digest('hex');

  expect(provider.verifyWebhook(body, { signature: expected, timestamp })).toBe(true);
  expect(provider.verifyWebhook(Buffer.from(body), { signature: expected, timestamp })).toBe(true);

  const tampered = expected.slice(0, -1) + (expected.endsWith('0') ? '1' : '0');
  expect(provider.verifyWebhook(body, { signature: tampered, timestamp })).toBe(false);
  expect(provider.verifyWebhook(body, { signature: '', timestamp })).toBe(false);
  expect(provider.verifyWebhook(body, { signature: expected, timestamp: '' })).toBe(false);

  // Timestamp lebih tua dari 5 menit ditolak (anti-replay).
  const old = String(Date.now() - 6 * 60 * 1000);
  const oldSignature = crypto
    .createHmac('sha256', 'test-webhook-secret')
    .update(old + body)
    .digest('hex');
  expect(provider.verifyWebhook(body, { signature: oldSignature, timestamp: old })).toBe(false);
});

test('webhook paid menandai order pending dan menolak nominal salah', async () => {
  await store.importVouchers(
    [
      { code: 'HOOK-1', profile: '3JAM' },
      { code: 'HOOK-2', profile: '3JAM' },
      { code: 'HOOK-3', profile: '3JAM' },
      { code: 'HOOK-4', profile: '3JAM' },
    ],
    'batch-hook',
  );
  const created = await service.createOrder({ packageId: '3jam', name: 'Hook Test' }, '127.0.0.1');
  expect(created.ok).toBe(true);
  const id = created.order.id;

  const sign = (body, ts) =>
    crypto.createHmac('sha256', process.env.TRISTANPAY_WEBHOOK_SECRET).update(ts + body).digest('hex');

  // Nominal tidak cocok: harus diabaikan, order tetap PENDING.
  const wrong = JSON.stringify({
    event: 'payment.paid',
    environment: 'sandbox',
    data: { id: `mock-${id}`, order_id: id, status: 'paid', amount: 999 },
  });
  const ts = String(Date.now());
  const resWrong = await service.handleWebhook(wrong, { signature: sign(wrong, ts), timestamp: ts });
  expect(resWrong.ok).toBe(true);
  expect((await store.getOrder(id)).status).toBe('PENDING');

  // Nominal benar: order PAID dan empat voucher 3JAM ter-assign.
  const good = JSON.stringify({
    event: 'payment.paid',
    environment: 'sandbox',
    data: { id: `mock-${id}`, order_id: id, status: 'paid', amount: 12000 },
  });
  const resGood = await service.handleWebhook(good, { signature: sign(good, ts), timestamp: ts });
  expect(resGood.ok).toBe(true);

  const order = await store.getOrder(id);
  expect(order.status).toBe('PAID');
  expect(order.voucherCodes).toEqual(['HOOK-1', 'HOOK-2', 'HOOK-3', 'HOOK-4']);
});

test('impor setelah lunas tanpa stok memenuhi seluruh bundel', async () => {
  // Simulasikan order yang sudah lunas padahal stok profilnya kosong
  // (mis. karena balapan dua pembeli pada voucher terakhir).
  await store.createLocalOrder({
    id: 'HS-AWAIT-1',
    packageId: '1hari',
    packageName: '1 Hari × 2',
    packageProfile: '1HARI',
    amount: 10000,
    quantity: 2,
    status: 'PAID',
    merchantRef: 'HS-AWAIT-1',
  });

  const awaiting = await store.assignVoucher('HS-AWAIT-1');
  expect(awaiting.fulfillment).toBe('awaiting_stock');
  expect(awaiting.voucherCode).toBeNull();

  const imported = await service.importVouchers(
    [
      { code: 'HARI-QR-1', profile: '1hari' },
      { code: 'HARI-QR-2', profile: '1hari' },
    ],
    'batch-2',
  );
  expect(imported.imported).toBe(2);
  expect(imported.fulfilled).toBe(1);

  const order = await store.getOrder('HS-AWAIT-1');
  expect(order.voucherCodes).toEqual(['HARI-QR-1', 'HARI-QR-2']);
  expect(order.fulfillment).toBe('assigned');
});

test('order ditolak saat stok profil habis', async () => {
  const result = await service.createOrder({ packageId: '1hari' }, '127.0.0.1');
  expect(result.ok).toBe(false);
  expect(result.status).toBe(409);
});

test('order ditolak bila stok tidak cukup untuk satu bundel', async () => {
  // 1 jam butuh 5 voucher; sediakan hanya 4.
  await store.importVouchers(
    [
      { code: 'PART-1', profile: '1JAM' },
      { code: 'PART-2', profile: '1JAM' },
      { code: 'PART-3', profile: '1JAM' },
      { code: 'PART-4', profile: '1JAM' },
    ],
    'batch-part',
  );
  const result = await service.createOrder({ packageId: '1jam' }, '127.0.0.1');
  expect(result.ok).toBe(false);
  expect(result.status).toBe(409);
});

test('paket tidak valid ditolak', async () => {
  const result = await service.createOrder({ packageId: 'tidak-ada', name: 'Test User' }, '127.0.0.1');
  expect(result.ok).toBe(false);
  expect(result.status).toBe(400);
});

test('router: preflight CORS dan config publik', async () => {
  const preflightReq = new Request('http://localhost/api/hotspot/config', {
    method: 'OPTIONS',
    headers: { Origin: 'https://example.com' },
  });
  const preflight = await handleHotspotApi(preflightReq, new URL(preflightReq.url), helpers);
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get('access-control-allow-origin')).toBe('*');
  expect(preflight.headers.get('access-control-allow-methods')).toContain('POST');
  expect(preflight.headers.get('access-control-allow-headers')).toContain('X-TristanPay-Signature');

  const configReq = new Request('http://localhost/api/hotspot/config');
  const configRes = await handleHotspotApi(configReq, new URL(configReq.url), helpers);
  expect(configRes.status).toBe(200);
  expect(configRes.headers.get('access-control-allow-origin')).toBe('*');

  const data = await configRes.json();
  expect(data.ok).toBe(true);
  expect(data.brand.name.length).toBeGreaterThan(0);
  expect(data.packages.length).toBe(4);
  expect(data.payment.mode).toBe('mock');
  expect(data.payment.configured).toBe(true);
  expect(typeof data.packages[0].stock).toBe('number');

  const small = data.packages.find((p) => p.id === '1jam');
  expect(small.quantity).toBe(5);
  expect(small.unitPrice).toBe(2000);
  expect(small.stock).toBe(0); // hanya 4 voucher, kurang dari satu bundel
});

test('router: health, callback, dan admin stock', async () => {
  const healthReq = new Request('http://localhost/api/hotspot/health');
  const healthRes = await handleHotspotApi(healthReq, new URL(healthReq.url), helpers);
  expect(healthRes.status).toBe(200);
  const health = await healthRes.json();
  expect(health.enabled).toBe(true);
  expect(typeof health.stock).toBe('number');

  const stockReq = new Request('http://localhost/api/hotspot/stock', {
    headers: { Authorization: 'Bearer test-admin-token' },
  });
  const stockRes = await handleHotspotApi(stockReq, new URL(stockReq.url), helpers);
  expect(stockRes.status).toBe(200);
  const stock = await stockRes.json();
  expect(stock.ok).toBe(true);
  expect(stock.stock.byProfile['3JAM'] || 0).toBe(0);
  expect(typeof stock.pending).toBe('number');

  const deniedReq = new Request('http://localhost/api/hotspot/stock', {
    headers: { Authorization: 'Bearer salah' },
  });
  const deniedRes = await handleHotspotApi(deniedReq, new URL(deniedReq.url), helpers);
  expect(deniedRes.status).toBe(401);
});

test('router: create order via POST dan ambil status', async () => {
  await store.importVouchers([{ code: 'RINA-7HARI', profile: '7HARI' }], 'batch-7');
  const createReq = new Request('http://localhost/api/hotspot/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://example.com' },
    body: JSON.stringify({ packageId: '7hari', name: 'Rina Wulandari', phone: '081211112222' }),
  });
  const createRes = await handleHotspotApi(createReq, new URL(createReq.url), helpers);
  expect(createRes.status).toBe(201);
  const created = await createRes.json();
  expect(created.ok).toBe(true);
  expect(created.order.status).toBe('PENDING');
  expect(created.order.quantity).toBe(1);
  orderIds.push(created.order.id);

  const statusReq = new Request(`http://localhost/api/hotspot/orders/${created.order.id}`);
  const statusRes = await handleHotspotApi(statusReq, new URL(statusReq.url), helpers);
  expect(statusRes.status).toBe(200);
  const status = await statusRes.json();
  expect(status.order.id).toBe(created.order.id);
  expect(status.order.status).toBe('PENDING');
});

test('router: endpoint non-hotspot mengembalikan null', async () => {
  const req = new Request('http://localhost/api/health');
  const res = await handleHotspotApi(req, new URL(req.url), helpers);
  expect(res).toBeNull();
});

test('order tanpa nama memakai nama tamu default', async () => {
  await store.importVouchers(
    [
      { code: 'GUEST-1', profile: '1JAM' },
      { code: 'GUEST-2', profile: '1JAM' },
      { code: 'GUEST-3', profile: '1JAM' },
      { code: 'GUEST-4', profile: '1JAM' },
      { code: 'GUEST-5', profile: '1JAM' },
    ],
    'batch-guest',
  );
  const created = await service.createOrder({ packageId: '1jam' }, '127.0.0.1');
  expect(created.ok).toBe(true);
  expect(created.order.status).toBe('PENDING');
  expect(created.order.packageName).toBe('1 Jam × 5');
  expect(created.order.quantity).toBe(5);
  expect(created.order.amount).toBe(10000);

  const stored = await store.getOrder(created.order.id);
  expect(stored.customerName).toBe('Pelanggan Hotspot');
  orderIds.push(created.order.id);
});

test('webhook EXPIRED terlambat tidak menurunkan order PAID', async () => {
  const paidId = orderIds[0];
  const before = await store.getOrder(paidId);
  expect(before.status).toBe('PAID');

  const body = JSON.stringify({
    event: 'payment.expired',
    environment: 'sandbox',
    data: {
      id: before.providerRef,
      order_id: before.merchantRef,
      status: 'expired',
      amount: before.amount,
    },
  });
  const timestamp = String(Date.now());
  const signature = crypto
    .createHmac('sha256', process.env.TRISTANPAY_WEBHOOK_SECRET)
    .update(timestamp + body)
    .digest('hex');
  const result = await service.handleWebhook(body, { signature, timestamp });
  expect(result.ok).toBe(true);

  const after = await store.getOrder(paidId);
  expect(after.status).toBe('PAID');
  expect(after.voucherCodes).toEqual(before.voucherCodes);
});

// ---------------- Dashboard admin ----------------

async function callApi(pathname, { method = 'GET', body, headers = {} } = {}) {
  const url = new URL('http://localhost' + pathname);
  const options = { method, headers };
  if (body !== undefined) {
    options.headers = { 'Content-Type': 'application/json', ...headers };
    options.body = JSON.stringify(body);
  }
  const req = new Request(url, options);
  const res = await handleHotspotApi(req, url, helpers);
  let data = null;
  const type = res.headers.get('content-type') || '';
  data = type.includes('json') ? await res.json() : await res.text();
  return { res, data };
}

function cookieFrom(res) {
  const header = res.headers.get('set-cookie') || '';
  const match = header.match(/alinea_hs_admin=([^;]*)/);
  return match ? `alinea_hs_admin=${match[1]}` : '';
}

test('login dashboard menolak token salah dan menerima token benar', async () => {
  const wrong = await callApi('/api/hotspot/admin/login', {
    method: 'POST',
    body: { token: 'salah-token' },
  });
  expect(wrong.res.status).toBe(401);
  expect(wrong.data.ok).toBe(false);

  const ok = await callApi('/api/hotspot/admin/login', {
    method: 'POST',
    body: { token: 'test-admin-token' },
  });
  expect(ok.res.status).toBe(200);
  expect(ok.data.ok).toBe(true);
  const cookie = cookieFrom(ok.res);
  expect(cookie).toContain('alinea_hs_admin=');
  expect(ok.res.headers.get('set-cookie')).toContain('HttpOnly');
  expect(ok.res.headers.get('set-cookie')).toContain('SameSite=Strict');

  const session = await callApi('/api/hotspot/admin/session', { headers: { cookie } });
  expect(session.data.authenticated).toBe(true);
  expect(session.data.mode).toBe('cookie');

  const tampered = await callApi('/api/hotspot/admin/session', {
    headers: { cookie: 'alinea_hs_admin=abc.def' },
  });
  expect(tampered.data.authenticated).toBe(false);
});

test('cookie sesi admin mengakses overview, tambah, dan hapus voucher', async () => {
  const login = await callApi('/api/hotspot/admin/login', {
    method: 'POST',
    body: { token: 'test-admin-token' },
  });
  const cookie = cookieFrom(login.res);

  const overview = await callApi('/api/hotspot/admin/overview', { headers: { cookie } });
  expect(overview.res.status).toBe(200);
  expect(overview.data.packages.map((p) => p.id)).toContain('1jam');
  expect(overview.data.stock.total).toBeGreaterThan(0);

  const added = await callApi('/api/hotspot/admin/vouchers', {
    method: 'POST',
    headers: { cookie, Origin: 'http://localhost' },
    body: { code: 'UI-ADMIN1', profile: '1HARI', price: 5000 },
  });
  expect(added.res.status).toBe(201);
  expect(added.data.imported).toBe(1);

  // Mutasi cookie dari origin lain ditolak.
  const foreign = await callApi('/api/hotspot/admin/vouchers', {
    method: 'POST',
    headers: { cookie, Origin: 'https://evil.test' },
    body: { code: 'UI-ADMIN2', profile: '1HARI' },
  });
  expect(foreign.res.status).toBe(403);

  const list = await callApi('/api/hotspot/admin/vouchers?q=UI-ADMIN', { headers: { cookie } });
  expect(list.data.counts.total).toBe(1);
  expect(list.data.vouchers[0].code).toBe('UI-ADMIN1');

  const removed = await callApi('/api/hotspot/admin/vouchers/UI-ADMIN1', {
    method: 'DELETE',
    headers: { cookie, Origin: 'http://localhost' },
  });
  expect(removed.res.status).toBe(200);
  expect(removed.data.removed).toBe(true);

  const sold = (await store.getVouchers()).find((v) => v.status === 'sold');
  if (sold) {
    const denied = await callApi(`/api/hotspot/admin/vouchers/${sold.code}`, {
      method: 'DELETE',
      headers: { cookie, Origin: 'http://localhost' },
    });
    expect(denied.res.status).toBe(409);
  }
});

test('endpoint admin tanpa autentikasi tetap 401', async () => {
  const overview = await callApi('/api/hotspot/admin/overview');
  expect(overview.res.status).toBe(401);
  const session = await callApi('/api/hotspot/admin/session');
  expect(session.data.authenticated).toBe(false);
});

test('ekspor CSV memuat header dan kode voucher', async () => {
  const csv = await callApi('/api/hotspot/admin/export', {
    headers: { Authorization: 'Bearer test-admin-token' },
  });
  expect(csv.res.status).toBe(200);
  expect(csv.res.headers.get('content-type')).toContain('text/csv');
  const lines = String(csv.data).trim().split('\n');
  expect(lines[0]).toBe('code,profile,status,batch,price,order_id,imported_at,sold_at');
  expect(lines.length).toBeGreaterThan(1);
});

test('login dashboard memakai username dan password', async () => {
  const wrongUser = await callApi('/api/hotspot/admin/login', {
    method: 'POST',
    body: { username: 'operator', password: 'rahasia-dashboard-uji' },
  });
  expect(wrongUser.res.status).toBe(401);

  const wrongPass = await callApi('/api/hotspot/admin/login', {
    method: 'POST',
    body: { username: 'admin', password: 'salah' },
  });
  expect(wrongPass.res.status).toBe(401);

  const ok = await callApi('/api/hotspot/admin/login', {
    method: 'POST',
    body: { username: 'Admin', password: 'rahasia-dashboard-uji' },
  });
  expect(ok.res.status).toBe(200);
  const cookie = cookieFrom(ok.res);

  const session = await callApi('/api/hotspot/admin/session', { headers: { cookie } });
  expect(session.data.authenticated).toBe(true);
  expect(session.data.passwordLogin).toBe(true);

  const overview = await callApi('/api/hotspot/admin/overview', { headers: { cookie } });
  expect(overview.res.status).toBe(200);
});
