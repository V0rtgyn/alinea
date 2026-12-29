import crypto from 'node:crypto';
import { hotspotConfig } from './config.js';
import * as service from './service.js';
import { isMockMode } from './tristanpay.js';

const PREFIX = '/api/hotspot';
const ORDER_ID = /^HS-[A-Za-z0-9-]{4,64}$/;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const ADMIN_COOKIE = 'alinea_hs_admin';
const ADMIN_SCOPE = 'hotspot-admin';
const ADMIN_SESSION_SECONDS = 12 * 60 * 60;

function corsHeaders(req, cfg) {
  const origins = cfg.allowedOrigins || ['*'];
  if (origins.includes('*')) return { 'Access-Control-Allow-Origin': '*' };
  const origin = String(req.headers.get('origin') || '');
  if (origin && origins.includes(origin)) {
    return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
  }
  return {};
}

function clientIp(helpers, req) {
  try {
    return typeof helpers.clientIp === 'function' ? helpers.clientIp(req) : 'local';
  } catch {
    return 'local';
  }
}

function allow(helpers, key, max, windowMs) {
  try {
    return typeof helpers.rateLimit === 'function' ? helpers.rateLimit(key, max, windowMs) : true;
  } catch {
    return true;
  }
}

function reply(helpers, cors, data, status = 200, extra = {}) {
  return helpers.json(data, status, { ...cors, ...extra });
}

function tooMany(helpers, cors) {
  return reply(helpers, cors, { ok: false, message: 'Terlalu banyak permintaan. Coba lagi nanti.' }, 429);
}

function tokenMatches(given, expected) {
  const a = Buffer.from(String(given), 'utf8');
  const b = Buffer.from(String(expected), 'utf8');
  if (!a.length || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function bearerToken(req) {
  const header = String(req.headers.get('authorization') || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function cookieValue(header, name) {
  for (const part of String(header || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(idx + 1).trim());
    } catch {
      return '';
    }
  }
  return '';
}

// Login dashboard bisa memakai username+password atau Bearer token.
function adminPasswordConfigured(cfg) {
  return Boolean(cfg.admin?.username && cfg.admin?.password);
}

function adminConfigured(cfg) {
  return Boolean(cfg.adminToken || adminPasswordConfigured(cfg));
}

// Cookie sesi admin ditandatangani HMAC dengan SESSION_SECRET (fallback token/
// password admin). Rotasi kredensial otomatis membatalkan semua sesi dashboard.
function adminCookieKey() {
  const secret = String(
    process.env.SESSION_SECRET ||
    process.env.HOTSPOT_ADMIN_TOKEN ||
    process.env.HOTSPOT_ADMIN_PASSWORD ||
    '',
  );
  return crypto.createHash('sha256').update(`hotspot-admin:${secret}`).digest();
}

function signAdminSession(scope, ttlSeconds) {
  const payload = Buffer.from(
    JSON.stringify({ hs: scope, exp: Math.floor(Date.now() / 1000) + ttlSeconds }),
    'utf8',
  ).toString('base64url');
  const mac = crypto.createHmac('sha256', adminCookieKey()).update(payload).digest('base64url');
  return `${payload}.${mac}`;
}

function verifyAdminSession(token, scope) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  const [payload, mac] = parts;
  const expected = crypto.createHmac('sha256', adminCookieKey()).update(payload).digest('base64url');
  if (!tokenMatches(mac, expected)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return Boolean(data) && data.hs === scope && Number(data.exp) > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

function adminCookieValid(req) {
  return verifyAdminSession(cookieValue(req.headers.get('cookie'), ADMIN_COOKIE), ADMIN_SCOPE);
}

// Auth dashboard: cookie sesi (dari /admin/login) atau Bearer token untuk API.
function adminAuth(req, cfg) {
  if (cfg.adminToken && tokenMatches(bearerToken(req), cfg.adminToken)) return 'token';
  if (adminCookieValid(req)) return 'cookie';
  return '';
}

function sameOriginRequest(req) {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  try {
    let host = String(req.headers.get('host') || '');
    if (!host) {
      try {
        host = new URL(req.url).host;
      } catch {
        host = '';
      }
    }
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function requestIsSecure(req, url) {
  if (req.headers.get('x-forwarded-proto') === 'https') return true;
  try {
    return new URL(req.url).protocol === 'https:';
  } catch {
    return url.protocol === 'https:';
  }
}

function adminCookieHeader(value, maxAge, secure) {
  const bits = [
    `${ADMIN_COOKIE}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAge}`,
  ];
  if (secure) bits.push('Secure');
  return bits.join('; ');
}

// Endpoint admin non-aktif (404) bila kredensial belum diatur.
function adminGate(req, cfg, helpers, cors) {
  if (!adminConfigured(cfg)) {
    return reply(helpers, cors, { ok: false, message: 'Endpoint tidak ditemukan.' }, 404);
  }
  const mode = adminAuth(req, cfg);
  if (!mode) {
    return reply(helpers, cors, { ok: false, message: 'Tidak diizinkan.' }, 401);
  }
  const method = String(req.method || 'GET').toUpperCase();
  if (mode === 'cookie' && method !== 'GET' && method !== 'HEAD' && !sameOriginRequest(req)) {
    return reply(helpers, cors, { ok: false, message: 'Origin tidak diizinkan.' }, 403);
  }
  return null;
}

async function readRaw(req, limit) {
  const declared = Number(req.headers.get('content-length') || 0);
  if (declared > limit) throw Object.assign(new Error('Payload terlalu besar.'), { status: 413 });
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > limit) {
      try { await reader.cancel(); } catch { /* abaikan */ }
      throw Object.assign(new Error('Payload terlalu besar.'), { status: 413 });
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function handleQr(req, id, helpers, cors) {
  const target = await service.getQrProxyTarget(id);
  if (!target.ok) return reply(helpers, cors, { ok: false, message: target.message }, target.status || 404);

  let res;
  try {
    res = await fetch(target.url, {
      headers: { Accept: 'image/*' },
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    return reply(helpers, cors, { ok: false, message: 'Gagal mengambil gambar QR.' }, 502);
  }
  if (!res.ok || !res.body) {
    return reply(helpers, cors, { ok: false, message: 'Gagal mengambil gambar QR.' }, 502);
  }

  const contentType = res.headers.get('content-type') || 'image/png';
  if (!/^image\//i.test(contentType)) {
    return reply(helpers, cors, { ok: false, message: 'Respons QR bukan gambar.' }, 502);
  }
  const length = Number(res.headers.get('content-length') || 0);
  if (length > MAX_IMAGE_BYTES) {
    return reply(helpers, cors, { ok: false, message: 'Gambar QR terlalu besar.' }, 502);
  }

  const headers = {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...cors,
  };
  if (length) headers['Content-Length'] = String(length);

  return new Response(res.body, { status: 200, headers });
}

/**
 * Router API hotspot. Mengembalikan Response bila path termasuk /api/hotspot,
 * atau null agar server melanjutkan routing lain.
 */
export async function handleHotspotApi(req, url, helpers) {
  const { pathname } = url;
  if (!pathname.startsWith(PREFIX)) return null;

  const method = String(req.method || 'GET').toUpperCase();
  const cfg = hotspotConfig();
  const cors = corsHeaders(req, cfg);
  const ip = clientIp(helpers, req);

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...cors,
        'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-TristanPay-Signature, X-TristanPay-Timestamp',
        'Access-Control-Max-Age': '600',
      },
    });
  }

  // Webhook TristanPay tidak perlu CORS.
  if (pathname === `${PREFIX}/payment/callback` && method === 'POST') {
    let raw;
    try {
      raw = await readRaw(req, 32 * 1024);
    } catch (error) {
      return helpers.json({ ok: false, message: error.message }, Number(error?.status) || 400);
    }
    const signature = String(req.headers.get('x-tristanpay-signature') || '');
    const timestamp = String(req.headers.get('x-tristanpay-timestamp') || '');
    const result = await service.handleWebhook(raw, { signature, timestamp });
    return helpers.json({ ok: result.ok, message: result.message }, result.httpStatus || 200);
  }

  if (pathname === `${PREFIX}/health` && method === 'GET') {
    return reply(helpers, cors, await service.getHealth());
  }

  if (pathname === `${PREFIX}/admin/session` && method === 'GET') {
    const mode = adminAuth(req, cfg);
    return reply(helpers, cors, {
      ok: true,
      authenticated: Boolean(mode),
      mode: mode || null,
      passwordLogin: adminPasswordConfigured(cfg),
    });
  }

  if (pathname === `${PREFIX}/admin/login` && method === 'POST') {
    if (!adminConfigured(cfg)) {
      return reply(helpers, cors, { ok: false, message: 'Endpoint tidak ditemukan.' }, 404);
    }
    if (!allow(helpers, `hs:admin:login:${ip}`, 12, 60_000)) return tooMany(helpers, cors);
    let body;
    try {
      body = await helpers.readJson(req, 4 * 1024);
    } catch (error) {
      return reply(helpers, cors, { ok: false, message: error.message }, Number(error?.status) || 400);
    }
    let valid = false;
    if (cfg.adminToken && body?.token != null) {
      valid = tokenMatches(String(body.token), cfg.adminToken);
    }
    if (!valid && adminPasswordConfigured(cfg)) {
      const username = String(body?.username || '').trim();
      const password = String(body?.password || '');
      const userOk = username.toLowerCase() === String(cfg.admin.username).trim().toLowerCase();
      valid = userOk && tokenMatches(password, cfg.admin.password);
    }
    if (!valid) {
      return reply(helpers, cors, { ok: false, message: 'Username atau password salah.' }, 401);
    }
    const secure = requestIsSecure(req, url);
    const cookie = adminCookieHeader(
      signAdminSession(ADMIN_SCOPE, ADMIN_SESSION_SECONDS),
      ADMIN_SESSION_SECONDS,
      secure,
    );
    return reply(helpers, cors, { ok: true, expiresIn: ADMIN_SESSION_SECONDS }, 200, {
      'Set-Cookie': cookie,
    });
  }

  if (pathname === `${PREFIX}/admin/logout` && method === 'POST') {
    return reply(helpers, cors, { ok: true }, 200, {
      'Set-Cookie': adminCookieHeader('', 0, requestIsSecure(req, url)),
    });
  }

  const isAdminPath = pathname.startsWith(`${PREFIX}/admin`) || pathname === `${PREFIX}/stock`;
  if (!cfg.enabled && !isAdminPath) {
    return reply(helpers, cors, { ok: false, message: 'Portal hotspot sedang tidak aktif.' }, 503);
  }

  if (pathname === `${PREFIX}/config` && method === 'GET') {
    if (!allow(helpers, `hs:config:${ip}`, 120, 60_000)) return tooMany(helpers, cors);
    return reply(helpers, cors, await service.getConfigPayload());
  }

  if (pathname === `${PREFIX}/orders` && method === 'POST') {
    if (!allow(helpers, `hs:order:burst:${ip}`, 8, 10 * 60_000) ||
        !allow(helpers, `hs:order:hour:${ip}`, 60, 60 * 60_000)) {
      return tooMany(helpers, cors);
    }
    let body;
    try {
      body = await helpers.readJson(req, 8 * 1024);
    } catch (error) {
      return reply(helpers, cors, { ok: false, message: error.message }, Number(error?.status) || 400);
    }
    const result = await service.createOrder(
      { packageId: body.packageId, name: body.name, phone: body.phone },
      ip,
    );
    if (!result.ok) {
      return reply(helpers, cors, { ok: false, message: result.message }, result.status || 400);
    }
    return reply(helpers, cors, { ok: true, order: result.order }, 201);
  }

  const qrMatch = pathname.match(/^\/api\/hotspot\/orders\/(HS-[A-Za-z0-9-]{4,64})\/qr$/);
  if (qrMatch && method === 'GET') {
    return handleQr(req, qrMatch[1], helpers, cors);
  }

  const orderMatch = pathname.match(/^\/api\/hotspot\/orders\/(HS-[A-Za-z0-9-]{4,64})$/);
  if (orderMatch && method === 'GET') {
    if (!ORDER_ID.test(orderMatch[1])) {
      return reply(helpers, cors, { ok: false, message: 'Pesanan tidak ditemukan.' }, 404);
    }
    if (!allow(helpers, `hs:status:${ip}`, 180, 60_000)) return tooMany(helpers, cors);
    const result = await service.getOrderPublic(orderMatch[1]);
    if (!result.ok) {
      return reply(helpers, cors, { ok: false, message: result.message }, result.status || 404);
    }
    return reply(helpers, cors, { ok: true, order: result.order });
  }

  if (pathname === `${PREFIX}/stock` && method === 'GET') {
    const gate = adminGate(req, cfg, helpers, cors);
    if (gate) return gate;
    return reply(helpers, cors, await service.getStockSummary());
  }

  if (pathname === `${PREFIX}/admin/import` && method === 'POST') {
    const gate = adminGate(req, cfg, helpers, cors);
    if (gate) return gate;
    if (!allow(helpers, `hs:admin:import:${ip}`, 30, 60_000)) return tooMany(helpers, cors);
    let body;
    try {
      body = await helpers.readJson(req, 256 * 1024);
    } catch (error) {
      return reply(helpers, cors, { ok: false, message: error.message }, Number(error?.status) || 400);
    }
    helpers.auditLog?.('hotspot:admin:import_vouchers', {
      ip,
      detail: { batch: String(body?.batch || ''), count: Array.isArray(body.vouchers) ? body.vouchers.length : 0 },
    });
    if (!Array.isArray(body.vouchers)) {
      return reply(helpers, cors, { ok: false, message: 'Field vouchers harus berupa array.' }, 400);
    }
    const rows = body.vouchers.slice(0, 2000);
    const result = await service.importVouchers(rows, body.batch);
    return reply(helpers, cors, { ok: true, ...result });
  }

  if (pathname === `${PREFIX}/admin/overview` && method === 'GET') {
    const gate = adminGate(req, cfg, helpers, cors);
    if (gate) return gate;
    if (!allow(helpers, `hs:admin:read:${ip}`, 180, 60_000)) return tooMany(helpers, cors);
    return reply(helpers, cors, await service.getAdminOverview());
  }

  if (pathname === `${PREFIX}/admin/vouchers` && method === 'GET') {
    const gate = adminGate(req, cfg, helpers, cors);
    if (gate) return gate;
    if (!allow(helpers, `hs:admin:read:${ip}`, 180, 60_000)) return tooMany(helpers, cors);
    const result = await service.listVouchersAdmin({
      status: url.searchParams.get('status') || '',
      profile: url.searchParams.get('profile') || '',
      q: url.searchParams.get('q') || '',
      limit: url.searchParams.get('limit') || 200,
      offset: url.searchParams.get('offset') || 0,
    });
    return reply(helpers, cors, result);
  }

  if (pathname === `${PREFIX}/admin/vouchers` && method === 'POST') {
    const gate = adminGate(req, cfg, helpers, cors);
    if (gate) return gate;
    if (!allow(helpers, `hs:admin:write:${ip}`, 60, 60_000)) return tooMany(helpers, cors);
    let body;
    try {
      body = await helpers.readJson(req, 8 * 1024);
    } catch (error) {
      return reply(helpers, cors, { ok: false, message: error.message }, Number(error?.status) || 400);
    }
    helpers.auditLog?.('hotspot:admin:create_voucher', {
      ip,
      detail: { profile: String(body?.profile || ''), batch: String(body?.batch || 'manual') },
    });
    const result = await service.importVouchers(
      [{ code: body.code, profile: body.profile, price: body.price }],
      body.batch || 'manual',
    );
    if (!result.imported) {
      return reply(helpers, cors, { ok: false, message: 'Voucher tidak valid atau kode sudah ada.', ...result }, 409);
    }
    return reply(helpers, cors, { ok: true, ...result }, 201);
  }

  const voucherDelete = pathname.match(/^\/api\/hotspot\/admin\/vouchers\/([A-Za-z0-9_-]{3,64})$/);
  if (voucherDelete && method === 'DELETE') {
    const gate = adminGate(req, cfg, helpers, cors);
    if (gate) return gate;
    if (!allow(helpers, `hs:admin:write:${ip}`, 60, 60_000)) return tooMany(helpers, cors);
    helpers.auditLog?.('hotspot:admin:delete_voucher', {
      ip,
      detail: { codeSuffix: voucherDelete[1].slice(-4) },
    });
    const result = await service.deleteVoucher(voucherDelete[1]);
    if (!result.removed) {
      const status = result.reason === 'sold' ? 409 : 404;
      const message = result.reason === 'sold'
        ? 'Voucher sudah terjual dan tidak bisa dihapus.'
        : 'Voucher tidak ditemukan.';
      return reply(helpers, cors, { ok: false, message }, status);
    }
    return reply(helpers, cors, { ok: true, ...result });
  }

  if (pathname === `${PREFIX}/admin/orders` && method === 'GET') {
    const gate = adminGate(req, cfg, helpers, cors);
    if (gate) return gate;
    if (!allow(helpers, `hs:admin:read:${ip}`, 180, 60_000)) return tooMany(helpers, cors);
    const result = await service.listOrdersAdmin({
      status: url.searchParams.get('status') || '',
      q: url.searchParams.get('q') || '',
      limit: url.searchParams.get('limit') || 100,
      offset: url.searchParams.get('offset') || 0,
    });
    return reply(helpers, cors, result);
  }

  if (pathname === `${PREFIX}/admin/export` && method === 'GET') {
    const gate = adminGate(req, cfg, helpers, cors);
    if (gate) return gate;
    if (!allow(helpers, `hs:admin:read:${ip}`, 180, 60_000)) return tooMany(helpers, cors);
    const csv = await service.exportVouchersCsv({ status: url.searchParams.get('status') || '' });
    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="voucher-hotspot.csv"',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        ...cors,
      },
    });
  }

  const assignMatch = pathname.match(/^\/api\/hotspot\/admin\/orders\/(HS-[A-Za-z0-9-]{4,64})\/assign$/);
  if (assignMatch && method === 'POST') {
    const gate = adminGate(req, cfg, helpers, cors);
    if (gate) return gate;
    if (!allow(helpers, `hs:admin:assign:${ip}`, 30, 60_000)) return tooMany(helpers, cors);
    helpers.auditLog?.('hotspot:admin:assign_order', {
      ip,
      detail: { orderId: assignMatch[1] },
    });
    const result = await service.assignOrderAdmin(assignMatch[1]);
    if (!result.ok) return reply(helpers, cors, { ok: false, message: result.message }, result.status || 400);
    return reply(helpers, cors, { ok: true, order: result.order });
  }

  const mockMatch = pathname.match(/^\/api\/hotspot\/dev\/mock-pay\/(HS-[A-Za-z0-9-]{4,64})$/);
  if (mockMatch && method === 'POST') {
    const gate = adminGate(req, cfg, helpers, cors);
    if (gate) return gate;
    if (!isMockMode()) {
      return reply(helpers, cors, { ok: false, message: 'Mode mock tidak aktif.' }, 404);
    }
    const result = await service.markMockPaid(mockMatch[1]);
    if (!result.ok) {
      return reply(helpers, cors, { ok: false, message: result.message }, result.status || 400);
    }
    return reply(helpers, cors, { ok: true, order: result.order });
  }

  return reply(helpers, cors, { ok: false, message: 'Endpoint hotspot tidak ditemukan.' }, 404);
}
