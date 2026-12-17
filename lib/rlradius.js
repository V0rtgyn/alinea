import crypto from 'node:crypto';

const BASE = String(process.env.RLRADIUS_BASE || 'https://alineanetwork.rlradius.app').replace(/\/+$/, '');
const API_KEY = String(process.env.RLRADIUS_API_KEY || '').trim();
const SECRET = String(process.env.RLRADIUS_SECRET || '').trim();

export function rlConfigured() {
  return API_KEY.length > 0 && SECRET.length > 0;
}

/** 62xxx / +62xxx / 0xxx / 8xxx -> 08xxx */
export function normalizePhone(raw) {
  let d = String(raw || '').replace(/\D+/g, '');
  if (d.startsWith('620')) d = '0' + d.slice(3);
  else if (d.startsWith('62')) d = '0' + d.slice(2);
  else if (d.startsWith('8')) d = '0' + d;
  return d;
}

export function validPhone(raw) {
  const p = normalizePhone(raw);
  return /^08\d{8,12}$/.test(p) ? p : null;
}

/**
 * Panggil REST API RLRadius dengan tanda tangan HMAC-SHA256.
 * dataToSign = timestamp.nonce.apiKey.body
 */
export async function rlRequest(method, path, json = null, bearer = null, { timeout = 15000 } = {}) {
  if (!rlConfigured()) {
    return { ok: false, httpStatus: 0, code: 0, message: 'Integrasi RLRadius belum dikonfigurasi.', data: {} };
  }
  const upper = String(method).toUpperCase();
  const isBodyMethod = !['GET', 'HEAD', 'DELETE'].includes(upper);
  const body = isBodyMethod && json != null ? JSON.stringify(json) : '';
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomUUID();
  const signature = crypto.createHmac('sha256', SECRET).update(`${ts}.${nonce}.${API_KEY}.${body}`).digest('hex');
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'X-API-KEY': API_KEY,
    'X-TIMESTAMP': ts,
    'X-NONCE': nonce,
    'X-SIGNATURE': signature,
  };
  if (bearer) headers.Authorization = `Bearer ${bearer}`;

  let res;
  try {
    res = await fetch(BASE + path, {
      method: upper,
      headers,
      body: body || undefined,
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    const timeoutHit = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    return {
      ok: false,
      httpStatus: 0,
      code: 0,
      message: timeoutHit ? 'Server RLRadius tidak merespons tepat waktu.' : 'Gagal menghubungi server RLRadius.',
      data: {},
    };
  }

  let payload = {};
  try {
    payload = await res.json();
  } catch {
    payload = {};
  }
  const ok = res.ok && payload?.status === true;
  return {
    ok,
    httpStatus: res.status,
    code: Number(payload?.code || res.status || 0),
    message: String(payload?.message || payload?.pesan || (ok ? 'Berhasil' : 'Permintaan ke RLRadius gagal.')),
    data: payload?.data && typeof payload.data === 'object' ? payload.data : {},
  };
}

export async function rlLogin(phone, password = '') {
  const body = { phone };
  if (password) body.password = password;
  return rlRequest('POST', '/rest/v1/client/login', body);
}

export function rlDashboard(token) {
  return rlRequest('GET', '/rest/v1/client/dashboard', null, token);
}
export function rlInvoices(token) {
  return rlRequest('GET', '/rest/v1/client/tagihan', null, token);
}
export function rlInvoiceHistory(token) {
  return rlRequest('GET', '/rest/v1/client/tagihan/riwayat', null, token);
}
export function rlInvoice(token, invoice) {
  return rlRequest('GET', `/rest/v1/client/tagihan/${encodeURIComponent(invoice)}`, null, token);
}
export function rlPayInvoice(token, invoice, channel = 'QRIS') {
  return rlRequest('POST', `/rest/v1/client/tagihan/${encodeURIComponent(invoice)}/pay`, { channel }, token);
}
export function rlInvoiceStatus(token, invoice) {
  return rlRequest('GET', `/rest/v1/client/tagihan/${encodeURIComponent(invoice)}/status`, null, token);
}
export function rlTickets(token) {
  return rlRequest('GET', '/rest/v1/client/tiket', null, token);
}
export function rlTicket(token, id) {
  return rlRequest('GET', `/rest/v1/client/tiket/${encodeURIComponent(id)}`, null, token);
}
export function rlCreateTicket(token, payload) {
  return rlRequest('POST', '/rest/v1/client/tiket', payload, token);
}
export function rlReplyTicket(token, id, deskripsi) {
  return rlRequest('POST', `/rest/v1/client/tiket/${encodeURIComponent(id)}/reply`, { id: Number(id), deskripsi }, token);
}
export function rlCloseTicket(token, id) {
  return rlRequest('GET', `/rest/v1/client/tiket/${encodeURIComponent(id)}/close`, null, token);
}
export function rlWifi(token) {
  return rlRequest('GET', '/rest/v1/client/wifi', null, token);
}
