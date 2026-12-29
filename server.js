import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { readSession, seal, sessionCookie, clearCookie } from './lib/session.js';
import {
  rlConfigured, validPhone, normalizePhone, rlLogin, rlDashboard, rlInvoices, rlInvoice,
  rlPayInvoice, rlInvoiceStatus, rlTickets, rlTicket, rlCreateTicket, rlReplyTicket, rlCloseTicket, rlWifi,
} from './lib/rlradius.js';
import { searchAreas, checkPoint, coverageMeta } from './lib/coverage.js';
import { getLookingGlass } from './lib/looking-glass.js';
import { handleHotspotApi } from './lib/hotspot/router.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const ADMIN_DIR = path.join(PUBLIC_DIR, 'hotspot-admin');
const HOTSPOT_ADMIN_HOST = String(process.env.HOTSPOT_ADMIN_HOST || 'voucher.alineanetwork.id').toLowerCase();
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
// ADMIN_WHATSAPP: nomor WhatsApp admin. Tidak ada hardcoded fallback — kosong bila tidak diatur via env.
const ADMIN_WA = String(process.env.ADMIN_WHATSAPP || '').replace(/\D+/g, '');

// TRUSTED_PROXY_IPS: daftar IP proxy tepercaya (comma-separated). Saat dikonfigurasi, header
// cf-connecting-ip / x-forwarded-for hanya dipercaya jika ada indikasi proxy. Kosong = mode default.
const TRUSTED_PROXY_IPS = String(process.env.TRUSTED_PROXY_IPS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// FORCE_SECURE_COOKIE: pasang flag Secure pada cookie sesi meski di belakang reverse proxy tanpa
// X-Forwarded-Proto: nil. 1/true/yes/on = aktif. Default aktif di produksi, tidak di sini.
const FORCE_SECURE_COOKIE = /^(1|true|yes|on)$/i.test(String(process.env.FORCE_SECURE_COOKIE || ''));

// Pembayaran: QRIS hanya bila gateway aktif di RLRadius. Default transfer bank.
const QRIS_ENABLED = /^(1|true|yes|on)$/i.test(String(process.env.PAYMENT_QRIS_ENABLED || ''));
// Rekening manual: "BANK|NOMOR|ATAS NAMA", pisahkan beberapa rekening dengan ';'
const BANK_ACCOUNTS = String(process.env.BANK_ACCOUNTS || '')
  .split(';')
  .map((raw) => raw.trim())
  .filter(Boolean)
  .map((raw) => {
    const [bank = '', number = '', holder = ''] = raw.split('|').map((part) => part.trim());
    return { bank, number, holder };
  })
  .filter((account) => account.bank && account.number);

const LEGAL_PAGES = {
  '/syarat-langganan': '/legal/syarat-langganan.html',
  '/kebijakan-privasi': '/legal/kebijakan-privasi.html',
  '/kebijakan-penggunaan-wajar': '/legal/kebijakan-penggunaan-wajar.html',
  '/hapus-akun': '/legal/hapus-akun.html',
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.pdf': 'application/pdf',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
  'Content-Security-Policy': [
    "default-src 'self'",
    "img-src 'self' data: blob: https://*.tile.openstreetmap.org https://tile.openstreetmap.org",
    "style-src 'self' 'unsafe-inline'",
    "script-src 'self' https://static.cloudflareinsights.com",
    "connect-src 'self' https://cloudflareinsights.com https://static.cloudflareinsights.com",
    "font-src 'self' data:",
    "frame-src https://maps.google.com https://www.google.com",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; '),
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
};

// Halaman hotspot boleh mengirim form login ke router MikroTik (origin berbeda),
// sementara halaman situs utama tetap form-action 'self'.
const HOTSPOT_HEADERS = {
  ...SECURITY_HEADERS,
  'Content-Security-Policy': SECURITY_HEADERS['Content-Security-Policy'].replace(
    "form-action 'self'",
    "form-action *",
  ),
};

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
      ...extra,
    },
  });
}

function html(body, status = 200) {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', ...SECURITY_HEADERS },
  });
}

async function readJson(req, limit = 16 * 1024) {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > limit) throw Object.assign(new Error('Payload terlalu besar.'), { status: 413 });
  if (!req.body) return {};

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
    chunks.push(value);
  }
  if (!received) return {};
  const text = new TextDecoder().decode(Buffer.concat(chunks.map((c) => Buffer.from(c))));
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch {
    throw Object.assign(new Error('Body JSON tidak valid.'), { status: 400 });
  }
}

export function clientIp(req) {
  const cf = String(req.headers.get('cf-connecting-ip') || '').trim();
  const xff = req.headers.get('x-forwarded-for');
  const firstXff = xff ? xff.split(',')[0].trim() : '';
  const hasProxyIndicator = Boolean(cf) || Boolean(firstXff);

  // Jika trusted proxy dikonfigurasi dan tidak ada indikasi proxy, jangan percayai header
  // yang disuplai klien (hindari spoofing cf-connecting-ip / x-forwarded-for).
  if (TRUSTED_PROXY_IPS.length > 0 && !hasProxyIndicator) return 'local';

  if (cf && /^[0-9a-fA-F:.]{3,45}$/.test(cf)) return cf;
  if (firstXff && /^[0-9a-fA-F:.]{3,45}$/.test(firstXff)) return firstXff;
  return 'local';
}

function auditLog(action, details = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    action,
    ip: details.ip || 'local',
    detail: details.detail || {},
  };
  console.error('[audit]', JSON.stringify(entry));
}

const buckets = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset <= now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return true;
  }
  b.count += 1;
  return b.count <= max;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of buckets) if (v.reset <= now) buckets.delete(k);
}, 60_000).unref?.();

function sameOrigin(req) {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  try {
    const o = new URL(origin);
    const host = req.headers.get('host') || '';
    if (o.host === host) return true;
    if ((o.hostname === 'localhost' || o.hostname === '127.0.0.1') && /localhost|127\.0\.0\.1/.test(host)) return true;
    return false;
  } catch {
    return false;
  }
}

function isSecure(req, url) {
  return req.headers.get('x-forwarded-proto') === 'https' || url.protocol === 'https:';
}

function filterPhone(raw) {
  return validPhone(raw);
}

async function appendLead(entry) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.appendFile(path.join(DATA_DIR, 'leads.jsonl'), JSON.stringify(entry) + '\n', 'utf8');
}

function publicServiceData(dashboard) {
  const pelanggan = dashboard?.pelanggan || {};
  const layanans = Array.isArray(dashboard?.layanans) ? dashboard.layanans : [];
  return {
    pelanggan: {
      id: String(pelanggan.id || ''),
      nama: String(pelanggan.namapelanggan || ''),
      phone: String(pelanggan.phone || ''),
    },
    informasi: String(dashboard?.informasi || ''),
    layanans: layanans.map((s) => ({
      nolayanan: String(s.nolayanan || ''),
      paket: String(s.namaprofile || ''),
      harga: Number(s.harga || 0),
      online: Boolean(s.online),
      alamat: String(s.alamatpemasangan || ''),
      tglisolir: s.tglisolir || null,
    })),
    tagihan: {
      total: Number(dashboard?.total_tagihan_unpaid || 0),
      jumlah: Number(dashboard?.jumlah_tagihan_unpaid || 0),
      items: (Array.isArray(dashboard?.invoices_unpaid) ? dashboard.invoices_unpaid : []).map((i) => ({
        invoice: String(i.invoice || ''),
        nolayanan: String(i.nolayanan || ''),
        tglterbit: i.tglterbit || null,
        tgltempo: i.tgltempo || null,
        total: Number(i.total || 0),
      })),
    },
    tiket: {
      terbuka: Number(dashboard?.jumlah_tiket_belum_close || 0),
      recent: Array.isArray(dashboard?.recent_tikets) ? dashboard.recent_tikets : [],
    },
    jumlahLayanan: Number(dashboard?.jumlah_layanan || layanans.length),
  };
}

function sessionFrom(req) {
  const s = readSession(req);
  if (!s || !s.t || !s.p) return null;
  return s;
}

export async function handleApi(req, url) {
  const { pathname } = url;
  const method = req.method.toUpperCase();
  const ip = clientIp(req);

  const rlFail = (req, url, res) => {
    const secure = isSecure(req, url) || FORCE_SECURE_COOKIE;
    if (res.code === 401 || res.code === 403) {
      return json(
        { ok: false, expired: true, message: 'Sesi berakhir. Silakan login kembali.' },
        401,
        { 'Set-Cookie': clearCookie(secure) },
      );
    }
    const outage = res.httpStatus === 0;
    return json(
      {
        ok: false,
        message: outage
          ? 'Layanan pelanggan sedang tidak dapat dihubungi. Coba beberapa saat lagi.'
          : res.message || 'Layanan pelanggan sedang bermasalah.',
      },
      outage ? 503 : 502,
    );
  };

  if (method === 'POST' && !sameOrigin(req)) {
    return json({ ok: false, message: 'Origin tidak diizinkan.' }, 403);
  }

  if (pathname === '/api/health' && method === 'GET') {
    return json({
      ok: true,
      service: 'alinea-network-web',
      time: new Date().toISOString(),
      rlradius: rlConfigured() ? 'configured' : 'missing',
      coverage: coverageMeta(),
    });
  }

  if (pathname === '/api/config' && method === 'GET') {
    return json({
      ok: true,
      adminWhatsapp: ADMIN_WA,
      qrisEnabled: QRIS_ENABLED,
      bankAccounts: BANK_ACCOUNTS,
      coverage: coverageMeta(),
      updatedAt: coverageMeta().updatedAt,
    });
  }

  if (pathname === '/api/coverage/map' && method === 'GET') {
    const { loadCoverage } = await import('./lib/coverage.js');
    const { pops, areas, updatedAt } = loadCoverage();
    return json({
      ok: true,
      updatedAt,
      pops: pops.map((p) => ({
        id: p.id, name: p.name, role: p.role, address: p.address,
        lat: p.lat, lng: p.lng, radiusKm: p.radiusKm, maxMbps: p.maxMbps, uplink: p.uplink,
      })),
      areas: areas.map((a) => ({
        name: a.name, kecamatan: a.kecamatan, lat: a.lat, lng: a.lng,
        status: a.status, maxMbps: a.maxMbps || null, eta: a.eta || null, note: a.note || null,
      })),
    });
  }

  if (pathname === '/api/looking-glass' && method === 'GET') {
    if (!rateLimit(`lg:${ip}`, 60, 60_000)) return json({ ok: false, message: 'Terlalu banyak permintaan.' }, 429);
    const data = await getLookingGlass(DATA_DIR);
    return json(data, 200, { 'Cache-Control': 'public, max-age=15, stale-while-revalidate=45' });
  }

  if (pathname === '/api/coverage' && method === 'GET') {
    const q = url.searchParams.get('q') || '';
    const featured = url.searchParams.get('featured');
    if (featured) {
      return json({ ok: true, areas: searchAreas('', 8), meta: coverageMeta() });
    }
    if (q.trim().length < 2) return json({ ok: true, areas: [], meta: coverageMeta() });
    if (!rateLimit(`cov:${ip}`, 80, 60_000)) return json({ ok: false, message: 'Terlalu banyak permintaan.' }, 429);
    return json({ ok: true, areas: searchAreas(q, 12), meta: coverageMeta() });
  }

  if (pathname === '/api/coverage/check' && method === 'GET') {
    const lat = Number(url.searchParams.get('lat'));
    const lng = Number(url.searchParams.get('lng'));
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return json({ ok: false, message: 'Koordinat tidak valid.' }, 400);
    }
    if (!rateLimit(`chk:${ip}`, 30, 60_000)) return json({ ok: false, message: 'Terlalu banyak permintaan.' }, 429);
    return json({ ok: true, result: checkPoint(lat, lng) });
  }

  if (pathname === '/api/coverage/request' && method === 'POST') {
    if (!rateLimit(`req:${ip}`, 6, 10 * 60_000)) return json({ ok: false, message: 'Terlalu banyak permintaan. Coba lagi nanti.' }, 429);
    const body = await readJson(req);
    const name = String(body.name || '').trim().slice(0, 80);
    const phone = filterPhone(body.phone);
    const address = String(body.address || '').trim().slice(0, 300);
    const area = String(body.area || '').trim().slice(0, 100);
    const note = String(body.note || '').trim().slice(0, 500);
    const lat = Number(body.lat);
    const lng = Number(body.lng);
    if (name.length < 2) return json({ ok: false, message: 'Nama minimal 2 karakter.' }, 400);
    if (!phone) return json({ ok: false, message: 'Nomor WhatsApp tidak valid.' }, 400);
    if (address.length < 5) return json({ ok: false, message: 'Alamat minimal 5 karakter.' }, 400);
    await appendLead({
      id: crypto.randomUUID(),
      type: 'coverage',
      name,
      phone,
      address,
      area,
      note,
      lat: Number.isFinite(lat) ? lat : null,
      lng: Number.isFinite(lng) ? lng : null,
      createdAt: new Date().toISOString(),
      ip,
      userAgent: String(req.headers.get('user-agent') || '').slice(0, 200),
    });
    return json({ ok: true, message: 'Permintaan survey diterima. Tim Alinea akan menghubungi Anda.' });
  }

  if (pathname === '/api/leads' && method === 'POST') {
    if (!rateLimit(`lead:${ip}`, 6, 10 * 60_000)) return json({ ok: false, message: 'Terlalu banyak permintaan. Coba lagi nanti.' }, 429);
    const body = await readJson(req);
    const name = String(body.name || '').trim().slice(0, 80);
    const phone = filterPhone(body.phone);
    const message = String(body.message || '').trim().slice(0, 1000);
    const topic = String(body.topic || 'umum').trim().slice(0, 60);
    if (name.length < 2) return json({ ok: false, message: 'Nama minimal 2 karakter.' }, 400);
    if (!phone) return json({ ok: false, message: 'Nomor WhatsApp tidak valid.' }, 400);
    if (message.length < 5) return json({ ok: false, message: 'Pesan minimal 5 karakter.' }, 400);
    await appendLead({
      id: crypto.randomUUID(),
      type: 'contact',
      topic,
      name,
      phone,
      message,
      createdAt: new Date().toISOString(),
      ip,
      userAgent: String(req.headers.get('user-agent') || '').slice(0, 200),
    });
    return json({ ok: true, message: 'Pesan terkirim. Tim Alinea akan menghubungi Anda.' });
  }

  // ---------------- Customer area (RLRadius) ----------------
  if (pathname === '/api/auth/login' && method === 'POST') {
    if (!rateLimit('login:all', 240, 15 * 60_000) || !rateLimit(`login:ip:${ip}`, 10, 15 * 60_000)) {
      return json({ ok: false, message: 'Terlalu banyak percobaan login. Coba lagi 15 menit lagi.' }, 429);
    }
    const body = await readJson(req);
    const phone = filterPhone(body.phone);
    const password = String(body.password || '').slice(0, 128);
    if (!phone) return json({ ok: false, message: 'Masukkan nomor WhatsApp yang terdaftar.' }, 400);
    if (!rateLimit(`login:phone:${phone}`, 8, 15 * 60_000)) {
      return json({ ok: false, message: 'Terlalu banyak percobaan untuk nomor ini. Coba lagi 15 menit lagi.' }, 429);
    }
    if (!rlConfigured()) return json({ ok: false, message: 'Layanan pelanggan sedang dalam pemeliharaan.' }, 503);

    const result = await rlLogin(phone, password);
    if (!result.ok) {
      if (result.code === 401 || result.code === 404) {
        return json(
          { ok: false, message: 'Nomor tidak ditemukan atau data login belum sesuai.' },
          401,
        );
      }
      return rlFail(req, url, result);
    }
    const token = String(result.data?.token || '');
    const pelanggan = result.data?.pelanggan || {};
    if (!token) return json({ ok: false, message: 'Respons login tidak lengkap.' }, 502);

    const expiresAt = Number(result.data?.expires_at || 0);
    const ttl = expiresAt > 0 ? Math.min(Math.max(expiresAt - Math.floor(Date.now() / 1000), 300), 7 * 24 * 3600) : 7 * 24 * 3600;
    const cookie = sessionCookie(
      seal({ t: token, p: phone, n: String(pelanggan.namapelanggan || '').slice(0, 80) }, ttl),
      ttl,
      isSecure(req, url) || FORCE_SECURE_COOKIE,
    );

    return json(
      {
        ok: true,
        message: 'Login berhasil.',
        pelanggan: {
          id: String(pelanggan.id || ''),
          nama: String(pelanggan.namapelanggan || ''),
          phone: String(pelanggan.phone || phone),
        },
      },
      200,
      { 'Set-Cookie': cookie },
    );
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    return json({ ok: true }, 200, { 'Set-Cookie': clearCookie(isSecure(req, url) || FORCE_SECURE_COOKIE) });
  }

  if (pathname.startsWith('/api/me')) {
    const session = sessionFrom(req);
    if (!session) return json({ ok: false, message: 'Sesi berakhir. Silakan login kembali.' }, 401);
    const token = session.t;

    if (pathname === '/api/me' && method === 'GET') {
      const dash = await rlDashboard(token);
      if (!dash.ok) return rlFail(req, url, dash);
      return json({ ok: true, dashboard: publicServiceData(dash.data) });
    }

    if (pathname === '/api/me/invoices' && method === 'GET') {
      const res = await rlInvoices(token);
      if (!res.ok) return rlFail(req, url, res);
      const data = res.data || {};
      return json({
        ok: true,
        invoices: (Array.isArray(data.invoices) ? data.invoices : []).map((i) => ({
          invoice: String(i.invoice || ''),
          nolayanan: String(i.nolayanan || ''),
          tglterbit: i.tglterbit || null,
          tgltempo: i.tgltempo || null,
          total: Number(i.total || 0),
        })),
        total: Number(data.total || 0),
        count: Number(data.count || 0),
      });
    }

    const payMatch = pathname.match(/^\/api\/me\/invoices\/(\d{4,20})\/pay$/);
    if (payMatch && method === 'POST') {
      if (!rateLimit(`pay:${ip}`, 8, 10 * 60_000)) return json({ ok: false, message: 'Terlalu banyak permintaan pembayaran.' }, 429);
      const res = await rlPayInvoice(token, payMatch[1], 'QRIS');
      if (!res.ok) return rlFail(req, url, res);
      const d = res.data || {};
      return json({
        ok: true,
        payment: {
          invoice: String(d.invoice || payMatch[1]),
          channel: String(d.namachannel || 'QRIS'),
          paycode: d.paycode || null,
          qrString: d.qr_string || d.qrString || null,
          paymentUrl: d.payment_url || d.paymentUrl || null,
          expiredAt: d.payment_expired || d.expired_at || null,
          total: Number(d.total || 0),
          fee: Number(d.fee || 0),
        },
      });
    }

    const statusMatch = pathname.match(/^\/api\/me\/invoices\/(\d{4,20})\/status$/);
    if (statusMatch && method === 'GET') {
      const res = await rlInvoiceStatus(token, statusMatch[1]);
      if (!res.ok) return rlFail(req, url, res);
      return json({ ok: true, status: String(res.data?.status || 'UNPAID'), data: res.data || {} });
    }

    if (pathname === '/api/me/invoices/history' && method === 'GET') {
      const { rlInvoiceHistory } = await import('./lib/rlradius.js');
      const res = await rlInvoiceHistory(token);
      if (!res.ok) return rlFail(req, url, res);
      return json({ ok: true, history: res.data || {} });
    }

    if (pathname === '/api/me/tickets' && method === 'GET') {
      const res = await rlTickets(token);
      if (!res.ok) return rlFail(req, url, res);
      return json({ ok: true, tickets: Array.isArray(res.data) ? res.data : [] });
    }

    if (pathname === '/api/me/tickets' && method === 'POST') {
      if (!rateLimit(`ticket:${ip}`, 6, 30 * 60_000)) return json({ ok: false, message: 'Terlalu banyak tiket dibuat. Coba lagi nanti.' }, 429);
      const body = await readJson(req, 32 * 1024);
      const nolayanan = String(body.nolayanan || 'NONE').trim();
      const judul = String(body.judul || '').trim().slice(0, 120);
      const deskripsi = String(body.deskripsi || '').trim().slice(0, 1500);
      const prioritas = Number(body.prioritas || 2);
      const alamat = String(body.alamat || '').trim().slice(0, 300);
      const phone = filterPhone(body.phone) || session.p;
      if (judul.length < 5) return json({ ok: false, message: 'Judul minimal 5 karakter.' }, 400);
      if (deskripsi.length < 10) return json({ ok: false, message: 'Deskripsi minimal 10 karakter.' }, 400);
      if (!Number.isInteger(prioritas) || prioritas < 1 || prioritas > 4) return json({ ok: false, message: 'Prioritas tidak valid.' }, 400);
      if (!/^(\d{5,20}|NONE)$/.test(nolayanan)) return json({ ok: false, message: 'Nomor layanan tidak valid.' }, 400);
      const res = await rlCreateTicket(token, {
        nolayanan,
        prioritas,
        judul,
        deskripsi,
        phone,
        alamat,
      });
      if (!res.ok) return rlFail(req, url, res);
      return json({ ok: true, message: 'Tiket berhasil dibuat.', ticket: res.data || {} });
    }

    const ticketMatch = pathname.match(/^\/api\/me\/tickets\/(\d{1,12})$/);
    if (ticketMatch && method === 'GET') {
      const res = await rlTicket(token, ticketMatch[1]);
      if (!res.ok) return rlFail(req, url, res);
      return json({ ok: true, ticket: res.data || {} });
    }
    const replyMatch = pathname.match(/^\/api\/me\/tickets\/(\d{1,12})\/reply$/);
    if (replyMatch && method === 'POST') {
      const body = await readJson(req, 8 * 1024);
      const deskripsi = String(body.deskripsi || '').trim().slice(0, 1500);
      if (deskripsi.length < 2) return json({ ok: false, message: 'Balasan terlalu pendek.' }, 400);
      const res = await rlReplyTicket(token, replyMatch[1], deskripsi);
      if (!res.ok) return rlFail(req, url, res);
      return json({ ok: true, message: 'Balasan terkirim.' });
    }
    const closeMatch = pathname.match(/^\/api\/me\/tickets\/(\d{1,12})\/close$/);
    if (closeMatch && method === 'POST') {
      const res = await rlCloseTicket(token, closeMatch[1]);
      if (!res.ok) return rlFail(req, url, res);
      return json({ ok: true, message: 'Tiket ditutup.' });
    }

    if (pathname === '/api/me/wifi' && method === 'GET') {
      const res = await rlWifi(token);
      if (!res.ok) return rlFail(req, url, res);
      return json({ ok: true, wifi: Array.isArray(res.data) ? res.data : [] });
    }

    if (pathname === '/api/me/invoice' && method === 'GET') {
      const inv = url.searchParams.get('invoice') || '';
      if (!/^\d{4,20}$/.test(inv)) return json({ ok: false, message: 'Nomor invoice tidak valid.' }, 400);
      const res = await rlInvoice(token, inv);
      if (!res.ok) return rlFail(req, url, res);
      return json({ ok: true, invoice: res.data || {} });
    }

    return json({ ok: false, message: 'Endpoint tidak ditemukan.' }, 404);
  }

  return json({ ok: false, message: 'Endpoint tidak ditemukan.' }, 404);
}

async function assetVersion() {
  try {
    const [a, c] = await Promise.all([
      Bun.file(path.join(PUBLIC_DIR, 'assets', 'app.js')).lastModified,
      Bun.file(path.join(PUBLIC_DIR, 'assets', 'styles.css')).lastModified,
    ]);
    return `${Number(a).toString(36)}${Number(c).toString(36)}`;
  } catch {
    return '1';
  }
}

async function serveIndex() {
  const file = Bun.file(path.join(PUBLIC_DIR, 'index.html'));
  const version = await assetVersion();
  const html = (await file.text())
    .replaceAll('/assets/styles.css', `/assets/styles.css?v=${version}`)
    .replaceAll('/assets/app.js', `/assets/app.js?v=${version}`);
  return new Response(html, {
    headers: { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache', ...SECURITY_HEADERS },
  });
}

function requestHost(req) {
  return String(req.headers.get('host') || '')
    .toLowerCase()
    .replace(/:\d+$/, '')
    .replace(/\.$/, '');
}

function isAdminHost(req) {
  return requestHost(req) === HOTSPOT_ADMIN_HOST;
}

// Aset dashboard voucher. Mengembalikan null agar pemanggil lanjut ke static biasa.
async function serveAdminAsset(pathname) {
  let rel = pathname.startsWith('/hotspot-admin')
    ? pathname.slice('/hotspot-admin'.length)
    : pathname;
  if (!rel || rel === '/') rel = '/index.html';
  if (!path.extname(rel)) rel = '/index.html';
  const filePath = path.normalize(path.join(ADMIN_DIR, rel));
  if (!filePath.startsWith(ADMIN_DIR + path.sep)) {
    return new Response('Not Found', { status: 404, headers: SECURITY_HEADERS });
  }
  const file = Bun.file(filePath);
  if (!(await file.exists())) return null;
  const ext = path.extname(filePath).toLowerCase();
  return new Response(file, {
    headers: {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store, max-age=0',
      ...SECURITY_HEADERS,
    },
  });
}

async function serveStatic(url, req) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return new Response('Bad Request', { status: 400, headers: SECURITY_HEADERS });
  }
  if (pathname.includes('\0')) return new Response('Bad Request', { status: 400, headers: SECURITY_HEADERS });

  const adminHost = isAdminHost(req);
  if (pathname === '/hotspot-admin' || pathname.startsWith('/hotspot-admin/')) {
    if (pathname === '/hotspot-admin') {
      return new Response(null, {
        status: 308,
        headers: { Location: '/hotspot-admin/' + url.search, ...SECURITY_HEADERS },
      });
    }
    const adminRes = await serveAdminAsset(pathname);
    if (adminRes) return adminRes;
  } else if (adminHost) {
    const adminRes = await serveAdminAsset(pathname);
    if (adminRes) return adminRes;
  }
  // Aset hotspot dimuat relatif (./hotspot.css), jadi URL harus berakhiran slash.
  if (pathname === '/hotspot') {
    return new Response(null, {
      status: 308,
      headers: { Location: '/hotspot/' + url.search, ...SECURITY_HEADERS },
    });
  }
  if (LEGAL_PAGES[pathname]) pathname = LEGAL_PAGES[pathname];
  if (pathname === '/hotspot/') pathname = '/hotspot/index.html';
  if (pathname === '/' || pathname === '' || ['/pelanggan', '/coverage', '/paket', '/kontak'].includes(pathname)) {
    pathname = '/index.html';
  }
  if (pathname.endsWith('/')) pathname += 'index.html';
  const filePath = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) return new Response('Not Found', { status: 404, headers: SECURITY_HEADERS });
  const file = Bun.file(filePath);
  if (!(await file.exists())) {
    if (!path.extname(pathname)) return serveIndex();
    return new Response('Not Found', { status: 404, headers: SECURITY_HEADERS });
  }
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.html') {
    if (!pathname.startsWith('/legal/') && !pathname.startsWith('/hotspot/')) return serveIndex();
    const headers = pathname.startsWith('/hotspot/') ? HOTSPOT_HEADERS : SECURITY_HEADERS;
    return new Response(file, {
      headers: { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache', ...headers },
    });
  }
  const cache = pathname.startsWith('/vendor/') || pathname.startsWith('/assets/')
    ? 'public, max-age=3600, stale-while-revalidate=86400'
    : 'no-cache';
  return new Response(file, {
    headers: {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': cache,
      ...SECURITY_HEADERS,
    },
  });
}

export async function appFetch(req) {
  const url = new URL(req.url);
  try {
    if (url.pathname === '/api/hotspot' || url.pathname.startsWith('/api/hotspot/')) {
      const res = await handleHotspotApi(req, url, { json, readJson, rateLimit, clientIp, auditLog });
      if (res) return res;
    }
    if (url.pathname.startsWith('/api/')) {
      return await handleApi(req, url);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405, headers: SECURITY_HEADERS });
    }
    return await serveStatic(url, req);
  } catch (error) {
    const status = Number(error?.status) || 500;
    if (status >= 500) console.error('[server]', req.method, url.pathname, error?.stack || error);
    if (url.pathname.startsWith('/api/')) {
      return json({ ok: false, message: status >= 500 ? 'Terjadi kesalahan pada server.' : String(error.message) }, status);
    }
    return html('<!doctype html><meta charset="utf-8"><title>503</title><p>Layanan sedang sibuk. Coba lagi.</p>', status >= 500 ? 500 : status);
  }
}

if (import.meta.main) {
  const server = Bun.serve({
    hostname: HOST,
    port: PORT,
    fetch: appFetch,
  });

  console.log(`[alinea] listening on http://${HOST}:${server.port}`);
  console.log(`[alinea] RLRadius: ${rlConfigured() ? 'configured' : 'MISSING CREDENTIALS'}`);
}
