#!/usr/bin/env bun
/**
 * Bangun skrip RouterOS untuk walled garden hotspot Alinea:
 *
 *  - Portal Alinea selalu terbuka (sebelum login, tanpa batas waktu).
 *  - WhatsApp, e-wallet, m-banking, dan QRIS/gateway hanya terbuka untuk
 *    client yang sedang berada di address-list `hg-window`.
 *  - `hg-window` diisi otomatis oleh scheduler: setiap host hotspot baru
 *    mendapat jendela 5 menit sejak pertama terlihat. Setelah itu akses ke
 *    domain pembayaran ditutup, sementara halaman login tetap bisa dibuka.
 *
 * Catatan penting soal desain:
 * `/ip hotspot walled-garden ip` TIDAK mendukung wildcard `*.domain` (entry
 * seperti itu ditandai INVALID), sedangkan `/ip hotspot walled-garden`
 * (host-form) mendukung wildcard tetapi tidak punya `src-address-list`.
 * Karena itu domain pembayaran tidak didaftarkan per domain, melainkan lewat
 * address-list `hg-pay` yang diisi dari cache DNS router: setiap nama yang
 * berakhiran salah satu domain katalog ikut dimasukkan (termasuk subdomain
 * dan CDN-nya). Hanya client di `hg-window` yang boleh memakai `hg-pay`.
 *
 * Pemakaian:
 *   bun scripts/build-walled-garden.js
 *   bun scripts/build-walled-garden.js --out deploy/hotspot/walled-garden.rsc
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG = path.join(ROOT, 'deploy/hotspot/payment-domains.json');
const DEFAULT_OUT = path.join(ROOT, 'deploy/hotspot/walled-garden.rsc');

const WINDOW = 'hg-window';
const SEEN = 'hg-seen';
const DONE = 'hg-done';
const PAY = 'hg-pay';
const WINDOW_TIME = '5m';
const SEEN_TIME = '2h';
const PAY_TIME = '20m';
const PAY_MAX = 2000;
const PAY_INTERVAL = '5s';

// Host yang di-resolve saat impor, supaya aplikasi langsung bisa konek tanpa
// menunggu pemindaian cache DNS pertama.
const BOOTSTRAP_EXTRA = [
  'web.whatsapp.com',
  'g.whatsapp.net',
  'v.whatsapp.net',
  'api.whatsapp.com',
];

function parseArgs(argv) {
  const args = { out: DEFAULT_OUT };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out') args.out = path.resolve(argv[++i] || DEFAULT_OUT);
    else if (arg === '--help' || arg === '-h') args.help = true;
  }
  return args;
}

function usage() {
  console.log('Pemakaian: bun scripts/build-walled-garden.js [--out <berkas>]');
}

function normalizeDomain(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/^\*\./, '')
    .replace(/\.$/, '');
}

function escapeRegex(domain) {
  // RouterOS memproses escape di dalam string: `\\.` di berkas = `\.` untuk regex.
  return domain.replace(/[.*+?^${}()|[\]\\]/g, '\\\\$&');
}

function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    usage();
    return;
  }

  const catalog = JSON.parse(readFileSync(CATALOG, 'utf8'));
  const seen = new Set();
  const groups = [];

  for (const group of catalog.groups || []) {
    const domains = [];
    for (const raw of group.domains || []) {
      const domain = normalizeDomain(raw);
      if (!domain || seen.has(domain)) continue;
      seen.add(domain);
      domains.push(domain);
    }
    if (domains.length) groups.push({ id: group.id, label: group.label, domains });
  }

  const domains = [...seen];
  const total = domains.length;
  const payRegex = '(^|\\\\.)(' + domains.map(escapeRegex).join('|') + ')\\\\$';

  const bootstrap = [];
  for (const domain of domains) {
    bootstrap.push(domain);
    bootstrap.push(`www.${domain}`);
  }
  bootstrap.push(...BOOTSTRAP_EXTRA);

  const out = [];
  const push = (...lines) => out.push(...lines);

  push(
    '# ============================================================',
    '# Alinea Hotspot - walled garden portal + jendela bayar 5 menit',
    `# Dibangun oleh scripts/build-walled-garden.js dari ${path.relative(ROOT, CATALOG)}`,
    '# JANGAN edit berkas ini manual: ubah katalog lalu build ulang.',
    '#',
    '# Kebutuhan: RouterOS 7.x (src-address-list + dst-address-list pada',
    '# walled-garden ip). Diuji pada 7.24.8.',
    '#',
    '# Cara pakai:',
    '#   1. Upload berkas ini ke router (Files).',
    '#   2. /import file-name=walled-garden.rsc',
    '#   3. Cek: /ip firewall address-list print where list="hg-window"',
    '#           /ip hotspot walled-garden print where comment~"alinea-hg"',
    '#           /system scheduler print where name~"alinea-hg"',
    '#',
    '# Idempotensi: impor ulang menghapus konfigurasi Alinea yang lama lebih',
    '# dulu, jadi aman dijalankan berkali-kali.',
    '# ============================================================',
    '',
  );

  // --- Bersihkan konfigurasi lama -----------------------------------------
  push(
    '# --- 0. Bersihkan konfigurasi Alinea sebelumnya ---',
    '/ip hotspot walled-garden',
    'remove [find where comment~"alinea-hg"]',
    'remove [find where comment~"alinea-hotspot"]',
    '',
    '/ip hotspot walled-garden ip',
    'remove [find where comment~"alinea-hg"]',
    'remove [find where comment~"alinea-hotspot"]',
    '',
    '/system scheduler remove [find where name~"alinea-hg"]',
    '/system script remove [find where name~"alinea-hg"]',
    '',
    `/ip firewall address-list remove [find where list="${PAY}"]`,
    `/ip firewall address-list remove [find where list="${WINDOW}"]`,
    `/ip firewall address-list remove [find where list="${SEEN}"]`,
    `/ip firewall address-list remove [find where list="${DONE}"]`,
    '',
  );

  // --- Portal selalu terbuka ----------------------------------------------
  push(
    '# --- 1. Portal Alinea: selalu terbuka, tanpa batas waktu ---',
    '# Host-form walled garden mendukung wildcard, jadi seluruh subdomain',
    '# portal ikut terbuka. Diperlukan agar halaman login/status/kode tetap',
    '# bisa dibuka setelah jendela 5 menit habis.',
    '/ip hotspot walled-garden',
    'add dst-host=alineanetwork.id action=allow comment="alinea-hg-portal"',
    'add dst-host="*.alineanetwork.id" action=allow comment="alinea-hg-portal"',
    'add dst-host=pay.tristan.center action=allow comment="alinea-hg-portal"',
    'add dst-host="*.pay.tristan.center" action=allow comment="alinea-hg-portal"',
    '',
  );

  // --- Jendela 5 menit ----------------------------------------------------
  push(
    '# --- 2. Jendela 5 menit untuk host hotspot baru ---',
    '# Scheduler memindai /ip hotspot host. Host baru yang belum terautentikasi',
    `# dimasukkan ke "${WINDOW}" (timeout ${WINDOW_TIME}) dan ditandai di`,
    `# "${SEEN}" (timeout ${SEEN_TIME}) agar reconnect tidak memberi jendela baru.`,
    '# Saat jendela habis, conntrack host tsb diputus sekali (ditandai',
    `# "${DONE}") supaya koneksi WhatsApp yang sudah established tidak`,
    '# bertahan tanpa batas.',
    '/system script',
    'add name=alinea-hg-window policy=read,write,policy,test source={',
    `  :local win "${WINDOW}"`,
    `  :local seen "${SEEN}"`,
    `  :local done "${DONE}"`,
    '  :foreach h in=[/ip hotspot host find] do={',
    '    :local a [:tostr [/ip hotspot host get $h address]]',
    '    :if ([:len $a] > 0) do={',
    '      :local auth [/ip hotspot host get $h authorized]',
    '      # Hanya host yang baru terlihat (uptime < 1 menit) yang dibuka',
    '      # jendelanya; host lama tidak boleh dapat jendela baru.',
    '      :local up [/ip hotspot host get $h uptime]',
    '      :if ($auth = false and $up < 1m) do={',
    '        :if ([:len [/ip firewall address-list find where list=$seen address=$a]] = 0) do={',
    `          /ip firewall address-list add list=$win address=$a timeout=${WINDOW_TIME} comment="alinea-hg-window"`,
    `          /ip firewall address-list add list=$seen address=$a timeout=${SEEN_TIME} comment="alinea-hg-seen"`,
    '        }',
    '      }',
    '    }',
    '  }',
    '  :foreach s in=[/ip firewall address-list find where list=$seen] do={',
    '    :local sa [:tostr [/ip firewall address-list get $s address]]',
    '    :if ([:len [/ip firewall address-list find where list=$win address=$sa]] = 0) do={',
    '      :if ([:len [/ip firewall address-list find where list=$done address=$sa]] = 0) do={',
    '        :if ([:len [/ip hotspot active find where address=$sa]] = 0) do={',
    '          :local cs [/ip firewall connection find where src-address~("^" . $sa . ":")]',
    '          :if ([:len $cs] > 0) do={ /ip firewall connection remove $cs }',
    `          /ip firewall address-list add list=$done address=$sa timeout=${SEEN_TIME} comment="alinea-hg-done"`,
    '        }',
    '      }',
    '    }',
    '  }',
    '}',
    '',
    '/system scheduler',
    'add name=alinea-hg-window interval=10s on-event="/system script run alinea-hg-window" policy=read,write,policy,test comment="alinea-hg-window"',
    '',
  );

  // --- Address list domain pembayaran -------------------------------------
  push(
    '# --- 3. Isi "hg-pay" dari cache DNS router ---',
    `# Semua nama yang berakhiran salah satu dari ${total} root domain katalog`,
    '# (termasuk subdomain dan CDN-nya) dimasukkan ke address-list hg-pay.',
    '# Ini pengganti wildcard, karena walled-garden ip tidak mendukungnya.',
    '/system script',
    'add name=alinea-hg-pay policy=read,write,policy,test source={',
    `  :local re "${payRegex}"`,
    `  :local pay "${PAY}"`,
    `  :local max ${PAY_MAX}`,
    '  :if ([/ip firewall address-list print count-only where list=$pay] > $max) do={',
    '    :log warning "alinea-hg-pay: address-list penuh, pemindaian dilewati"',
    '    :return',
    '  }',
    '  :local n 0',
    '  :foreach e in=[/ip dns cache find] do={',
    '    :local nm [:tostr [/ip dns cache get $e name]]',
    '    :if ($nm ~ $re) do={',
    '      :local t [:tostr [/ip dns cache get $e type]]',
    '      :local ip ""',
    '      :if ($t = "A") do={',
    '        :set ip [:tostr [/ip dns cache get $e data]]',
    '      }',
    '      :if ($t = "CNAME") do={',
    '        # Subdomain bank sering CNAME ke CDN: resolve targetnya.',
    '        :local tg [:tostr [/ip dns cache get $e data]]',
    '        :if ([:pick $tg ([:len $tg] - 1)] = ".") do={ :set tg [:pick $tg 0 ([:len $tg] - 1)] }',
    '        :do { :set ip [:resolve $tg] } on-error={ :set ip "" }',
    '      }',
    '      :if ([:len $ip] > 0) do={',
    '        :if ([:len [/ip firewall address-list find where list=$pay address=$ip]] = 0) do={',
    `          /ip firewall address-list add list=$pay address=$ip timeout=${PAY_TIME} comment="alinea-hg-pay"`,
    '          :set n ($n + 1)',
    '        }',
    '      }',
    '    }',
    '  }',
    '  :if ($n > 0) do={ :log info ("alinea-hg-pay: " . $n . " alamat baru") }',
    '}',
    '',
    '/system scheduler',
    `add name=alinea-hg-pay interval=${PAY_INTERVAL} on-event="/system script run alinea-hg-pay" policy=read,write,policy,test comment="alinea-hg-pay"`,
    '',
  );

  // --- Aturan walled garden ------------------------------------------------
  push(
    '# --- 4. Aturan walled garden: hg-pay hanya untuk hg-window ---',
    `# Satu aturan untuk ${total} root domain (via address-list). Client di luar`,
    `# "${WINDOW}" tidak bisa membuka WhatsApp/e-wallet/m-banking sebelum login.`,
    '/ip hotspot walled-garden ip',
    `add action=accept dst-address-list=${PAY} src-address-list=${WINDOW} comment="alinea-hg-pay-window"`,
    '',
  );

  // --- Bootstrap resolusi awal --------------------------------------------
  push(
    '# --- 5. Resolusi awal (apex + www) supaya aplikasi langsung bisa konek ---',
    `# Entry ini hanya berlaku untuk client di "${WINDOW}"; setelah ${PAY_TIME}`,
    '# scheduler di atas yang memperbarui daftar dari cache DNS.',
    `/ip firewall address-list`,
  );
  for (const part of chunk(bootstrap, 12)) {
    push(`:foreach d in={${part.map((d) => `"${d}"`).join(';')}} do={`);
    push('  :do {');
    push('    :local ip [:resolve $d]');
    push(`    :if ([:len [/ip firewall address-list find where list="${PAY}" address=$ip]] = 0) do={`);
    push(`      /ip firewall address-list add list="${PAY}" address=$ip timeout=1h comment="alinea-hg-pay"`);
    push('    }');
    push('  } on-error={}');
    push('}');
  }
  push('');

  writeFileSync(args.out, out.join('\n'), 'utf8');
  console.log(`[walled-garden] ${groups.length} grup, ${total} root domain, ${out.length} baris`);
  console.log(`[walled-garden] bootstrap: ${bootstrap.length} host`);
  console.log(`[walled-garden] keluaran: ${path.relative(ROOT, args.out)}`);
}

main();
