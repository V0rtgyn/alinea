import { test, expect, afterEach } from 'bun:test';

process.env.SESSION_SECRET = '0123456789abcdef0123456789abcdef';
process.env.SESSION_VERSION = '1';
// RLRadius harus dianggap terkonfigurasi agar handleApi melanjutkan ke rlLogin.
process.env.RLRADIUS_API_KEY = 'test-key-qa';
process.env.RLRADIUS_SECRET = 'test-secret-qa';

const { handleApi } = await import('../server.js');

const origFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = origFetch;
});

function stubFetch(responseOrFn) {
  globalThis.fetch = async (input, init) => {
    if (typeof responseOrFn === 'function') {
      return responseOrFn(input, init);
    }
    return responseOrFn;
  };
}

function loginRequest(body) {
  return new Request('http://localhost/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const loginUrl = new URL('http://localhost/api/auth/login');

test('RLRadius 401 → aplikasi mengembalikan 401 (bukan 502)', async () => {
  stubFetch(
    new Response(JSON.stringify({ status: false, code: 401, message: 'Invalid password' }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    }),
  );
  const res = await handleApi(
    loginRequest({ phone: '081234567890', password: 'salah' }),
    loginUrl,
  );
  expect(res.status).toBe(401);
});

test('RLRadius 500 → aplikasi mengembalikan 502 (bukan 401)', async () => {
  stubFetch(
    new Response(JSON.stringify({ status: false, code: 500, message: 'Gagal internal' }), {
      status: 500,
      headers: { 'content-type': 'application/json' },
    }),
  );
  const res = await handleApi(
    loginRequest({ phone: '081234567890', password: 'x' }),
    loginUrl,
  );
  expect(res.status).toBe(502);
});

test('RLRadius timeout (httpStatus 0) → aplikasi mengembalikan 503', async () => {
  stubFetch(
    async () => {
      const err = new Error('Radius tidak merespons tepat waktu.');
      err.name = 'TimeoutError';
      throw err;
    },
  );
  const res = await handleApi(
    loginRequest({ phone: '081234567890', password: 'x' }),
    loginUrl,
  );
  expect(res.status).toBe(503);
});

test('RLRadius non-JSON response → aplikasi mengembalikan error generik tanpa crash', async () => {
  stubFetch(new Response('bukan json', { status: 200, headers: { 'content-type': 'text/plain' } }));
  let error = null;
  let res = null;
  try {
    res = await handleApi(loginRequest({ phone: '081234567890', password: 'x' }), loginUrl);
  } catch (e) {
    error = e;
  }
  expect(error).toBeNull();
  expect(res).not.toBeNull();
  // Respons non-JSON tidak boleh membuat aplikasi crash; mengembalikan error generik.
  expect(res.status).toBe(502);
  const body = await res.json();
  expect(body.ok).toBe(false);
  expect(typeof body.message).toBe('string');
});
