import { hotspotConfig } from './config.js';

const TIMEOUT_MS = 12_000;

function waConfig() {
  return hotspotConfig().whatsapp || {};
}

export function whatsappConfigured() {
  const cfg = waConfig();
  return Boolean(cfg.token && cfg.baseUrl);
}

/** 08xx / +62xx / 62xx / 8xx -> 62xx */
export function normalizeTarget(raw) {
  let digits = String(raw || '').replace(/\D+/g, '');
  if (digits.startsWith('620')) digits = '62' + digits.slice(3);
  else if (digits.startsWith('0')) digits = '62' + digits.slice(1);
  else if (digits.startsWith('8')) digits = '62' + digits;
  return digits;
}

/**
 * Kirim satu pesan teks lewat Tristan WhatsApp Gateway.
 * Selalu mengembalikan objek; tidak pernah melempar error.
 */
export async function sendMessage(target, message) {
  const cfg = waConfig();
  if (!whatsappConfigured()) {
    return { ok: false, skipped: true, message: 'WhatsApp gateway belum dikonfigurasi.' };
  }
  const phone = normalizeTarget(target);
  const text = String(message || '').trim();
  if (!/^62\d{8,15}$/.test(phone)) {
    return { ok: false, message: 'Nomor WhatsApp tidak valid.' };
  }
  if (!text) return { ok: false, message: 'Isi pesan kosong.' };

  let res;
  try {
    res = await fetch(`${cfg.baseUrl}/send`, {
      method: 'POST',
      headers: {
        Authorization: cfg.token,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ target: phone, message: text.slice(0, 4000) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    const timeoutHit = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    return {
      ok: false,
      message: timeoutHit ? 'Gateway WhatsApp tidak merespons.' : 'Gagal menghubungi gateway WhatsApp.',
    };
  }

  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  const ok = res.ok && (!payload || payload.status !== false);
  if (!ok) {
    return {
      ok: false,
      message: String(payload?.reason || payload?.message || `Gateway menolak pesan (HTTP ${res.status}).`),
      httpStatus: res.status,
    };
  }
  return { ok: true, message: String(payload?.message || 'Pesan masuk antrean.'), raw: payload };
}
