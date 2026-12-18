import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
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

describe('walled garden hotspot', () => {
  test('berkas .rsc yang di-commit sesuai dengan katalog', () => {
    const fresh = buildToTemp();
    const committed = readFileSync(OUTPUT, 'utf8');
    expect(committed).toBe(fresh);
  });

  test('portal selalu terbuka tanpa batas waktu', () => {
    const content = readFileSync(OUTPUT, 'utf8');
    const portal = content
      .split('\n')
      .filter((line) => line.startsWith('add ') && line.includes('alinea-hg-portal'));
    expect(portal.length).toBeGreaterThanOrEqual(4);
    for (const line of portal) expect(line).not.toContain('src-address-list');
    expect(content).toContain('dst-host=alineanetwork.id');
    expect(content).toContain('dst-host="*.alineanetwork.id"');
  });

  test('domain pembayaran dibatasi src-address-list=hg-window', () => {
    const content = readFileSync(OUTPUT, 'utf8');
    const lines = content
      .split('\n')
      .filter((line) => line.startsWith('add ') && line.includes('dst-host='));
    const payment = lines.filter((line) => !line.includes('alinea-hg-portal'));
    expect(payment.length).toBeGreaterThan(150);
    for (const line of payment) {
      expect(line).toContain('src-address-list=hg-window');
      expect(line).toContain('comment="alinea-hg-');
    }
  });

  test('jendela 5 menit dan penanda reconnect ada di skrip router', () => {
    const content = readFileSync(OUTPUT, 'utf8');
    expect(content).toContain('interval=10s');
    expect(content).toContain('timeout=5m');
    expect(content).toContain('timeout=2h');
    expect(content).toContain('list=$seen');
    expect(content).toContain('authorized');
  });

  test('katalog tidak memuat domain CDN umum yang membuka internet gratis', () => {
    const catalog = JSON.parse(readFileSync(CATALOG, 'utf8'));
    const domains = catalog.groups.flatMap((group) => group.domains);
    expect(domains.length).toBeGreaterThan(100);
    expect(new Set(domains).size).toBe(domains.length);
    for (const domain of domains) {
      expect(domain).not.toMatch(/googleapis|google\.com|cloudflare|akamai|amazonaws|fastly/i);
      expect(domain).not.toMatch(/^\*\./);
    }
  });

  test('semua entri bisa dihapus ulang (idempoten)', () => {
    const content = readFileSync(OUTPUT, 'utf8');
    expect(content).toContain('remove [find where comment~"alinea-hg"]');
    expect(content).toContain('remove [find where comment~"alinea-hotspot"]');
    expect(content).toContain('scheduler remove [find where name="alinea-hg-window"]');
  });
});
