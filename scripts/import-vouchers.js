#!/usr/bin/env bun
/**
 * Impor voucher hotspot yang sudah dibuat di RLRadius ke pool lokal
 * (data/hotspot/vouchers.json).
 *
 * Pemakaian:
 *   bun scripts/import-vouchers.js vouchers.csv --batch rlradius-2026-12
 *   bun scripts/import-vouchers.js vouchers.json --profile 1HARI --price 5000
 *   bun scripts/import-vouchers.js vouchers.csv --dry-run
 */
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 5000;
const CODE_PATTERN = /^[A-Za-z0-9_-]{3,64}$/;

const HEADER_ALIASES = {
  code: ['code', 'kode', 'voucher', 'voucher_code', 'kode_voucher'],
  profile: ['profile', 'profil', 'paket', 'plan'],
  price: ['price', 'harga', 'nominal'],
};

function usage() {
  console.log(`Pemakaian: bun scripts/import-vouchers.js <file.csv|file.json> [opsi]

Opsi:
  --batch <nama>      Nama batch impor (default: import-YYYY-MM-DD)
  --profile <nama>    Profil hotspot default bila kolom profile/paket kosong
  --price <angka>     Harga default bila kolom price/harga kosong
  --dry-run           Hanya baca dan tampilkan ringkasan, tidak menulis
  -h, --help          Tampilkan bantuan ini

Format CSV: baris header minimal berisi "code" atau "kode"; opsional
"profile"/"paket" dan "price"/"harga". Pemisah koma atau titik koma.
Baris kosong dan baris berawalan # dilewati.

Format JSON: array objek, atau { "vouchers": [ ... ] }.

Contoh:
  bun scripts/import-vouchers.js voucher-desa.csv --batch desa-sukasari
  bun scripts/import-vouchers.js voucher.json --profile 1HARI --price 5000`);
}

function fail(message) {
  console.error(`[import-vouchers] ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { file: '', batch: '', profile: '', price: undefined, dryRun: false };
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      usage();
      process.exit(0);
    }
    if (arg === '--dry-run') {
      opts.dryRun = true;
      continue;
    }
    const eq = arg.indexOf('=');
    const flag = eq === -1 ? arg : arg.slice(0, eq);
    const inlineValue = eq === -1 ? undefined : arg.slice(eq + 1);
    if (flag === '--batch' || flag === '--profile' || flag === '--price') {
      const value = inlineValue != null ? inlineValue : argv[++i];
      if (value == null || String(value).trim() === '') fail(`nilai untuk ${flag} wajib diisi`);
      if (flag === '--batch') opts.batch = String(value).trim();
      else if (flag === '--profile') opts.profile = String(value).trim();
      else {
        const price = Number(value);
        if (!Number.isFinite(price) || price < 0) fail(`--price bukan angka yang valid: ${value}`);
        opts.price = price;
      }
      continue;
    }
    if (arg.startsWith('-')) fail(`opsi tidak dikenal: ${arg} (gunakan --help)`);
    positional.push(arg);
  }
  if (positional.length !== 1) fail('wajib menyebutkan tepat satu berkas CSV atau JSON (gunakan --help)');
  opts.file = positional[0];
  return opts;
}

/** Deteksi pemisah dari baris pertama di luar tanda kutip. */
function detectDelimiter(text) {
  let commas = 0;
  let semicolons = 0;
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === ',') commas += 1;
    else if (!quoted && ch === ';') semicolons += 1;
    else if (!quoted && (ch === '\n' || ch === '\r')) break;
  }
  return semicolons > commas ? ';' : ',';
}

function parseDelimited(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field.trim() === '') {
      quoted = true;
      field = '';
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function normalizeHeader(value) {
  return String(value || '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
}

function findColumn(headers, aliases) {
  for (const alias of aliases) {
    const index = headers.indexOf(alias);
    if (index !== -1) return index;
  }
  return -1;
}

function cleanPrice(value) {
  if (value == null || String(value).trim() === '') return undefined;
  const digits = String(value).replace(/[^\d.-]/g, '');
  const price = Number(digits);
  return Number.isFinite(price) && price >= 0 ? price : undefined;
}

function parseCsv(text, opts) {
  const delimiter = detectDelimiter(text);
  const parsed = parseDelimited(text, delimiter);
  const meaningful = parsed
    .map((cells) => cells.map((cell) => String(cell)))
    .filter((cells) => {
      const first = (cells[0] || '').trim();
      if (!cells.some((cell) => cell.trim() !== '')) return false;
      return !first.startsWith('#');
    });

  if (meaningful.length === 0) fail('berkas CSV kosong atau hanya berisi komentar');
  const headers = meaningful[0].map(normalizeHeader);
  const codeIndex = findColumn(headers, HEADER_ALIASES.code);
  if (codeIndex === -1) fail('header CSV harus memuat kolom "code" atau "kode"');
  const profileIndex = findColumn(headers, HEADER_ALIASES.profile);
  const priceIndex = findColumn(headers, HEADER_ALIASES.price);

  const rows = [];
  for (const cells of meaningful.slice(1)) {
    const code = String(cells[codeIndex] || '').trim();
    if (!code) continue;
    const profile = profileIndex !== -1 ? String(cells[profileIndex] || '').trim() : '';
    const price = priceIndex !== -1 ? cleanPrice(cells[priceIndex]) : undefined;
    rows.push({
      code,
      profile: profile || opts.profile || '',
      price: price !== undefined ? price : opts.price,
    });
  }
  return rows;
}

function parseJson(text, opts) {
  let data;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    fail(`JSON tidak valid: ${error.message}`);
  }
  const list = Array.isArray(data) ? data : Array.isArray(data?.vouchers) ? data.vouchers : null;
  if (!list) fail('JSON harus berupa array atau objek dengan field "vouchers"');
  const rows = [];
  for (const item of list) {
    if (typeof item === 'string') {
      const code = item.trim();
      if (code) rows.push({ code, profile: opts.profile || '', price: opts.price });
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const code = String(item.code ?? item.kode ?? '').trim();
    if (!code) continue;
    const profile = String(item.profile ?? item.profil ?? item.paket ?? '').trim();
    const price = cleanPrice(item.price ?? item.harga);
    rows.push({
      code,
      profile: profile || opts.profile || '',
      price: price !== undefined ? price : opts.price,
    });
  }
  return rows;
}

function summarize(rows) {
  const byProfile = {};
  const seen = new Set();
  let invalid = 0;
  let duplicate = 0;
  for (const row of rows) {
    const code = String(row.code || '').trim().toUpperCase();
    const profile = String(row.profile || '').trim();
    if (!CODE_PATTERN.test(code) || !profile || profile.length > 40) invalid += 1;
    if (seen.has(code)) duplicate += 1;
    seen.add(code);
    const key = profile.toUpperCase() || '(kosong)';
    byProfile[key] = (byProfile[key] || 0) + 1;
  }
  return { total: rows.length, invalid, duplicate, byProfile };
}

function formatPrice(value) {
  if (value === undefined || value === null) return '-';
  return `Rp${Number(value).toLocaleString('id-ID')}`;
}

async function load(opts) {
  const file = path.resolve(opts.file);
  let info;
  try {
    info = await stat(file);
  } catch {
    fail(`berkas tidak ditemukan: ${opts.file}`);
  }
  if (!info.isFile()) fail(`bukan berkas biasa: ${opts.file}`);
  if (info.size > MAX_BYTES) {
    fail(`berkas terlalu besar (${(info.size / 1024).toFixed(0)} KiB); batas ${MAX_BYTES / 1024} KiB`);
  }

  const text = await readFile(file, 'utf8');
  const ext = path.extname(file).toLowerCase();
  const looksJson = ext === '.json' || /^\s*[[{]/.test(text);
  const rows = looksJson ? parseJson(text, opts) : parseCsv(text, opts);

  if (rows.length === 0) fail('tidak ada baris voucher yang bisa dibaca');
  if (rows.length > MAX_ROWS) fail(`terlalu banyak baris (${rows.length}); batas ${MAX_ROWS}`);
  return rows;
}

async function run() {
  const opts = parseArgs(process.argv.slice(2));
  const rows = await load(opts);
  const summary = summarize(rows);

  console.log(`[import-vouchers] berkas      : ${path.resolve(opts.file)}`);
  console.log(`[import-vouchers] baris       : ${summary.total}`);
  console.log(`[import-vouchers] profil      : ${JSON.stringify(summary.byProfile)}`);
  if (summary.invalid > 0) {
    console.log(`[import-vouchers] tidak valid : ${summary.invalid} (kode/profil tidak memenuhi aturan)`);
  }
  if (summary.duplicate > 0) {
    console.log(`[import-vouchers] duplikat    : ${summary.duplicate} (dalam berkas; akan dilewati)`);
  }

  if (opts.dryRun) {
    console.log('[import-vouchers] mode        : dry-run (tidak menulis)');
    console.log('[import-vouchers] contoh 5 baris pertama:');
    for (const row of rows.slice(0, 5)) {
      console.log(
        `  - ${String(row.code).toUpperCase()} | ${row.profile || '(kosong)'} | ${formatPrice(row.price)}`,
      );
    }
    return;
  }

  // Impor dinamis agar dry-run tidak menyentuh penyimpanan.
  const { importVouchers } = await import('../lib/hotspot/store.js');
  const result = await importVouchers(rows, opts.batch || undefined);
  const stock = result.stock || {};

  console.log(`[import-vouchers] batch       : ${opts.batch || '(otomatis)'}`);
  console.log(`[import-vouchers] diimpor     : ${result.imported}`);
  console.log(`[import-vouchers] dilewati    : ${result.skipped}`);
  if (result.fulfilled) console.log(`[import-vouchers] order terpenuhi: ${result.fulfilled}`);
  console.log(`[import-vouchers] stok tersedia: ${stock.available ?? 0}`);
  console.log(`[import-vouchers] per profil  : ${JSON.stringify(stock.byProfile || {})}`);
}

run().catch((error) => {
  fail(error && error.message ? error.message : String(error));
});
