import crypto from 'node:crypto';
import { hotspotConfig } from './config.js';

const TIMEOUT_MS = 15000;
const WEBHOOK_TOLERANCE_MS = 5 * 60 * 1000;

// Penyimpanan pembayaran tiruan untuk TRISTANPAY_MODE=mock (hanya di memori).
const mockPayments = new Map();

function payConfig() {
  return hotspotConfig().payment;
}

export function isMockMode() {
  return payConfig().mode === 'mock';
}

function keyEnvironment(key) {
  const value = String(key || '');
  if (value.startsWith('tp_test_')) return 'sandbox';
  if (value.startsWith('tp_live_')) return 'live';
  return null;
}

/** Lingkungan aktif: dari prefix API key, fallback ke TRISTANPAY_MODE. */
export function activeEnvironment() {
  if (isMockMode()) return 'mock';
  return keyEnvironment(payConfig().apiKey) || (payConfig().mode === 'live' ? 'live' : 'sandbox');
}

export function providerConfigured() {
  if (isMockMode()) return true;
  return Boolean(payConfig().apiKey);
}

export function webhookConfigured() {
  if (isMockMode()) return true;
  return Boolean(payConfig().webhookSecret);
}

function toIso(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number' || /^\d+$/.test(String(value))) {
    const n = Number(value);
    // TristanPay memakai milidetik; terima juga detik unix.
    const ms = n > 10_000_000_000 ? n : n * 1000;
    const d = new Date(ms);
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function text(value, fallback = '') {
  if (value == null) return fallback;
  return String(value);
}

/** Normalisasi status provider ke status internal. */
export function normalizeStatus(value) {
  const status = text(value, 'pending').toLowerCase();
  if (status === 'paid') return 'PAID';
  if (status === 'expired') return 'EXPIRED';
  if (status === 'failed') return 'FAILED';
  if (status === 'refunded') return 'REFUNDED';
  if (status === 'cancelled' || status === 'canceled') return 'FAILED';
  // initializing, pending, exception: masih berjalan.
  return 'PENDING';
}

function normalize(data, fallback = {}) {
  const d = data && typeof data === 'object' ? data : {};
  const amount = num(d.amount, num(fallback.amount));
  return {
    reference: text(d.id, text(fallback.reference)),
    merchantRef: text(d.order_id, text(fallback.merchantRef)),
    environment: text(d.environment, activeEnvironment()),
    status: normalizeStatus(text(d.status, fallback.status || 'pending')),
    providerStatus: text(d.status, 'pending').toLowerCase(),
    amount,
    fee: num(d.fee),
    netAmount: num(d.net_amount, amount),
    qrString: d.qris_content || null,
    qrUrl: null,
    payUrl: d.checkout_url || d.payment_link || null,
    checkoutUrl: d.checkout_url || null,
    payCode: null,
    expiresAt: toIso(d.expires_at ?? fallback.expiresAt),
    paidAt: toIso(d.paid_at ?? fallback.paidAt),
    raw: d,
  };
}

function failure(message, httpStatus = 0, extra = {}) {
  return {
    ok: false,
    message: String(message || 'Pembayaran gagal dibuat.'),
    code: extra.code || null,
    reference: null,
    merchantRef: extra.merchantRef || null,
    environment: activeEnvironment(),
    status: null,
    providerStatus: null,
    amount: num(extra.amount),
    fee: 0,
    netAmount: 0,
    qrString: null,
    qrUrl: null,
    payUrl: null,
    checkoutUrl: null,
    payCode: null,
    expiresAt: null,
    paidAt: null,
    raw: extra.raw || {},
    httpStatus,
  };
}

async function request(pathname, options) {
  const cfg = payConfig();
  if (!cfg.apiKey) {
    return { error: 'Pembayaran belum dikonfigurasi.', code: 'NOT_CONFIGURED', httpStatus: 0 };
  }

  let res;
  try {
    res = await fetch(cfg.baseUrl + pathname, {
      ...options,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    const timeoutHit = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    return {
      error: timeoutHit ? 'Pembayaran tidak merespons tepat waktu.' : 'Gagal menghubungi layanan pembayaran.',
      code: timeoutHit ? 'TIMEOUT' : 'NETWORK',
      httpStatus: 0,
    };
  }

  let payload = {};
  try {
    payload = await res.json();
  } catch {
    payload = {};
  }

  const apiError = payload && payload.error && typeof payload.error === 'object' ? payload.error : null;
  if (!res.ok || (payload && payload.success === false)) {
    return {
      error: text(apiError?.message, `Layanan pembayaran menolak permintaan (HTTP ${res.status}).`),
      code: text(apiError?.code, `HTTP_${res.status}`),
      httpStatus: res.status,
      payload,
    };
  }
  return { httpStatus: res.status, payload };
}

/**
 * Buat transaksi QRIS. Selalu mengembalikan objek ternormalisasi;
 * tidak pernah melempar error.
 */
export async function createPayment({
  merchantRef,
  amount,
  customerName = '',
  customerEmail = '',
  customerPhone = '',
  description = '',
  callbackUrl = '',
  returnUrl = '',
  expiresAt,
  metadata,
} = {}) {
  const cfg = payConfig();
  const ref = text(merchantRef).slice(0, 100);
  const total = num(amount);

  if (isMockMode()) {
    const reference = `mock-${ref}`;
    mockPayments.set(reference, {
      reference,
      merchantRef: ref,
      status: 'PENDING',
      amount: total,
      paidAt: null,
      expiresAt: expiresAt || null,
    });
    return {
      ok: true,
      message: 'Pembayaran tiruan dibuat (mock).',
      code: null,
      reference,
      merchantRef: ref,
      environment: 'mock',
      status: 'PENDING',
      providerStatus: 'pending',
      amount: total,
      fee: 0,
      netAmount: total,
      qrString: null,
      qrUrl: null,
      payUrl: null,
      checkoutUrl: null,
      payCode: null,
      expiresAt: expiresAt || null,
      paidAt: null,
      raw: { mock: true },
      httpStatus: 200,
    };
  }

  if (!total) {
    return failure('Nominal pembayaran tidak valid.', 400, { merchantRef: ref });
  }
  if (total < cfg.minAmount || total > cfg.maxAmount) {
    return failure(
      `Nominal harus antara Rp${cfg.minAmount.toLocaleString('id-ID')} dan Rp${cfg.maxAmount.toLocaleString('id-ID')}.`,
      400,
      { merchantRef: ref, amount: total, code: 'INVALID_AMOUNT' },
    );
  }
  if (!providerConfigured()) {
    return failure('Pembayaran belum dikonfigurasi.', 0, { merchantRef: ref, amount: total });
  }

  const customer = { name: text(customerName, 'Pelanggan Hotspot') };
  const email = text(customerEmail).trim();
  if (/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email) && !email.includes('+')) {
    customer.email = email;
  }
  const phoneDigits = text(customerPhone).replace(/\D+/g, '');
  if (phoneDigits.length >= 8 && phoneDigits.length <= 16) customer.phone = phoneDigits;

  const body = {
    order_id: ref,
    amount: total,
    pay_method: cfg.payMethod || 'ID_QRIS',
    customer,
  };
  if (text(description)) body.description = text(description).slice(0, 200);
  if (text(callbackUrl)) body.callback_url = text(callbackUrl);
  if (text(returnUrl)) body.return_url = text(returnUrl);
  if (metadata && typeof metadata === 'object') body.metadata = metadata;

  const result = await request('/api/v1/payments', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-Api-Key': cfg.apiKey,
    },
    body: JSON.stringify(body),
  });

  if (result.error) {
    return failure(result.error, result.httpStatus || 0, {
      merchantRef: ref,
      amount: total,
      code: result.code,
      raw: result.payload || {},
    });
  }

  const data = normalize(result.payload?.data, { merchantRef: ref, amount: total, expiresAt });
  return {
    ok: true,
    message: result.payload?.message || 'Pembayaran dibuat.',
    code: null,
    ...data,
    httpStatus: result.httpStatus || 200,
  };
}

/** Detail transaksi; `idOrOrderId` menerima UUID transaksi atau order_id kita. */
export async function getTransactionDetail(idOrOrderId) {
  const ref = text(idOrOrderId);

  if (isMockMode()) {
    const entry = mockPayments.get(ref) || mockPayments.get(`mock-${ref}`);
    if (!entry) {
      return failure('Transaksi tiruan tidak ditemukan.', 404, { raw: { mock: true } });
    }
    return {
      ok: true,
      message: 'Detail transaksi tiruan.',
      code: null,
      reference: entry.reference,
      merchantRef: entry.merchantRef,
      environment: 'mock',
      status: entry.status,
      providerStatus: entry.status.toLowerCase(),
      amount: entry.amount,
      fee: 0,
      netAmount: entry.amount,
      qrString: null,
      qrUrl: null,
      payUrl: null,
      checkoutUrl: null,
      payCode: null,
      expiresAt: entry.expiresAt,
      paidAt: entry.paidAt,
      raw: { mock: true },
      httpStatus: 200,
    };
  }

  if (!providerConfigured()) {
    return failure('Pembayaran belum dikonfigurasi.', 0);
  }

  const result = await request(`/api/v1/payments/${encodeURIComponent(ref)}`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'X-Api-Key': payConfig().apiKey,
    },
  });

  if (result.error) {
    return failure(result.error, result.httpStatus || 0, { code: result.code, raw: result.payload || {} });
  }

  const data = normalize(result.payload?.data);
  return {
    ok: true,
    message: result.payload?.message || 'Detail transaksi.',
    code: null,
    ...data,
    httpStatus: result.httpStatus || 200,
  };
}

/**
 * Verifikasi webhook TristanPay.
 * signature = HMAC-SHA256(timestamp + rawBody) dalam hex, memakai webhook secret.
 * Timestamp wajib ada dan tidak lebih tua dari 5 menit (anti-replay).
 */
export function verifyWebhook(rawBody, { signature, timestamp, now = Date.now() } = {}) {
  const cfg = payConfig();
  if (!cfg.webhookSecret || !signature || !timestamp) return false;

  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  const drift = Math.abs(now - ts);
  if (drift > WEBHOOK_TOLERANCE_MS) return false;

  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody ?? ''), 'utf8');
  if (!body.length) return false;

  let given;
  try {
    given = Buffer.from(String(signature).trim(), 'hex');
  } catch {
    return false;
  }
  if (given.length !== 32) return false;

  const expected = crypto
    .createHmac('sha256', cfg.webhookSecret)
    .update(Buffer.from(String(ts), 'utf8'))
    .update(body)
    .digest();

  try {
    return crypto.timingSafeEqual(given, expected);
  } catch {
    return false;
  }
}

/** Tandai pembayaran tiruan sebagai lunas (khusus TRISTANPAY_MODE=mock). */
export function mockMarkPaid(reference) {
  if (!isMockMode()) return false;
  const ref = text(reference);
  const key = mockPayments.has(ref) ? ref : `mock-${ref}`;
  const entry = mockPayments.get(key);
  if (!entry) return false;
  entry.status = 'PAID';
  entry.paidAt = new Date().toISOString();
  return true;
}
