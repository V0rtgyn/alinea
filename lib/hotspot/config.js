import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function text(name, fallback = '') {
  const value = process.env[name];
  if (value == null || String(value).trim() === '') return fallback;
  return String(value).trim();
}

function number(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function flag(name, fallback) {
  const value = text(name);
  if (!value) return fallback;
  return !/^(0|false|no|off)$/i.test(value);
}

function list(name, fallback) {
  const value = text(name);
  if (!value) return fallback;
  const items = value.split(',').map((s) => s.trim()).filter(Boolean);
  return items.length ? items : fallback;
}

/** Direktori data hotspot; dibaca ulang setiap pemanggilan agar mudah diuji. */
export function hotspotDataDir() {
  if (text('HOTSPOT_DATA_DIR')) return path.resolve(text('HOTSPOT_DATA_DIR'));
  const base = path.resolve(text('DATA_DIR') || path.join(ROOT, 'data'));
  return path.join(base, 'hotspot');
}

/** Konfigurasi runtime (tidak di-cache, env dibaca saat dipanggil). */
export function hotspotConfig() {
  return {
    enabled: flag('HOTSPOT_ENABLED', true),
    brand: {
      name: text('HOTSPOT_BRAND_NAME', 'Alinea Hotspot'),
      tagline: text('HOTSPOT_BRAND_TAGLINE', 'Internet cepat, bayar pakai QRIS.'),
      whatsapp: String(process.env.ADMIN_WHATSAPP || '6282249337310').replace(/\D+/g, ''),
    },
    publicUrl: text('HOTSPOT_PUBLIC_URL', 'https://alineanetwork.id').replace(/\/+$/, ''),
    dataDir: hotspotDataDir(),
    adminToken: text('HOTSPOT_ADMIN_TOKEN'),
    admin: {
      username: text('HOTSPOT_ADMIN_USER', 'admin'),
      password: text('HOTSPOT_ADMIN_PASSWORD'),
    },
    orderTtlMin: number('HOTSPOT_ORDER_TTL_MIN', 30),
    allowedOrigins: list('HOTSPOT_ALLOWED_ORIGINS', ['*']),
    whatsapp: {
      baseUrl: text('WAGATEWAY_BASE_URL', 'https://wagateway.tristan.center').replace(/\/+$/, ''),
      token: text('WAGATEWAY_DEVICE_TOKEN'),
    },
    payment: {
      provider: 'tristanpay',
      // sandbox | live | mock. Untuk sandbox/live, lingkungan sebenarnya
      // ditentukan prefix API key (tp_test_ / tp_live_).
      mode: text('TRISTANPAY_MODE', 'sandbox').toLowerCase(),
      baseUrl: text('TRISTANPAY_BASE_URL', 'https://pay.tristan.center').replace(/\/+$/, ''),
      apiKey: text('TRISTANPAY_API_KEY'),
      webhookSecret: text('TRISTANPAY_WEBHOOK_SECRET'),
      payMethod: text('TRISTANPAY_PAY_METHOD', 'ID_QRIS'),
      minAmount: number('TRISTANPAY_MIN_AMOUNT', 10000),
      maxAmount: number('TRISTANPAY_MAX_AMOUNT', 50_000_000),
    },
  };
}
