import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { hotspotConfig } from './config.js';

const PACKAGES_SEED = [
  {
    id: '1jam',
    name: '1 Jam × 5',
    unitPrice: 2000,
    quantity: 5,
    price: 10000,
    profile: '1JAM',
    duration: '1 jam / voucher',
    quota: 'Unlimited',
    description: '5 kode voucher 1 jam. Cocok untuk browsing singkat dan cek pesan.',
    popular: false,
    active: true,
  },
  {
    id: '3jam',
    name: '3 Jam × 4',
    unitPrice: 3000,
    quantity: 4,
    price: 12000,
    profile: '3JAM',
    duration: '3 jam / voucher',
    quota: 'Unlimited',
    description: '4 kode voucher 3 jam. Paket hemat untuk kerja ringan dan media sosial.',
    popular: false,
    active: true,
  },
  {
    id: '1hari',
    name: '1 Hari × 2',
    unitPrice: 5000,
    quantity: 2,
    price: 10000,
    profile: '1HARI',
    duration: '24 jam / voucher',
    quota: 'Unlimited',
    description: '2 kode voucher 24 jam. Akses sehari penuh untuk belajar dan hiburan.',
    popular: true,
    active: true,
  },
  {
    id: '7hari',
    name: '7 Hari',
    unitPrice: 15000,
    quantity: 1,
    price: 15000,
    profile: '7HARI',
    duration: '7 hari',
    quota: 'Unlimited',
    description: 'Paket mingguan, paling pas untuk pemakaian rutin.',
    popular: false,
    active: true,
  },
];

let initPromise = null;
let chain = Promise.resolve();
const migratedDirs = new Set();

// --- Enkripsi at-rest untuk data sensitif -----------------------------

const SENSITIVE_VOUCHER_FIELDS = ['code'];
const SENSITIVE_ORDER_FIELDS = ['customerName', 'customerPhone', 'ip'];

/**
 * Resolusi kunci enkripsi. Prioritas: HOTSPOT_ENCRYPTION_SECRET ->
 * SESSION_SECRET -> fallback dengan peringatan (backward compatibility,
 * tidak aman untuk produksi).
 */
function getEncryptionSecret() {
  const secret =
    process.env.HOTSPOT_ENCRYPTION_SECRET ||
    process.env.SESSION_SECRET ||
    '';
  if (!secret) {
    console.warn(
      '[hotspot/store] HOTSPOT_ENCRYPTION_SECRET atau SESSION_SECRET belum diatur. Menggunakan kunci fallback (TIDAK AMAN untuk produksi).',
    );
    return 'alinea-hotspot-fallback-encryption-secret-do-not-use-in-production';
  }
  if (secret.length < 32) {
    console.warn(
      '[hotspot/store] Kunci enkripsi pendek dari 32 karakter. Gunakan secret minimal 32 karakter untuk keamanan optimal.',
    );
  }
  return secret;
}

function deriveKey(secret) {
  return crypto.createHash('sha256').update(String(secret)).digest();
}

/**
 * Enkripsi satu nilai dengan AES-256-GCM.
 * Output: base64url(iv || ciphertext || authTag)
 */
function encryptField(value, secret) {
  if (value === null || value === undefined || value === '') return value;
  const key = deriveKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(String(value), 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  const payload = Buffer.concat([iv, ciphertext, tag]);
  return payload.toString('base64url');
}

/**
 * Dekripsi hasil encryptField. Kembalikan null jika gagal.
 */
function decryptField(encryptedValue, secret) {
  if (
    encryptedValue === null ||
    encryptedValue === undefined ||
    encryptedValue === ''
  ) {
    return encryptedValue;
  }
  try {
    const key = deriveKey(secret);
    const payload = Buffer.from(encryptedValue, 'base64url');
    if (payload.length < 12 + 16) return null; // iv + auth tag minimum
    const iv = payload.subarray(0, 12);
    const tag = payload.subarray(payload.length - 16);
    const ciphertext = payload.subarray(12, payload.length - 16);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

function isAlreadyEncrypted(value, secret) {
  return decryptField(value, secret) !== null;
}

function encryptRecordField(record, field, secret) {
  const value = record[field];
  if (value === null || value === undefined || value === '') return;
  if (isAlreadyEncrypted(value, secret)) return; // sudah terenkripsi, lewati
  record[field] = encryptField(value, secret);
}

function decryptRecordField(record, field, secret) {
  const value = record[field];
  if (value === null || value === undefined || value === '') return record;
  const decrypted = decryptField(value, secret);
  if (decrypted !== null) record[field] = decrypted; // berhasil dekripsi
  // Jika gagal, biarkan apa adanya (plain text lama) untuk backward compat
  return record;
}

function sensitiveFieldsFor(name) {
  if (name === 'vouchers.json') return SENSITIVE_VOUCHER_FIELDS;
  if (name === 'orders.json') return SENSITIVE_ORDER_FIELDS;
  return [];
}

/**
 * Enkripsi field sensitif sebelum disimpan ke disk. Tidak mutasi data
 * asam yang ada di memori (deep clone terlebih dahulu).
 */
function encryptSensitiveBeforeWrite(name, data) {
  const fields = sensitiveFieldsFor(name);
  if (!fields.length || !Array.isArray(data)) return data;
  const secret = getEncryptionSecret();
  const copy = JSON.parse(JSON.stringify(data)); // deep clone
  for (const record of copy) {
    if (!record || typeof record !== 'object') continue;
    for (const field of fields) encryptRecordField(record, field, secret);
  }
  return copy;
}

/**
 * Dekripsi field sensitif setelah dibaca dari disk. Data plain text lama
 * yang gagal didekripsi dibiarkan apa adanya (backward compatibility).
 */
function decryptSensitiveAfterRead(name, data) {
  const fields = sensitiveFieldsFor(name);
  if (!fields.length || !Array.isArray(data)) return data;
  const secret = getEncryptionSecret();
  for (const record of data) {
    if (!record || typeof record !== 'object') continue;
    for (const field of fields) decryptRecordField(record, field, secret);
  }
  return data;
}

// ----------------------------------------------------------------------

function dataDir() {
  return hotspotConfig().dataDir;
}

function filePath(name) {
  return path.join(dataDir(), name);
}

// Semua mutasi dijalankan berurutan agar assignment voucher tetap atomik.
function serialize(task) {
  const run = chain.then(task, task);
  chain = run.then(() => undefined, () => undefined);
  return run;
}

async function writeAtomic(name, data) {
  await fs.mkdir(dataDir(), { recursive: true });
  const target = filePath(name);
  const tmp = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  const payload = encryptSensitiveBeforeWrite(name, data);
  await fs.writeFile(tmp, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  await fs.rename(tmp, target);
}

async function readArray(name) {
  try {
    const parsed = JSON.parse(await fs.readFile(filePath(name), 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return decryptSensitiveAfterRead(name, parsed);
  } catch {
    return [];
  }
}

async function ensureMigrated() {
  const dir = dataDir();
  if (migratedDirs.has(dir)) return;
  await migratePackages();
  migratedDirs.add(dir);
}

async function seedPackages() {
  let existing = null;
  try {
    existing = JSON.parse(await fs.readFile(filePath('packages.json'), 'utf8'));
  } catch {
    existing = null;
  }
  if (Array.isArray(existing) && existing.length > 0) return;
  await writeAtomic('packages.json', PACKAGES_SEED);
}

/**
 * Pastikan setiap paket punya `quantity` dan `unitPrice`, dan total `price`
 * memenuhi batas minimum gateway. Paket lama tanpa `quantity` otomatis
 * dijadikan bundel (mis. Rp2.000 -> 5 kode = Rp10.000).
 */
async function migratePackages() {
  const packages = await readArray('packages.json');
  if (!packages.length) return;
  const minAmount = Number(hotspotConfig().payment?.minAmount) || 0;
  let changed = false;
  const next = packages.map((pkg) => {
    if (!pkg || typeof pkg !== 'object') return pkg;
    const unit = Number(pkg.unitPrice) || Number(pkg.price) || 0;
    let quantity = Math.floor(Number(pkg.quantity));
    if (!(quantity >= 1)) {
      quantity = unit > 0 && minAmount > 0 ? Math.ceil(minAmount / unit) : 1;
    }
    quantity = Math.max(1, quantity);
    const price = unit * quantity;
    if (pkg.unitPrice !== unit || pkg.quantity !== quantity || pkg.price !== price) changed = true;
    return { ...pkg, unitPrice: unit, quantity, price };
  });
  if (changed) await writeAtomic('packages.json', next);
}

async function ensureArray(name) {
  try {
    await fs.access(filePath(name));
  } catch {
    await writeAtomic(name, []);
  }
}

/** Siapkan direktori dan snapshot JSON awal (idempoten). */
export function initHotspotStore() {
  if (!initPromise) {
    const task = (async () => {
      await fs.mkdir(dataDir(), { recursive: true });
      await seedPackages();
      await ensureMigrated();
      await ensureArray('vouchers.json');
      await ensureArray('orders.json');
      return true;
    })();
    initPromise = task.catch((error) => {
      initPromise = null;
      throw error;
    });
  }
  return initPromise;
}

function countStock(vouchers) {
  const byProfile = {};
  let available = 0;
  let sold = 0;
  for (const v of vouchers) {
    if (!v || typeof v !== 'object') continue;
    const profile = String(v.profile || '').toUpperCase();
    if (v.status === 'sold') sold += 1;
    else if (v.status === 'available') {
      available += 1;
      if (profile) byProfile[profile] = (byProfile[profile] || 0) + 1;
    }
  }
  return { total: vouchers.length, available, sold, byProfile };
}

function orderIndex(orders, ref) {
  const key = String(ref || '');
  return orders.findIndex((o) => o && (o.id === key || o.merchantRef === key));
}

// Jumlah voucher yang harus diberikan untuk satu order.
function orderQuantity(order) {
  const quantity = Math.floor(Number(order?.quantity));
  return quantity >= 1 ? quantity : 1;
}

// Kode yang sudah ter-assign (mendukung data lama dengan voucherCode tunggal).
function assignedCodes(order) {
  const list = Array.isArray(order?.voucherCodes)
    ? order.voucherCodes.filter((code) => typeof code === 'string' && code)
    : [];
  if (!list.length && order?.voucherCode) list.push(String(order.voucherCode));
  return list;
}

// Ambil voucher sesuai jumlah order, tandai sold. Semua-atau-tidak sama sekali
// agar tidak ada order yang menerima kode sebagian.
function assignOne(order, vouchers, now) {
  if (!order || order.status !== 'PAID') {
    return { assigned: false, changed: false };
  }
  const quantity = orderQuantity(order);
  const codes = assignedCodes(order);
  if (codes.length >= quantity) {
    const changed = order.voucherCode !== codes[0] || !Array.isArray(order.voucherCodes);
    order.voucherCode = codes[0];
    order.voucherCodes = codes.slice(0, quantity);
    return { assigned: false, changed };
  }

  const need = quantity - codes.length;
  const profile = String(order.packageProfile || '').toUpperCase();
  const picks = [];
  for (let i = 0; i < vouchers.length && picks.length < need; i += 1) {
    const v = vouchers[i];
    if (v && v.status === 'available' && String(v.profile || '').toUpperCase() === profile) {
      picks.push(v);
    }
  }

  if (picks.length < need) {
    if (order.fulfillment === 'awaiting_stock') return { assigned: false, changed: false };
    order.fulfillment = 'awaiting_stock';
    order.updatedAt = now;
    return { assigned: false, changed: true };
  }

  for (const voucher of picks) {
    voucher.status = 'sold';
    voucher.orderId = order.id;
    voucher.soldAt = now;
    codes.push(voucher.code);
  }
  order.voucherCode = codes[0];
  order.voucherCodes = codes;
  order.fulfillment = codes.length >= quantity ? 'assigned' : 'awaiting_stock';
  order.updatedAt = now;
  return { assigned: true, changed: true };
}

// Isi voucher untuk semua order PAID yang belum punya kode, urut tertua.
function fulfillPaidOrders(orders, vouchers, now) {
  const candidates = orders
    .filter((o) => o && o.status === 'PAID' && assignedCodes(o).length < orderQuantity(o))
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  let assigned = 0;
  let changed = false;
  for (const order of candidates) {
    const result = assignOne(order, vouchers, now);
    if (result.changed) changed = true;
    if (result.assigned) assigned += 1;
  }
  return { assigned, changed };
}

export async function listPackages() {
  await initHotspotStore();
  await ensureMigrated();
  return readArray('packages.json');
}

/** Semua voucher (termasuk kode sold). Hanya untuk endpoint admin. */
export async function getVouchers() {
  await initHotspotStore();
  return readArray('vouchers.json');
}

export async function getStockCounts() {
  await initHotspotStore();
  return countStock(await readArray('vouchers.json'));
}

/**
 * Impor voucher ke pool. Kode dinormalkan ke huruf besar dan deduplikasi
 * terhadap stok lama maupun baris di batch yang sama.
 */
export async function importVouchers(rows, batch) {
  return serialize(async () => {
    await initHotspotStore();
    const vouchers = await readArray('vouchers.json');
    const orders = await readArray('orders.json');
    const seen = new Set(vouchers.map((v) => String(v?.code || '').toUpperCase()));
    const list = Array.isArray(rows) ? rows : [];
    const now = new Date().toISOString();
    const batchName = String(batch || '').trim().slice(0, 60) || `import-${now.slice(0, 10)}`;

    let imported = 0;
    let skipped = 0;
    for (const row of list) {
      const code = String(row?.code || '').trim().toUpperCase();
      const profile = String(row?.profile || '').trim();
      if (!/^[A-Za-z0-9_-]{3,64}$/.test(code) || profile.length < 1 || profile.length > 40 || seen.has(code)) {
        skipped += 1;
        continue;
      }
      seen.add(code);
      const price = Number(row?.price);
      const voucher = {
        code,
        profile,
        status: 'available',
        batch: batchName,
        importedAt: now,
        orderId: null,
        soldAt: null,
      };
      if (Number.isFinite(price) && price >= 0) voucher.price = price;
      vouchers.push(voucher);
      imported += 1;
    }

    let fulfilled = 0;
    if (imported > 0) {
      const result = fulfillPaidOrders(orders, vouchers, now);
      fulfilled = result.assigned;
      await writeAtomic('vouchers.json', vouchers);
      if (result.changed) await writeAtomic('orders.json', orders);
    }

    const stock = countStock(await readArray('vouchers.json'));
    return { imported, skipped, fulfilled, stock };
  });
}

/** Hapus voucher yang belum terjual. Voucher `sold` dilindungi. */
export async function deleteVoucher(code) {
  return serialize(async () => {
    await initHotspotStore();
    const wanted = String(code || '').trim().toUpperCase();
    const vouchers = await readArray('vouchers.json');
    const index = vouchers.findIndex((v) => String(v?.code || '').toUpperCase() === wanted);
    if (index < 0) return { removed: false, reason: 'not_found' };
    if (vouchers[index].status === 'sold') return { removed: false, reason: 'sold' };
    const [removed] = vouchers.splice(index, 1);
    await writeAtomic('vouchers.json', vouchers);
    return { removed: true, code: removed.code, stock: countStock(vouchers) };
  });
}

export async function createLocalOrder(data = {}) {
  return serialize(async () => {
    await initHotspotStore();
    const orders = await readArray('orders.json');
    const now = new Date().toISOString();
    const order = {
      id: String(data.id || ''),
      packageId: String(data.packageId || ''),
      packageName: String(data.packageName || ''),
      packageProfile: String(data.packageProfile || ''),
      amount: Number(data.amount) || 0,
      unitPrice: Number(data.unitPrice) || 0,
      quantity: Math.max(1, Math.floor(Number(data.quantity) || 1)),
      status: String(data.status || 'PENDING').toUpperCase(),
      provider: String(data.provider || 'tristanpay'),
      providerRef: data.providerRef || null,
      merchantRef: String(data.merchantRef || data.id || ''),
      qrString: data.qrString || null,
      qrUrl: data.qrUrl || null,
      payUrl: data.payUrl || null,
      payCode: data.payCode || null,
      expiresAt: data.expiresAt || null,
      createdAt: data.createdAt || now,
      updatedAt: now,
      paidAt: data.paidAt || null,
      voucherCode: data.voucherCode || null,
      voucherCodes: Array.isArray(data.voucherCodes) ? data.voucherCodes : [],
      fulfillment: data.fulfillment || null,
      customerName: String(data.customerName || ''),
      customerPhone: data.customerPhone || null,
      ip: data.ip || null,
      lastCheckedAt: data.lastCheckedAt || null,
    };
    orders.push(order);
    await writeAtomic('orders.json', orders);
    return order;
  });
}

export async function getOrder(id) {
  await initHotspotStore();
  const orders = await readArray('orders.json');
  const index = orderIndex(orders, id);
  return index === -1 ? null : orders[index];
}

export async function listOrders() {
  await initHotspotStore();
  return readArray('orders.json');
}

export async function updateOrder(id, patch = {}) {
  return serialize(async () => {
    await initHotspotStore();
    const orders = await readArray('orders.json');
    const index = orderIndex(orders, id);
    if (index === -1) return null;
    const order = orders[index];
    const clean = { ...patch };
    delete clean.id;
    delete clean.createdAt;
    Object.assign(order, clean, { updatedAt: new Date().toISOString() });
    await writeAtomic('orders.json', orders);
    return order;
  });
}

/** Tandai lunas lalu assign voucher (idempoten). */
export async function markOrderPaid(merchantRefOrId, { providerRef, paidAt } = {}) {
  return serialize(async () => {
    await initHotspotStore();
    const orders = await readArray('orders.json');
    const vouchers = await readArray('vouchers.json');
    const index = orderIndex(orders, merchantRefOrId);
    if (index === -1) return null;

    const order = orders[index];
    const now = new Date().toISOString();
    let ordersChanged = false;
    let vouchersChanged = false;

    if (order.status !== 'PAID') {
      order.status = 'PAID';
      order.paidAt = paidAt || now;
      order.fulfillment = assignedCodes(order).length >= orderQuantity(order) ? 'assigned' : 'pending';
      order.updatedAt = now;
      ordersChanged = true;
    }
    if (providerRef && order.providerRef !== providerRef) {
      order.providerRef = providerRef;
      ordersChanged = true;
    }

    const result = assignOne(order, vouchers, now);
    if (result.changed) {
      ordersChanged = true;
      if (result.assigned) vouchersChanged = true;
    }

    if (ordersChanged) await writeAtomic('orders.json', orders);
    if (vouchersChanged) await writeAtomic('vouchers.json', vouchers);
    return order;
  });
}

/** Assign voucher untuk satu order (string id/merchantRef atau objek order). */
export async function assignVoucher(orderOrId) {
  return serialize(async () => {
    await initHotspotStore();
    const key = typeof orderOrId === 'string' ? orderOrId : orderOrId?.id;
    const orders = await readArray('orders.json');
    const vouchers = await readArray('vouchers.json');
    const index = orderIndex(orders, key);
    if (index === -1) return null;

    const order = orders[index];
    const result = assignOne(order, vouchers, new Date().toISOString());
    if (result.changed) await writeAtomic('orders.json', orders);
    if (result.assigned) await writeAtomic('vouchers.json', vouchers);
    return order;
  });
}

/** Isi semua order PAID yang menunggu stok (urut tertua). */
export async function fulfillAwaitingOrders() {
  return serialize(async () => {
    await initHotspotStore();
    const orders = await readArray('orders.json');
    const vouchers = await readArray('vouchers.json');
    const result = fulfillPaidOrders(orders, vouchers, new Date().toISOString());
    if (result.changed) await writeAtomic('orders.json', orders);
    if (result.assigned) await writeAtomic('vouchers.json', vouchers);
    return { assigned: result.assigned };
  });
}

export async function hotspotStats() {
  const [packages, vouchers, orders] = await Promise.all([
    listPackages(),
    getVouchers(),
    listOrders(),
  ]);
  const byStatus = { PENDING: 0, PAID: 0, EXPIRED: 0, FAILED: 0 };
  let awaiting = 0;
  for (const order of orders) {
    if (!order) continue;
    const status = String(order.status || '').toUpperCase();
    if (byStatus[status] != null) byStatus[status] += 1;
    if (status === 'PAID' && assignedCodes(order).length < orderQuantity(order)) awaiting += 1;
  }
  return {
    packages: packages.length,
    stock: countStock(vouchers),
    orders: { total: orders.length, ...byStatus, awaiting },
  };
}
