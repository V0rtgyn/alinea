#!/usr/bin/env bun
/**
 * Bangun skrip RouterOS untuk walled garden hotspot Alinea:
 *
 *  - Portal Alinea selalu terbuka (sebelum login).
 *  - WhatsApp, e-wallet, m-banking, dan QRIS/gateway hanya terbuka untuk
 *    client yang sedang berada di address-list `hg-window`.
 *  - `hg-window` diisi otomatis oleh scheduler: setiap host hotspot baru
 *    mendapat jendela 5 menit sejak pertama terlihat. Setelah itu akses ke
 *    domain pembayaran ditutup, sementara halaman login tetap bisa dibuka.
 *
 * Pemakaian:
 *   bun scripts/build-walled-garden.js
 *   bun scripts/build-walled-garden.js --out deploy/hotspot/walled-garden.rsc
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG = path.join(ROOT, 'deploy/hotspot/payment-domains.json');
const DEFAULT_OUT = path.join(ROOT, 'deploy/hotspot/walled-garden.rsc');

const WINDOW = 'hg-window';
const SEEN = 'hg-seen';
const DONE = 'hg-done';
const WINDOW_SECONDS = '5m';
const SEEN_TIMEOUT = '2h';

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

function hostEntries(domain, prefix, extra = '') {
  const comment = `comment="alinea-hg-${prefix}"`;
  return [
    `add action=accept ${extra}dst-host=${domain} ${comment}`,
    `add action=accept ${extra}dst-host="*.${domain}" ${comment}`,
  ];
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

  const total = [...seen].length;
  const out = [];

  out.push('# ============================================================');
  out.push('# Alinea Hotspot - walled garden portal + jendela bayar 5 menit');
  out.push(`# Dibangun oleh scripts/build-walled-garden.js dari ${path.relative(ROOT, CATALOG)}`);
  out.push('# JANGAN edit berkas ini manual: ubah katalog lalu build ulang.');
  out.push('#');
  out.push('# Kebutuhan: RouterOS 7.x (src-address-list pada walled-garden ip).');
  out.push('#');
  out.push('# Cara pakai:');
  out.push('#   1. Upload berkas ini ke router (Files).');
  out.push('#   2. /import file-name=walled-garden.rsc');
  out.push('#   3. Cek: /ip hotspot walled-garden ip print where comment~"alinea-hg"');
  out.push('#           /ip firewall address-list print where list="hg-window"');
  out.push('#');
  out.push('# Idempotensi: impor ulang akan menghapus entry Alinea yang lama lebih');
  out.push('# dulu, jadi aman dijalankan berkali-kali.');
  out.push('# ============================================================');
  out.push('');

  // --- Bersihkan konfigurasi lama -----------------------------------------
  out.push('# --- 0. Bersihkan konfigurasi Alinea sebelumnya ---');
  out.push('/ip hotspot walled-garden');
  out.push('remove [find where comment~"alinea-hg"]');
  out.push('remove [find where comment~"alinea-hotspot"]');
  out.push('');
  out.push('/ip hotspot walled-garden ip');
  out.push('remove [find where comment~"alinea-hg"]');
  out.push('remove [find where comment~"alinea-hotspot"]');
  out.push('');
  out.push('/system scheduler remove [find where name="alinea-hg-window"]');
  out.push('/system script remove [find where name="alinea-hg-window"]');
  out.push('');

  // --- Portal selalu terbuka ----------------------------------------------
  out.push('# --- 1. Portal Alinea: selalu terbuka, tanpa batas waktu ---');
  out.push('# Diperlukan agar halaman login, status pesanan, dan panduan tetap bisa');
  out.push('# dibuka setelah jendela 5 menit habis.');
  out.push('/ip hotspot walled-garden ip');
  out.push('add action=accept dst-host=alineanetwork.id comment="alinea-hg-portal"');
  out.push('add action=accept dst-host="*.alineanetwork.id" comment="alinea-hg-portal"');
  // Halaman checkout TristanPay (pay_url) tetap terbuka agar fallback QR berfungsi.
  out.push('add action=accept dst-host=pay.tristan.center comment="alinea-hg-portal"');
  out.push('add action=accept dst-host="*.pay.tristan.center" comment="alinea-hg-portal"');
  out.push('');

  // --- Jendela 5 menit ----------------------------------------------------
  out.push('# --- 2. Jendela 5 menit untuk host hotspot baru ---');
  out.push('# Scheduler memindai /ip hotspot host. Host yang belum pernah melihat');
  out.push('# jendela dimasukkan ke "hg-window" (timeout 5m) dan ditandai di');
  out.push('# "hg-seen" (timeout 2h) agar reconnect tidak memberi waktu tambahan.');
  out.push('/system script');
  out.push('add name=alinea-hg-window policy=read,write,policy,test source={');
  out.push(`  :local win "${WINDOW}"`);
  out.push(`  :local seen "${SEEN}"`);
  out.push(`  :local done "${DONE}"`);
  out.push('  :foreach h in=[/ip hotspot host find] do={');
  out.push('    :local a [/ip hotspot host get $h address]');
  out.push('    :if ([:len $a] > 0) do={');
  out.push('      :local auth [/ip hotspot host get $h authorized]');
  out.push('      # Hanya host baru (uptime < 60 detik) yang boleh membuka jendela.');
  out.push('      :local up [/ip hotspot host get $h uptime]');
  out.push('      :local fresh true');
  out.push('      :foreach c in={"m";"h";"d";"w"} do={');
  out.push('        :if ([:typeof [:find $up $c]] != "nil") do={ :set fresh false }');
  out.push('      }');
  out.push('      :if ($auth = false) do={');
  out.push('        :if ($fresh = true) do={');
  out.push('          :if ([:len [/ip firewall address-list find where list=$seen address=$a]] = 0) do={');
  out.push(`            /ip firewall address-list add list=$win address=$a timeout=${WINDOW_SECONDS} comment="alinea-hg-window"`);
  out.push(`            /ip firewall address-list add list=$seen address=$a timeout=${SEEN_TIMEOUT} comment="alinea-hg-seen"`);
  out.push('          }');
  out.push('        }');
  out.push('      }');
  out.push('    }');
  out.push('  }');
  out.push('  # Setelah jendela habis, putuskan conntrack lama agar koneksi WhatsApp');
  out.push('  # yang sudah established tidak bertahan tanpa batas.');
  out.push('  :foreach s in=[/ip firewall address-list find where list=$seen] do={');
  out.push('    :local a [/ip firewall address-list get $s address]');
  out.push('    :if ([:len [/ip firewall address-list find where list=$win address=$a]] = 0) do={');
  out.push('      :if ([:len [/ip firewall address-list find where list=$done address=$a]] = 0) do={');
  out.push('        :if ([:len [/ip hotspot active find where address=$a]] = 0) do={');
  out.push('          :local cs [/ip firewall connection find where src-address~("^" . $a . ":")]');
  out.push('          :if ([:len $cs] > 0) do={ /ip firewall connection remove $cs }');
  out.push('          /ip firewall address-list add list=$done address=$a timeout=2h comment="alinea-hg-done"');
  out.push('        }');
  out.push('      }');
  out.push('    }');
  out.push('  }');
  out.push('}');
  out.push('');
  out.push('/system scheduler');
  out.push(`add name=alinea-hg-window interval=10s on-event="/system script run alinea-hg-window" policy=read,write,policy,test comment="alinea-hg-window"`);
  out.push('');

  // --- Domain pembayaran --------------------------------------------------
  out.push('# --- 3. Domain pembayaran: hanya untuk src-address-list=hg-window ---');
  out.push(`# Total ${total} root domain; setiap root menghasilkan entry apex + wildcard.`);
  out.push('# Katalog: deploy/hotspot/payment-domains.json');
  out.push('/ip hotspot walled-garden ip');
  for (const group of groups) {
    out.push('');
    out.push(`# ${group.label} (${group.domains.length} domain)`);
    for (const domain of group.domains) {
      for (const line of hostEntries(domain, group.id, `src-address-list=${WINDOW} `)) {
        out.push(line);
      }
    }
  }
  out.push('');

  writeFileSync(args.out, out.join('\n'), 'utf8');
  console.log(`[walled-garden] ${groups.length} grup, ${total} root domain, ${out.length} baris`);
  console.log(`[walled-garden] keluaran: ${path.relative(ROOT, args.out)}`);
}

main();
