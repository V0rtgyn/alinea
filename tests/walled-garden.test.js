import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dir, '..');
const CATALOG = path.join(ROOT, 'deploy/hotspot/payment-domains.json');
const OUTPUT = path.join(ROOT, 'deploy/hotspot/walled-garden.rsc');

function buildToTemp() {
  const dir = mkdtempSync(path.join(tmpdir(), 'alinea-hg-'));
  const out = path.join(dir, 'walled-garden.rsc');
  execFileSync('bun', ['scripts/build-walled-garden.js', '--out', out], { cwd: ROOT });
  const content = readFileSync(out, 'utf8');
  rmSync(dir, { recursive: true, force: true });
  return content;
}

function section(content, marker, nextMarker) {
  const start = content.indexOf(marker);
  expect(start).toBeGreaterThan(-1);
  const end = nextMarker ? content.indexOf(nextMarker, start) : content.length;
  return content.slice(start, end === -1 ? content.length : end);
}

describe('walled garden hotspot', () => {
  test('berkas .rsc yang di-commit sesuai dengan katalog', () => {
    expect(readFileSync(OUTPUT, 'utf8')).toBe(buildToTemp());
  });

  test('portal memakai host-form (mendukung wildcard) tanpa batas waktu', () => {
    const content = readFileSync(OUTPUT, 'utf8');
    const portal = section(content, '# --- 1. Portal', '# --- 2.');
    const lines = portal.split('\n').filter((line) => line.startsWith('add '));
    expect(lines.length).toBe(4);
    for (const line of lines) {
      expect(line).toContain('comment="alinea-hg-portal"');
      expect(line).toContain('action=allow');
      expect(line).not.toContain('src-address-list');
    }
    expect(portal).toContain('dst-host="*.alineanetwork.id"');
    expect(portal).toContain('dst-host="*.pay.tristan.center"');
  });

  test('domain pembayaran dibatasi lewat hg-pay + hg-window, bukan wildcard di ip-form', () => {
    const content = readFileSync(OUTPUT, 'utf8');
    const rules = section(content, '# --- 4. Aturan walled garden', '# --- 5.');
    const adds = rules.split('\n').filter((line) => line.startsWith('add '));
    // Hanya satu aturan: address-list hg-pay untuk src hg-window.
    expect(adds.length).toBe(1);
    expect(adds[0]).toContain('dst-address-list=hg-pay');
    expect(adds[0]).toContain('src-address-list=hg-window');
    // walled-garden ip tidak mendukung wildcard: aturan pembayaran tidak
    // boleh memakai dst-host (hanya portal di host-form yang boleh).
    expect(rules).not.toContain('dst-host');
    expect(content).not.toMatch(/^add action=accept dst-host=/m);
  });

  test('skrip jendela 5 menit dan penanda reconnect ada', () => {
    const content = readFileSync(OUTPUT, 'utf8');
    const script = section(content, 'add name=alinea-hg-window', 'add name=alinea-hg-pay');
    expect(script).toContain('timeout=5m');
    expect(script).toContain('timeout=2h');
    expect(script).toContain('authorized');
    expect(script).toContain('$up < 1m');
    expect(script).toContain('ip firewall connection remove');
    expect(content).toContain('interval=10s on-event="/system script run alinea-hg-window"');
  });

  test('skrip hg-pay memakai regex ber-escape ganda dan batas ukuran', () => {
    const content = readFileSync(OUTPUT, 'utf8');
    const script = section(content, 'add name=alinea-hg-pay', '# --- 4.');
    // RouterOS memproses escape string: butuh `\\.` di berkas agar regex `\.`.
    expect(script).toContain('(^|\\\\.)(');
    expect(script).toMatch(/\\\\\$/);
    expect(script).toContain('(whatsapp\\\\.net|');
    expect(script).toContain('max 2000');
    expect(script).toContain('dns cache');
    expect(script).toContain('timeout=20m');
    expect(content).toContain('interval=5s on-event="/system script run alinea-hg-pay"');
  });

  test('regex hg-pay memuat semua domain katalog', () => {
    const content = readFileSync(OUTPUT, 'utf8');
    const catalog = JSON.parse(readFileSync(CATALOG, 'utf8'));
    const domains = catalog.groups.flatMap((group) => group.domains);
    for (const domain of domains) {
      expect(content).toContain(domain.replace(/\./g, '\\\\.'));
    }
  });

  test('katalog bersih dari domain CDN umum dan wildcard', () => {
    const catalog = JSON.parse(readFileSync(CATALOG, 'utf8'));
    const domains = catalog.groups.flatMap((group) => group.domains);
    expect(domains.length).toBeGreaterThan(100);
    expect(new Set(domains).size).toBe(domains.length);
    for (const domain of domains) {
      expect(domain).not.toMatch(/googleapis|google\.com|cloudflare|akamai|amazonaws|fastly/i);
      expect(domain).not.toMatch(/^\*\./);
    }
  });

  test('semua konfigurasi Alinea bisa dihapus ulang (idempoten)', () => {
    const content = readFileSync(OUTPUT, 'utf8');
    expect(content).toContain('remove [find where comment~"alinea-hg"]');
    expect(content).toContain('remove [find where comment~"alinea-hotspot"]');
    expect(content).toContain('scheduler remove [find where name~"alinea-hg"]');
    expect(content).toContain('script remove [find where name~"alinea-hg"]');
    expect(content).toContain('/ip firewall address-list remove [find where list="hg-pay"]');
  });
});
