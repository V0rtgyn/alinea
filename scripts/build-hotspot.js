#!/usr/bin/env bun
/**
 * Bangun halaman login hotspot MikroTik yang mandiri (self-contained) dari
 * sumber web di public/hotspot/.
 *
 * Pemakaian:
 *   bun scripts/build-hotspot.js
 *   bun scripts/build-hotspot.js --api-base https://alineanetwork.id
 *   bun scripts/build-hotspot.js --out deploy/hotspot/login.html
 *
 * Tanpa dependensi eksternal. Hanya membaca public/hotspot/{index.html,
 * hotspot.css,hotspot.js} dan public/assets (logo + favicon).
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_API_BASE = 'https://alineanetwork.id';
const GENERATED_NOTE =
  'Dibangun oleh scripts/build-hotspot.js dari public/hotspot/ — jangan edit manual';

function fail(message) {
  console.error(`[build-hotspot] ${message}`);
  process.exit(1);
}

function warn(message) {
  console.warn(`[build-hotspot] peringatan: ${message}`);
}

function usage() {
  console.log(`Pemakaian: bun scripts/build-hotspot.js [opsi]

Opsi:
  --api-base <url>   Basis URL server publik (default: $HOTSPOT_PUBLIC_URL
                     atau ${DEFAULT_API_BASE})
  --out <path>       Berkas keluaran (default: deploy/hotspot/login.html)
  -h, --help         Tampilkan bantuan ini

Contoh:
  bun scripts/build-hotspot.js --api-base https://alineanetwork.id`);
}

function parseArgs(argv) {
  const opts = { apiBase: '', out: 'deploy/hotspot/login.html' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      usage();
      process.exit(0);
    }
    const eq = arg.indexOf('=');
    const flag = eq === -1 ? arg : arg.slice(0, eq);
    const inlineValue = eq === -1 ? undefined : arg.slice(eq + 1);
    if (flag === '--api-base' || flag === '--out') {
      const value = inlineValue != null ? inlineValue : argv[++i];
      if (!value) fail(`nilai untuk ${flag} wajib diisi`);
      if (flag === '--api-base') opts.apiBase = value;
      else opts.out = value;
      continue;
    }
    fail(`argumen tidak dikenal: ${arg} (gunakan --help)`);
  }
  return opts;
}

function normalizeBase(raw) {
  const value = String(raw || '').trim() || DEFAULT_API_BASE;
  let url;
  try {
    url = new URL(value);
  } catch {
    fail(`--api-base bukan URL yang valid: ${value}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    fail('--api-base harus memakai http:// atau https://');
  }
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
}

async function readOptional(file) {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') return null;
    throw error;
  }
}

async function readRequired(file, label) {
  const data = await readOptional(file);
  if (data == null) fail(`${label} tidak ditemukan: ${path.relative(ROOT, file)}`);
  return data;
}

async function dataUri(file, label) {
  try {
    const buf = await readFile(file);
    return `data:image/svg+xml;base64,${buf.toString('base64')}`;
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      warn(`${label} tidak ditemukan (${path.relative(ROOT, file)}); referensi asli dipertahankan`);
      return null;
    }
    throw error;
  }
}

function escapeScript(code) {
  // Cegah tag penutup menutup <script> lebih awal. Escape ini sah di dalam
  // string/komentar JavaScript dan tidak mengubah perilaku kode.
  return code.replace(/<\/script/gi, '<\\/script');
}

function escapeStyle(code) {
  return code.replace(/<\/style/gi, '<\\/style');
}

function replaceOnce(html, search, replacement, label) {
  const index = html.indexOf(search);
  if (index === -1) {
    warn(`penanda ${label} tidak ditemukan; bagian ini tidak diubah`);
    return html;
  }
  return html.slice(0, index) + replacement + html.slice(index + search.length);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const apiBase = normalizeBase(opts.apiBase || process.env.HOTSPOT_PUBLIC_URL);
  const outPath = path.resolve(ROOT, opts.out);
  const srcDir = path.join(ROOT, 'public', 'hotspot');

  Promise.all([
    readRequired(path.join(srcDir, 'index.html'), 'sumber index.html'),
    readRequired(path.join(srcDir, 'hotspot.css'), 'sumber hotspot.css'),
    readRequired(path.join(srcDir, 'hotspot.js'), 'sumber hotspot.js'),
    readOptional(path.join(ROOT, 'public', 'vendor', 'qrcode.min.js')),
  ]).then(async ([srcHtml, css, js, qrcode]) => {
    let html = srcHtml;

    // 1. Inline CSS menggantikan <link rel="stylesheet" href="./hotspot.css">.
    const cssTag = /<link\b(?=[^>]*href="\.\/hotspot\.css")[^>]*>/i;
    if (cssTag.test(html)) {
      html = html.replace(cssTag, () => `<style>\n${escapeStyle(css)}\n</style>`);
    } else {
      warn('tag <link href="./hotspot.css"> tidak ditemukan; CSS tidak di-inline');
    }

    // 2. Hapus <script src="./hotspot.js" defer></script> dari <head>.
    const jsTag = /<script\b(?=[^>]*src="\.\/hotspot\.js")(?:[^>]*)>\s*<\/script>\s*/i;
    if (jsTag.test(html)) {
      html = html.replace(jsTag, '');
    } else {
      warn('tag <script src="./hotspot.js"> tidak ditemukan');
    }

    // 2b. Hapus tag pustaka QR; versi inline disuntikkan di langkah 6.
    const qrTag = /<script\b(?=[^>]*src="\/vendor\/qrcode\.min\.js")(?:[^>]*)>\s*<\/script>\s*/i;
    if (qrTag.test(html)) {
      html = html.replace(qrTag, '');
    }

    // 3. Aksi form login statis agar tetap bekerja tanpa JS.
    if (/<form\b[^>]*id="login-form"[^>]*\baction=/i.test(html)) {
      warn('form login sudah memiliki atribut action; dibiarkan');
    } else {
      html = replaceOnce(
        html,
        '<form id="login-form"',
        '<form id="login-form" action="$(link-login-only)"',
        '<form id="login-form">',
      );
    }

    // 4. Logo dan favicon sebagai data URI.
    const logoUri = await dataUri(
      path.join(ROOT, 'public', 'assets', 'alinea-logo-landscape-header-dark.svg'),
      'logo',
    );
    if (logoUri) {
      html = replaceOnce(
        html,
        'src="/assets/alinea-logo-landscape-header-dark.svg"',
        `src="${logoUri}"`,
        'logo <img src>',
      );
    }
    const faviconUri = await dataUri(path.join(ROOT, 'public', 'assets', 'favicon.svg'), 'favicon');
    if (faviconUri) {
      html = replaceOnce(html, 'href="/assets/favicon.svg"', `href="${faviconUri}"`, 'favicon <link href>');
    }

    // 5. Komentar generasi di awal <head>.
    html = replaceOnce(
      html,
      '<head>',
      `<head>\n  <!-- ${GENERATED_NOTE} -->`,
      '<head>',
    );

    // 6. Skrip konfigurasi + shim + JS utama tepat sebelum </body>.
    if (!html.includes('</body>')) fail('sumber index.html tidak memiliki </body>');

    const configScript = `  <script>
  window.__HOTSPOT_MIKROTIK__ = {
    linkLoginOnly: "$(link-login-only)",
    linkOrig: "$(link-orig)",
    mac: "$(mac)",
    ip: "$(ip)",
    chapId: "$(chap-id)",
    chapChallenge: "$(chap-challenge)",
    error: "$(error)"
  };
  window.__HOTSPOT_API_BASE__ = ${JSON.stringify(apiBase)};
  </script>`;

    // Shim: halaman ini dilayani router (origin berbeda) tetapi API ada di
    // server publik. Patch fetch relatif dan src gambar QR yang menunjuk
    // /api/hotspot agar memakai apiBase.
    const shimScript = `  <script>
  (function () {
    var base = window.__HOTSPOT_API_BASE__ || '';
    if (!base) return;
    var origFetch = window.fetch ? window.fetch.bind(window) : null;
    if (origFetch) {
      window.fetch = function (input, init) {
        try {
          if (typeof input === 'string' && input.indexOf('/api/hotspot') === 0) {
            input = base + input;
          } else if (input && typeof input === 'object' && typeof input.url === 'string' && input.url.indexOf('/api/hotspot') === 0) {
            input = new Request(base + input.url, input);
          }
        } catch (e) { /* biarkan fetch asli menangani */ }
        return origFetch(input, init);
      };
    }
    function rewrite(el) {
      if (!el || el.tagName !== 'IMG') return;
      var src = el.getAttribute('src');
      if (!src) return;
      try {
        var url = new URL(src, window.location.href);
        if (url.pathname.indexOf('/api/hotspot') === 0 && url.origin === window.location.origin) {
          var next = base + url.pathname + url.search;
          if (next !== src) el.setAttribute('src', next);
        }
      } catch (e) { /* src bukan URL, abaikan */ }
    }
    function scan(root) {
      if (!root || !root.querySelectorAll) return;
      var imgs = root.querySelectorAll('img');
      for (var i = 0; i < imgs.length; i++) rewrite(imgs[i]);
    }
    document.addEventListener('DOMContentLoaded', function () { scan(document); });
    if (document.readyState !== 'loading') scan(document);
    var observer = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var m = mutations[i];
        if (m.type === 'attributes') {
          rewrite(m.target);
        } else if (m.addedNodes) {
          for (var j = 0; j < m.addedNodes.length; j++) {
            var node = m.addedNodes[j];
            if (node && node.nodeType === 1) { rewrite(node); scan(node); }
          }
        }
      }
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['src']
    });
  })();
  </script>`;

    const mainScript = `  <script>\n${escapeScript(js)}\n  </script>`;
    const qrScript = qrcode ? `  <script>\n${escapeScript(qrcode)}\n  </script>` : '';
    if (!qrcode) warn('public/vendor/qrcode.min.js tidak ditemukan; QR hanya lewat proxy gambar');
    const injection = `${configScript}\n${shimScript}\n${qrScript}\n${mainScript}\n`;
    const bodyIndex = html.lastIndexOf('</body>');
    html = html.slice(0, bodyIndex) + injection + html.slice(bodyIndex);

    // 7. Sanity check keluaran.
    if (/\.\/hotspot\.(css|js)/.test(html)) {
      warn('keluaran masih memuat referensi ./hotspot.css atau ./hotspot.js');
    }
    if (!/<style>/.test(html)) warn('keluaran tidak memuat <style> inline');
    if (!html.includes('__HOTSPOT_API_BASE__')) warn('keluaran tidak memuat __HOTSPOT_API_BASE__');

    await mkdir(path.dirname(outPath), { recursive: true });
    await writeFile(outPath, html, 'utf8');

    // 8. Halaman status sesi (setelah login) — sumber terpisah, tanpa JS portal.
    const statusSrc = await readOptional(path.join(srcDir, 'status.html'));
    if (statusSrc) {
      let status = statusSrc;
      const statusCss = /<link\b(?=[^>]*href="\.\/hotspot\.css")[^>]*>/i;
      if (statusCss.test(status)) {
        status = status.replace(statusCss, () => `<style>\n${escapeStyle(css)}\n</style>`);
      } else {
        warn('status.html tidak memuat <link href="./hotspot.css">');
      }
      status = status.replace(
        /<script\b(?=[^>]*src="\.\/hotspot\.js")(?:[^>]*)>\s*<\/script>\s*/i,
        '',
      );
      if (logoUri) {
        status = replaceOnce(
          status,
          'src="/assets/alinea-logo-landscape-header-dark.svg"',
          `src="${logoUri}"`,
          'status logo <img src>',
        );
      }
      if (faviconUri) {
        status = replaceOnce(status, 'href="/assets/favicon.svg"', `href="${faviconUri}"`, 'status favicon');
      }
      status = replaceOnce(
        status,
        '<head>',
        `<head>\n  <!-- ${GENERATED_NOTE} -->`,
        'status <head>',
      );
      if (/\.\/hotspot\.(css|js)/.test(status)) warn('status.html masih memuat referensi lokal');
      const statusPath = path.join(path.dirname(outPath), 'status.html');
      await writeFile(statusPath, status, 'utf8');
      const statusBytes = Buffer.byteLength(status, 'utf8');
      console.log(`  status   : ${path.relative(ROOT, statusPath)} (${(statusBytes / 1024).toFixed(1)} KiB)`);
    } else {
      warn('public/hotspot/status.html tidak ditemukan; halaman status tidak dibangun');
    }

    const bytes = Buffer.byteLength(html, 'utf8');
    console.log('[build-hotspot] selesai');
    console.log(`  output   : ${path.relative(ROOT, outPath)}`);
    console.log(`  ukuran   : ${bytes} byte (${(bytes / 1024).toFixed(1)} KiB)`);
    console.log(`  api base : ${apiBase}`);
    console.log(`  logo     : ${logoUri ? 'data URI' : 'referensi asli'}`);
    console.log(`  favicon  : ${faviconUri ? 'data URI' : 'referensi asli'}`);
  }).catch((error) => {
    fail(error && error.message ? error.message : String(error));
  });
}

main();
