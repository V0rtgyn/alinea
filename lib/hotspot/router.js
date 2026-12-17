import crypto from 'node:crypto';
import { hotspotConfig } from './config.js';
import * as service from './service.js';
import { isMockMode } from './tristanpay.js';

const PREFIX = '/api/hotspot';
const ORDER_ID = /^HS-[A-Za-z0-9-]{4,64}$/;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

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

function reply(helpers, cors, data, status = 200) {
  return helpers.json(data, status, cors);
}

function tooMany(helpers, cors) {
  return reply(helpers, cors, { ok: false, message: 'Terlalu banyak permintaan. Coba lagi nanti.' }, 429);
}

function adminAuthorized(req, token) {
  const header = String(req.headers.get('authorization') || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const given = Buffer.from(match[1].trim(), 'utf8');
  const expected = Buffer.from(token, 'utf8');
  if (given.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(given, expected);
  } catch {
    return false;
  }
}

// Endpoint admin non-aktif (404) bila token belum diatur.
function adminGate(req, cfg, helpers, cors) {
  if (!cfg.adminToken) {
    return reply(helpers, cors, { ok: false, message: 'Endpoint tidak ditemukan.' }, 404);
  }
  if (!adminAuthorized(req, cfg.adminToken)) {
    return reply(helpers, cors, { ok: false, message: 'Tidak diizinkan.' }, 401);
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
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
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

  if (!cfg.enabled) {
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
    let body;
    try {
      body = await helpers.readJson(req, 256 * 1024);
    } catch (error) {
      return reply(helpers, cors, { ok: false, message: error.message }, Number(error?.status) || 400);
    }
    if (!Array.isArray(body.vouchers)) {
      return reply(helpers, cors, { ok: false, message: 'Field vouchers harus berupa array.' }, 400);
    }
    const rows = body.vouchers.slice(0, 2000);
    const result = await service.importVouchers(rows, body.batch);
    return reply(helpers, cors, { ok: true, ...result });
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
