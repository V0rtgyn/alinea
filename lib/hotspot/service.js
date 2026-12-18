import crypto from 'node:crypto';
import { hotspotConfig } from './config.js';
import * as provider from './tristanpay.js';
import * as store from './store.js';
import * as whatsapp from './whatsapp.js';

const CHECK_COOLDOWN_MS = 8000;
const NEAR_EXPIRY_MS = 2 * 60 * 1000;

function normalizePhone(raw) {
  let digits = String(raw || '').replace(/\D+/g, '');
  if (digits.startsWith('620')) digits = '0' + digits.slice(3);
  else if (digits.startsWith('62')) digits = '0' + digits.slice(2);
  else if (digits.startsWith('8')) digits = '0' + digits;
  return digits;
}

function validPhone(raw) {
  const phone = normalizePhone(raw);
  return /^08\d{8,12}$/.test(phone) ? phone : null;
}

function cleanName(raw) {
  return String(raw || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

function makeOrderId() {
  const time = Date.now().toString(36);
  const rand = crypto.randomBytes(6).toString('hex');
  return `HS-${time}-${rand}`;
}

function asIso(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number' || /^\d+$/.test(String(value))) {
    const n = Number(value);
    const d = new Date(n > 10_000_000_000 ? n : n * 1000);
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

function orderMessage(order) {
  switch (order.status) {
    case 'PAID':
      if (order.fulfillment === 'awaiting_stock') {
        return 'Pembayaran berhasil. Voucher sedang disiapkan admin, cek kembali sebentar lagi.';
      }
      return 'Pembayaran berhasil. Voucher Anda sudah aktif.';
    case 'EXPIRED':
      return 'Pembayaran kedaluwarsa. Silakan buat pesanan baru.';
    case 'FAILED':
      return 'Pembayaran gagal. Silakan coba lagi.';
    default:
      return 'Menunggu pembayaran. Scan QRIS sebelum batas waktu.';
  }
}

function rupiah(value) {
  return 'Rp' + (Number(value) || 0).toLocaleString('id-ID');
}

function paidMessage(order) {
  const cfg = hotspotConfig();
  const codes = Array.isArray(order.voucherCodes) ? order.voucherCodes : [];
  const lines = [
    '*Pembayaran diterima — Alinea Network*',
    '',
    `Paket: ${order.packageName || order.packageId || '-'}`,
    `Nominal: ${rupiah(order.amount)}`,
    `ID pesanan: ${order.id}`,
    '',
    `*Kode voucher (${codes.length}):*`,
    ...codes.map((code, index) => `${index + 1}. ${code}`),
    '',
    'Cara pakai:',
    '1. Sambungkan perangkat ke WiFi Alinea.',
    '2. Buka halaman login hotspot.',
    '3. Masukkan satu kode voucher di atas.',
    '',
    'Simpan pesan ini. Masa aktif dihitung sejak login pertama.',
  ];
  if (cfg.brand?.whatsapp) {
    lines.push('', `Bantuan: https://wa.me/${cfg.brand.whatsapp}`);
  }
  return lines.join('\n');
}

/**
 * Kirim kode voucher lewat WhatsApp sekali per order.
 * Maksimal 3 percobaan dengan jeda 60 detik; kegagalan tidak mengganggu pembayaran.
 */
async function notifyPaidOrder(order) {
  if (!order) return order;
  const updated = order.status ? order : await store.getOrder(order.id);
  if (!updated || String(updated.status).toUpperCase() !== 'PAID') return updated || order;
  if (!whatsapp.whatsappConfigured()) return updated;
  if (updated.whatsappSentAt) return updated;

  const codes = Array.isArray(updated.voucherCodes) && updated.voucherCodes.length
    ? updated.voucherCodes
    : updated.voucherCode
      ? [updated.voucherCode]
      : [];
  if (!codes.length) return updated;
  if (!updated.customerPhone) return updated;

  const attempts = Number(updated.whatsappAttempts || 0);
  if (attempts >= 3) return updated;
  const lastAttempt = Date.parse(updated.whatsappAttemptAt || '');
  if (Number.isFinite(lastAttempt) && Date.now() - lastAttempt < 60_000) return updated;

  const result = await whatsapp.sendMessage(updated.customerPhone, paidMessage({ ...updated, voucherCodes: codes }));
  const now = new Date().toISOString();
  const patch = {
    whatsappAttempts: attempts + 1,
    whatsappAttemptAt: now,
    whatsappStatus: result.ok ? 'sent' : 'failed',
    whatsappError: result.ok ? null : String(result.message || '').slice(0, 200),
  };
  if (result.ok) patch.whatsappSentAt = now;
  return (await store.updateOrder(updated.id, patch)) || updated;
}

function queueNotify(order) {
  if (!order) return;
  notifyPaidOrder(order).catch((error) => {
    console.warn('[hotspot] gagal mengirim WhatsApp:', error?.message || error);
  });
}

/** Bentuk order yang aman dikirim ke publik (tanpa data internal provider). */
function publicOrder(order) {  return {
    id: order.id,
    status: order.status,
    amount: Number(order.amount) || 0,
    unitPrice: Number(order.unitPrice) || 0,
    quantity: Math.max(1, Math.floor(Number(order.quantity) || 1)),
    packageId: order.packageId || null,
    packageName: order.packageName || '',
    expiresAt: order.expiresAt || null,
    createdAt: order.createdAt || null,
    paidAt: order.paidAt || null,
    voucherCode: order.voucherCode || null,
    voucherCodes: Array.isArray(order.voucherCodes) && order.voucherCodes.length
      ? order.voucherCodes
      : order.voucherCode
        ? [order.voucherCode]
        : [],
    qrString: order.qrString || null,
    qrImageUrl: `/api/hotspot/orders/${encodeURIComponent(order.id)}/qr`,
    payUrl: order.payUrl || null,
    message: orderMessage(order),
    fulfillment: order.fulfillment || null,
  };
}

export async function getConfigPayload() {
  const cfg = hotspotConfig();
  const [packages, counts] = await Promise.all([store.listPackages(), store.getStockCounts()]);
  return {
    ok: true,
    brand: {
      name: cfg.brand.name,
      tagline: cfg.brand.tagline,
      whatsapp: cfg.brand.whatsapp,
    },
    packages: packages
      .filter((pkg) => pkg && pkg.active !== false)
      .map((pkg) => {
        const quantity = Math.max(1, Math.floor(Number(pkg.quantity) || 1));
        const unitPrice = Number(pkg.unitPrice) || Math.round((Number(pkg.price) || 0) / quantity);
        const vouchers = counts.byProfile[String(pkg.profile || '').toUpperCase()] || 0;
        return {
          id: String(pkg.id),
          name: String(pkg.name || ''),
          price: Number(pkg.price) || unitPrice * quantity,
          unitPrice,
          quantity,
          duration: String(pkg.duration || ''),
          quota: String(pkg.quota || 'Unlimited'),
          description: String(pkg.description || ''),
          popular: Boolean(pkg.popular),
          stock: Math.floor(vouchers / quantity),
        };
      }),
    payment: {
      provider: 'tristanpay',
      channel: 'QRIS',
      mode: provider.activeEnvironment(),
      configured: provider.providerConfigured(),
      webhookConfigured: provider.webhookConfigured(),
    },
    serverTime: new Date().toISOString(),
  };
}

export async function createOrder({ packageId, name, phone } = {}, ip) {
  const cfg = hotspotConfig();
  if (!cfg.enabled) {
    return { ok: false, status: 503, message: 'Portal hotspot sedang tidak aktif.' };
  }

  const packages = await store.listPackages();
  const wanted = String(packageId || '').trim();
  const pkg = packages.find((p) => p && p.active !== false && String(p.id) === wanted);
  if (!pkg) {
    return { ok: false, status: 400, message: 'Paket tidak ditemukan atau sudah tidak aktif.' };
  }

  let customerName = cleanName(name);
  if (customerName.length < 2) customerName = 'Pelanggan Hotspot';

  let customerPhone = null;
  if (String(phone || '').trim()) {
    customerPhone = validPhone(phone);
    if (!customerPhone) {
      return { ok: false, status: 400, message: 'Nomor WhatsApp tidak valid.' };
    }
  }
  if (!customerPhone && whatsapp.whatsappConfigured()) {
    return {
      ok: false,
      status: 400,
      message: 'Nomor WhatsApp wajib diisi agar kode voucher bisa dikirim setelah pembayaran.',
    };
  }

  const quantity = Math.max(1, Math.floor(Number(pkg.quantity) || 1));
  const amount = Number(pkg.price) || 0;
  const unitPrice = Number(pkg.unitPrice) || Math.round(amount / quantity);
  if (amount < 1 || unitPrice < 1) {
    return { ok: false, status: 400, message: 'Harga paket tidak valid.' };
  }
  const pay = cfg.payment;
  if (!provider.isMockMode() && (amount < pay.minAmount || amount > pay.maxAmount)) {
    return {
      ok: false,
      status: 400,
      message: `Nominal paket harus antara Rp${pay.minAmount.toLocaleString('id-ID')} dan Rp${pay.maxAmount.toLocaleString('id-ID')}.`,
    };
  }

  // Jangan menagih pembeli bila voucher untuk profil ini sudah habis atau
  // sedang dipesan pembeli lain (order PENDING yang belum kedaluwarsa).
  const stock = await store.getStockCounts();
  const profileKey = String(pkg.profile || '').toUpperCase();
  const available = Number(stock.byProfile?.[profileKey] || 0);
  const nowMs = Date.now();
  const pending = (await store.listOrders())
    .filter(
      (o) =>
        o &&
        String(o.status).toUpperCase() === 'PENDING' &&
        String(o.packageId) === String(pkg.id) &&
        (!o.expiresAt || Date.parse(o.expiresAt) > nowMs),
    )
    .reduce((sum, o) => sum + Math.max(1, Math.floor(Number(o.quantity) || 1)), 0);
  if (available - pending < quantity) {
    return {
      ok: false,
      status: 409,
      message: 'Stok voucher paket ini sedang habis. Silakan pilih paket lain.',
    };
  }

  const id = makeOrderId();
  const now = new Date();
  const expires = new Date(now.getTime() + cfg.orderTtlMin * 60_000);

  const created = await provider.createPayment({
    merchantRef: id,
    amount,
    customerName,
    customerEmail: customerPhone ? `hotspot${customerPhone.replace(/\D+/g, '')}@alineanetwork.id` : '',
    customerPhone: customerPhone ? customerPhone.replace(/\D+/g, '') : '',
    description: `Voucher ${pkg.name}` + (quantity > 1 ? ` (${quantity} kode)` : ''),
    callbackUrl: `${cfg.publicUrl}/api/hotspot/payment/callback`,
    returnUrl: `${cfg.publicUrl}/hotspot`,
    expiresAt: expires.toISOString(),
    metadata: { packageId: String(pkg.id), quantity },
  });

  if (!created.ok) {
    const providerStatus = Number(created.httpStatus) || 0;
    const status = /konfigurasi/i.test(created.message)
      ? 503
      : providerStatus >= 400 && providerStatus < 500
        ? 400
        : 502;
    return { ok: false, status, message: created.message || 'Pembayaran gagal dibuat.' };
  }

  const order = await store.createLocalOrder({
    id,
    packageId: String(pkg.id),
    packageName: String(pkg.name || ''),
    packageProfile: String(pkg.profile || ''),
    amount,
    unitPrice,
    quantity,
    status: 'PENDING',
    provider: 'tristanpay',
    providerRef: created.reference || null,
    merchantRef: created.merchantRef || id,
    qrString: created.qrString || null,
    qrUrl: created.qrUrl || null,
    payUrl: created.payUrl || created.checkoutUrl || null,
    payCode: created.payCode || null,
    expiresAt: created.expiresAt || expires.toISOString(),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    paidAt: null,
    voucherCode: null,
    voucherCodes: [],
    fulfillment: null,
    customerName,
    customerPhone,
    ip: String(ip || '').slice(0, 64),
    lastCheckedAt: null,
  });

  return { ok: true, status: 201, order: publicOrder(order) };
}

/** Rekonsiliasi order PENDING dengan penyedia pembayaran, throttle 8 detik. */
async function reconcile(order) {
  if (!order || order.status !== 'PENDING') return order;
  const lookup = order.providerRef || order.id;
  if (!lookup) return order;

  const last = Date.parse(order.lastCheckedAt || '');
  const expiry = Date.parse(order.expiresAt || '');
  const nearExpiry = Number.isFinite(expiry) && expiry - Date.now() < NEAR_EXPIRY_MS;
  if (Number.isFinite(last) && Date.now() - last < CHECK_COOLDOWN_MS && !nearExpiry) {
    return order;
  }

  const detail = await provider.getTransactionDetail(lookup);
  await store.updateOrder(order.id, { lastCheckedAt: new Date().toISOString() });
  if (!detail.ok) return order;

  const status = String(detail.status || '').toUpperCase();
  if (status === 'PAID') {
    const paid = await store.markOrderPaid(order.id, {
      providerRef: detail.reference || order.providerRef,
      paidAt: detail.paidAt || undefined,
    });
    if (paid) queueNotify(paid);
    return paid || order;
  }
  if (status === 'EXPIRED' || status === 'FAILED') {
    const updated = await store.updateOrder(order.id, { status });
    return updated || order;
  }
  return order;
}

export async function getOrderPublic(id) {
  let order = await store.getOrder(id);
  if (!order) return { ok: false, status: 404, message: 'Pesanan tidak ditemukan.' };

  if (order.status === 'PENDING') {
    order = await reconcile(order);
    if (order.status === 'PENDING') {
      const expiry = Date.parse(order.expiresAt || '');
      if (Number.isFinite(expiry) && expiry <= Date.now()) {
        order = (await store.updateOrder(order.id, { status: 'EXPIRED' })) || order;
      }
    }
  }

  return { ok: true, order: publicOrder(order) };
}

/** Proses webhook TristanPay; idempoten dan aman untuk order tak dikenal. */
export async function handleWebhook(rawBody, { signature, timestamp } = {}) {
  if (!provider.verifyWebhook(rawBody, { signature, timestamp })) {
    return { ok: false, httpStatus: 401, message: 'Tanda tangan webhook tidak valid.' };
  }

  let payload;
  try {
    const text = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody || '');
    payload = JSON.parse(text);
  } catch {
    return { ok: false, httpStatus: 400, message: 'Body webhook tidak valid.' };
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, httpStatus: 400, message: 'Body webhook tidak valid.' };
  }

  const event = String(payload.event || '').toLowerCase();
  const data = payload.data && typeof payload.data === 'object' ? payload.data : payload;

  // Jangan pernah memproses event sandbox sebagai pembayaran live (dan sebaliknya).
  // Pada mode mock, terima semua lingkungan agar mudah diuji lokal.
  const environment = String(payload.environment || data.environment || '').toLowerCase();
  const expected = provider.activeEnvironment();
  if (
    expected !== 'mock' &&
    (environment === 'sandbox' || environment === 'live') &&
    environment !== expected
  ) {
    console.warn('[hotspot] webhook dari lingkungan lain diabaikan:', environment, '≠', expected);
    return { ok: true, httpStatus: 200, message: 'Webhook dari lingkungan lain diabaikan.' };
  }

  const merchantRef = String(data.order_id || '').trim();
  const providerRef = String(data.id || '').trim();
  const orders = await store.listOrders();
  const found = orders.find(
    (o) =>
      (merchantRef && (o.merchantRef === merchantRef || o.id === merchantRef)) ||
      (providerRef && (o.providerRef === providerRef || o.id === providerRef)),
  );

  if (!found) {
    console.warn('[hotspot] webhook untuk order tidak dikenal:', merchantRef || providerRef || '(kosong)');
    return { ok: true, httpStatus: 200, message: 'Webhook diterima.' };
  }

  const paidAmount = Number(data.amount);
  if (Number.isFinite(paidAmount) && paidAmount !== Number(found.amount)) {
    console.warn('[hotspot] nominal webhook tidak cocok untuk', found.id, paidAmount, '≠', found.amount);
    return { ok: true, httpStatus: 200, message: 'Nominal tidak cocok; webhook diabaikan.' };
  }

  const status = event.endsWith('.paid')
    ? 'PAID'
    : event.endsWith('.expired')
      ? 'EXPIRED'
      : event.endsWith('.failed')
        ? 'FAILED'
        : provider.normalizeStatus(data.status);

  if (status === 'PAID') {
    const paid = await store.markOrderPaid(found.id, {
      providerRef: providerRef || found.providerRef,
      paidAt: asIso(data.paid_at) || undefined,
    });
    queueNotify(paid || found);
    return { ok: true, httpStatus: 200, message: 'Pembayaran dikonfirmasi.' };
  }
  if (status === 'EXPIRED' || status === 'FAILED') {
    // Webhook terlambat tidak boleh menurunkan order yang sudah lunas.
    if (String(found.status).toUpperCase() === 'PAID') {
      return { ok: true, httpStatus: 200, message: 'Webhook diterima; pesanan sudah lunas.' };
    }
    await store.updateOrder(found.id, { status });
    return { ok: true, httpStatus: 200, message: `Status pesanan diperbarui menjadi ${status}.` };
  }
  if (status === 'REFUNDED') {
    // Refund tidak mengubah kepemilikan voucher yang sudah dipakai.
    console.warn('[hotspot] order', found.id, 'di-refund oleh penyedia.');
    return { ok: true, httpStatus: 200, message: 'Refund diterima.' };
  }
  return { ok: true, httpStatus: 200, message: 'Webhook diterima.' };
}

/** URL QR yang tersimpan pada order (untuk proxy gambar, tanpa input pengguna). */
export async function getQrProxyTarget(id) {
  const order = await store.getOrder(id);
  if (!order || !order.qrUrl) return { ok: false, status: 404, message: 'QR tidak tersedia.' };
  try {
    const url = new URL(order.qrUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return { ok: false, status: 404, message: 'QR tidak tersedia.' };
    }
    return { ok: true, url: url.toString() };
  } catch {
    return { ok: false, status: 404, message: 'QR tidak tersedia.' };
  }
}

/** Tandai lunas secara manual; hanya tersedia pada TRISTANPAY_MODE=mock. */
export async function markMockPaid(id) {
  if (!provider.isMockMode()) {
    return { ok: false, status: 403, message: 'Mode mock tidak aktif.' };
  }
  const order = await store.getOrder(id);
  if (!order) return { ok: false, status: 404, message: 'Pesanan tidak ditemukan.' };

  const reference = order.providerRef || order.id;
  provider.mockMarkPaid(reference);
  const updated = await store.markOrderPaid(order.id, { providerRef: reference });
  if (!updated) return { ok: false, status: 404, message: 'Pesanan tidak ditemukan.' };
  const notified = await notifyPaidOrder(updated);
  return { ok: true, order: publicOrder(notified || updated) };
}

export async function getStockSummary() {
  const stats = await store.hotspotStats();
  return {
    ok: true,
    stock: stats.stock,
    byProfile: stats.stock.byProfile,
    pending: stats.orders.PENDING,
    awaiting: stats.orders.awaiting,
    orders: stats.orders,
  };
}

export async function importVouchers(rows, batch) {
  const result = await store.importVouchers(rows, batch);
  // Order PAID yang tadinya menunggu stok kini punya kode; kirim lewat WhatsApp.
  if (result && result.fulfilled > 0 && whatsapp.whatsappConfigured()) {
    const orders = await store.listOrders();
    for (const order of orders) {
      if (String(order.status).toUpperCase() !== 'PAID') continue;
      if (order.whatsappSentAt) continue;
      if (!Array.isArray(order.voucherCodes) || !order.voucherCodes.length) continue;
      queueNotify(order);
    }
  }
  return result;
}

export function deleteVoucher(code) {
  return store.deleteVoucher(code);
}

function adminVoucher(voucher) {
  return {
    code: String(voucher.code || ''),
    profile: String(voucher.profile || ''),
    status: String(voucher.status || 'available'),
    batch: voucher.batch || '',
    price: Number(voucher.price) || null,
    orderId: voucher.orderId || null,
    importedAt: voucher.importedAt || null,
    soldAt: voucher.soldAt || null,
  };
}

function adminOrder(order) {
  const codes = Array.isArray(order.voucherCodes) && order.voucherCodes.length
    ? order.voucherCodes
    : order.voucherCode
      ? [order.voucherCode]
      : [];
  return {
    id: order.id,
    status: String(order.status || '').toUpperCase(),
    fulfillment: order.fulfillment || null,
    packageId: order.packageId || null,
    packageName: order.packageName || '',
    quantity: Math.max(1, Math.floor(Number(order.quantity) || 1)),
    amount: Number(order.amount) || 0,
    voucherCode: order.voucherCode || null,
    voucherCodes: codes,
    customerName: order.customerName || '',
    customerPhone: order.customerPhone || null,
    createdAt: order.createdAt || null,
    paidAt: order.paidAt || null,
    expiresAt: order.expiresAt || null,
    ip: order.ip || null,
    merchantRef: order.merchantRef || null,
    providerRef: order.providerRef || null,
  };
}

/** Data ringkas untuk dashboard admin. */
export async function getAdminOverview() {
  const cfg = hotspotConfig();
  const [stats, packages] = await Promise.all([store.hotspotStats(), store.listPackages()]);
  return {
    ok: true,
    enabled: cfg.enabled,
    payment: {
      provider: 'tristanpay',
      mode: provider.activeEnvironment(),
      channel: 'QRIS',
      configured: provider.providerConfigured(),
      webhookConfigured: provider.webhookConfigured(),
    },
    stock: stats.stock,
    orders: stats.orders,
    packages: packages
      .filter((pkg) => pkg && typeof pkg === 'object')
      .map((pkg) => {
        const quantity = Math.max(1, Math.floor(Number(pkg.quantity) || 1));
        const unitPrice = Number(pkg.unitPrice) || Math.round((Number(pkg.price) || 0) / quantity);
        const vouchers = stats.stock.byProfile[String(pkg.profile || '').toUpperCase()] || 0;
        return {
          id: String(pkg.id || ''),
          name: String(pkg.name || ''),
          profile: String(pkg.profile || ''),
          active: pkg.active !== false,
          price: Number(pkg.price) || unitPrice * quantity,
          unitPrice,
          quantity,
          vouchers,
          sets: Math.floor(vouchers / quantity),
        };
      }),
    serverTime: new Date().toISOString(),
  };
}

/** Daftar voucher pool untuk admin (kode terlihat), dengan filter sederhana. */
export async function listVouchersAdmin({ status = '', profile = '', q = '', limit = 200, offset = 0 } = {}) {
  const [vouchers, packages] = await Promise.all([store.getVouchers(), store.listPackages()]);
  const wantedStatus = String(status || '').toLowerCase();
  const wantedProfile = String(profile || '').toUpperCase();
  const search = String(q || '').trim().toUpperCase();
  const max = Math.min(1000, Math.max(1, Math.floor(Number(limit) || 200)));
  const start = Math.max(0, Math.floor(Number(offset) || 0));

  const filtered = vouchers
    .filter((v) => v && typeof v === 'object')
    .filter((v) => !wantedStatus || String(v.status || '').toLowerCase() === wantedStatus)
    .filter((v) => !wantedProfile || String(v.profile || '').toUpperCase() === wantedProfile)
    .filter(
      (v) =>
        !search ||
        String(v.code || '').toUpperCase().includes(search) ||
        String(v.batch || '').toUpperCase().includes(search),
    )
    .sort((a, b) => String(b.importedAt || '').localeCompare(String(a.importedAt || '')));

  const counts = { total: filtered.length, available: 0, sold: 0 };
  for (const voucher of filtered) {
    if (voucher.status === 'sold') counts.sold += 1;
    else counts.available += 1;
  }

  return {
    ok: true,
    vouchers: filtered.slice(start, start + max).map(adminVoucher),
    counts,
    profiles: [...new Set(packages.map((pkg) => String(pkg.profile || '').toUpperCase()).filter(Boolean))],
    limit: max,
    offset: start,
  };
}

/** Daftar order untuk admin, terbaru lebih dulu. */
export async function listOrdersAdmin({ status = '', q = '', limit = 100, offset = 0 } = {}) {
  const orders = await store.listOrders();
  const wantedStatus = String(status || '').toUpperCase();
  const search = String(q || '').trim().toUpperCase();
  const max = Math.min(500, Math.max(1, Math.floor(Number(limit) || 100)));
  const start = Math.max(0, Math.floor(Number(offset) || 0));

  const filtered = orders
    .filter((o) => o && typeof o === 'object')
    .filter((o) => !wantedStatus || String(o.status || '').toUpperCase() === wantedStatus)
    .filter(
      (o) =>
        !search ||
        String(o.id || '').toUpperCase().includes(search) ||
        String(o.customerPhone || '').includes(search) ||
        String(o.customerName || '').toUpperCase().includes(search) ||
        String(o.merchantRef || '').toUpperCase().includes(search),
    )
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

  return {
    ok: true,
    orders: filtered.slice(start, start + max).map(adminOrder),
    total: filtered.length,
    limit: max,
    offset: start,
  };
}

/** Penuhi order yang masih menunggu stok (idempoten). */
export async function assignOrderAdmin(id) {
  const order = await store.assignVoucher(id);
  if (!order) return { ok: false, status: 404, message: 'Pesanan tidak ditemukan.' };
  return { ok: true, order: adminOrder(order) };
}

/** Ekspor CSV pool voucher (semua atau terfilter status). */
export async function exportVouchersCsv({ status = '' } = {}) {
  const vouchers = await store.getVouchers();
  const wantedStatus = String(status || '').toLowerCase();
  const header = ['code', 'profile', 'status', 'batch', 'price', 'order_id', 'imported_at', 'sold_at'];
  const rows = [header.join(',')];
  for (const v of vouchers) {
    if (!v || typeof v !== 'object') continue;
    if (wantedStatus && String(v.status || '').toLowerCase() !== wantedStatus) continue;
    rows.push(
      [
        v.code || '',
        v.profile || '',
        v.status || '',
        v.batch || '',
        v.price != null ? Number(v.price) : '',
        v.orderId || '',
        v.importedAt || '',
        v.soldAt || '',
      ]
        .map((value) => {
          const text = String(value);
          return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
        })
        .join(','),
    );
  }
  return rows.join('\n') + '\n';
}

export async function getHealth() {
  const cfg = hotspotConfig();
  const stats = await store.hotspotStats();
  return {
    ok: true,
    enabled: cfg.enabled,
    payment: {
      provider: 'tristanpay',
      mode: provider.activeEnvironment(),
      channel: 'QRIS',
      configured: provider.providerConfigured(),
      webhookConfigured: provider.webhookConfigured(),
    },
    whatsapp: {
      configured: whatsapp.whatsappConfigured(),
      gateway: cfg.whatsapp?.baseUrl || null,
    },
    stock: stats.stock.available,
    pending: stats.orders.PENDING,
  };
}
